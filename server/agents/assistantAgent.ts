import {
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import { getGeminiClient, GEMINI_ASSISTANT_MODEL } from '../gemini.ts';
import { getSettings } from '../database/db.ts';
import { listCameras } from './cameraAgent.ts';
import { getRecentSensorReadings } from './sensorAgent.ts';
import {
  generateSafetyReport,
  getEventById,
  getRecentAgentLogs,
  queryEvents,
} from './memoryReportingAssistantAgents.ts';
import { runSafetyOrchestrationWorkflow } from '../orchestration/workflow.ts';
import { runAutonomousWatchdogCycle } from './reflectionAndWatchdog.ts';
import type { AssistantToolTrace } from '../../src/types/safety.ts';

const ASSISTANT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'list_facility_cameras',
    description:
      'List all registered petroleum facility cameras, their locations, statuses, and last inspection timestamps.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeLogs: {
          type: Type.BOOLEAN,
          description: 'Whether to include recent multi-agent execution logs.',
        },
      },
    },
  },
  {
    name: 'query_safety_events',
    description:
      'Query stored safety events in the SQLite memory database with optional filters.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        priority: {
          type: Type.STRING,
          description: 'Filter by Urgent, High, Medium, Low, or ALL.',
        },
        reviewStatus: {
          type: Type.STRING,
          description:
            'Filter by Pending review, Confirmed, Rejected, Escalated, Resolved, or ALL.',
        },
        category: {
          type: Type.STRING,
          description: 'Filter by event category or ALL.',
        },
        search: {
          type: Type.STRING,
          description: 'Optional keyword or Event ID substring.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum number of events to return (default 15).',
        },
      },
    },
  },
  {
    name: 'get_event_details',
    description:
      'Retrieve full visual detections, sensor snapshot, verification conflicts, missing info, and human review audit trail for a specific Event ID.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        eventId: {
          type: Type.STRING,
          description: 'Exact Event ID, e.g. EVT-154210-A1B2.',
        },
      },
      required: ['eventId'],
    },
  },
  {
    name: 'query_sensor_telemetry',
    description:
      'Query recent gas (H2S, CH4, VOC), temperature, humidity, and pressure sensor readings and threshold violations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        onlyAlarms: {
          type: Type.BOOLEAN,
          description: 'If true, return only readings with THRESHOLD_EXCEEDED.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Number of recent readings to inspect (default 15).',
        },
      },
    },
  },
  {
    name: 'inspect_facility_camera',
    description:
      'Autonomously dispatch the full 12-agent inspection + reflection workflow on a specific facility camera feed right now.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cameraId: {
          type: Type.STRING,
          description:
            'Facility camera ID (e.g. cam-walkway-01, cam-manifold-02, cam-tankfarm-03, cam-pumphouse-04).',
        },
      },
      required: ['cameraId'],
    },
  },
  {
    name: 'run_autonomous_watchdog',
    description:
      'Run an autonomous supervisor watchdog cycle that checks sensors, chooses the highest-priority or stalest camera feed, and runs full multi-agent verification.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Brief reason for invoking the autonomous watchdog.',
        },
      },
    },
  },
  {
    name: 'generate_safety_summary',
    description:
      'Compile a daily, all-events, or review-status summary from the SQLite database.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reportType: {
          type: Type.STRING,
          description: 'One of: daily, events, review_status.',
        },
      },
    },
  },
];

async function executeToolCall(
  name: string,
  args: Record<string, unknown>
): Promise<{ payload: unknown; summary: string }> {
  switch (name) {
    case 'list_facility_cameras': {
      const cameras = listCameras();
      const includeLogs = Boolean(args.includeLogs);
      const logs = includeLogs ? getRecentAgentLogs(12) : [];
      return {
        payload: { cameras, recentAgentLogs: logs },
        summary: `Listed ${cameras.length} facility cameras`,
      };
    }

    case 'query_safety_events': {
      const events = queryEvents({
        priority: typeof args.priority === 'string' ? args.priority : undefined,
        reviewStatus:
          typeof args.reviewStatus === 'string' ? args.reviewStatus : undefined,
        category: typeof args.category === 'string' ? args.category : undefined,
        search: typeof args.search === 'string' ? args.search : undefined,
        limit: typeof args.limit === 'number' ? args.limit : 15,
      }).map((e) => ({
        id: e.id,
        timestamp: e.timestamp,
        cameraId: e.cameraId,
        cameraName: e.cameraName,
        category: e.category,
        priority: e.priority,
        reviewStatus: e.reviewStatus,
        verificationStatus: e.verificationStatus,
        confidenceAvg: e.confidenceAvg,
        summary: e.summary,
        riskFactors: e.riskFactors,
        reviewer: e.reviewer,
      }));
      return {
        payload: { count: events.length, events },
        summary: `Queried ${events.length} matching safety event(s)`,
      };
    }

    case 'get_event_details': {
      const eventId = String(args.eventId || '');
      const { event, auditTrail } = getEventById(eventId);
      if (!event) {
        return {
          payload: { error: `Event ${eventId} not found.` },
          summary: `Event ${eventId} not found`,
        };
      }
      const { evidenceImageData: _omitImg, ...eventWithoutBase64 } = event;
      return {
        payload: { event: eventWithoutBase64, auditTrail },
        summary: `Loaded details & ${auditTrail.length} audit entries for ${eventId}`,
      };
    }

    case 'query_sensor_telemetry': {
      const limit = typeof args.limit === 'number' ? args.limit : 15;
      const onlyAlarms = Boolean(args.onlyAlarms);
      const settings = getSettings();
      let readings = getRecentSensorReadings(limit);
      if (onlyAlarms) {
        readings = readings.filter((r) => r.alarmState === 'THRESHOLD_EXCEEDED');
      }
      return {
        payload: {
          activeSource: settings.sensorSource,
          configuredThresholds: settings.sensorThresholds,
          count: readings.length,
          readings,
        },
        summary: `Retrieved ${readings.length} sensor sample(s) (source: ${settings.sensorSource})`,
      };
    }

    case 'inspect_facility_camera': {
      const cameraId = String(args.cameraId || 'cam-walkway-01');
      const result = await runSafetyOrchestrationWorkflow({ cameraId });
      return {
        payload: {
          workflowRunId: result.workflowRunId,
          eventId: result.event?.id,
          category: result.event?.category,
          priority: result.priority,
          verificationStatus: result.verification.status,
          reflectionTriggered: result.reflectionTriggered,
          detections: result.detections.map((d) => ({
            agent: d.agent,
            label: d.label,
            confidence: d.confidence,
            severityHint: d.severityHint,
          })),
          deliberation: result.deliberation,
          summary: result.event?.summary,
        },
        summary: `Executed live inspection on ${cameraId} -> ${result.event?.id} (${result.priority})`,
      };
    }

    case 'run_autonomous_watchdog': {
      const cycle = await runAutonomousWatchdogCycle();
      return {
        payload: {
          cycleId: cycle.cycleId,
          selectedCameraId: cycle.selectedCameraId,
          selectedCameraName: cycle.selectedCameraName,
          selectionReason: cycle.selectionReason,
          sensorStatusSummary: cycle.sensorStatusSummary,
          eventId: cycle.workflowResult.event?.id,
          priority: cycle.workflowResult.priority,
          reflectionTriggered: cycle.workflowResult.reflectionTriggered,
          summary: cycle.workflowResult.event?.summary,
        },
        summary: `Watchdog inspected ${cycle.selectedCameraName} -> ${cycle.workflowResult.event?.id}`,
      };
    }

    case 'generate_safety_summary': {
      const rawType = String(args.reportType || 'daily');
      const reportType =
        rawType === 'events' || rawType === 'review_status' ? rawType : 'daily';
      const report = generateSafetyReport(reportType);
      return {
        payload: {
          generatedAt: report.generatedAt,
          reportType: report.reportType,
          totals: report.totals,
          priorityBreakdown: report.priorityBreakdown,
          categoryBreakdown: report.categoryBreakdown,
          sensorSummary: report.sensorSummary,
          disclaimer: report.disclaimer,
        },
        summary: `Compiled ${reportType} safety report (${report.totals.totalEvents} events)`,
      };
    }

    default:
      return {
        payload: { error: `Unknown tool: ${name}` },
        summary: `Unknown tool ${name}`,
      };
  }
}

export async function runAgenticSafetyAssistant(params: {
  question: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  answer: string;
  referencedEventIds: string[];
  toolCalls: AssistantToolTrace[];
}> {
  const ai = getGeminiClient();
  const toolTraces: AssistantToolTrace[] = [];

  const systemInstruction = [
    'You are Agent 12 (Autonomous Safety Assistant Agent) in the PetroGuard AI Petroleum Safety Monitoring System.',
    'You have direct function-calling tools to inspect SQLite event memory, sensor telemetry, facility cameras, and even trigger live multi-agent camera inspections.',
    'STRICT GROUNDING & SAFETY RULES:',
    '1. Always use your tools to retrieve live facts before answering questions about events, sensors, cameras, or reports.',
    '2. NEVER invent Event IDs, timestamps, sensor readings, or camera findings.',
    '3. Clearly distinguish AI screening predictions (Pending review) from human-verified records (Confirmed / Resolved / Rejected).',
    '4. Always note when sensor telemetry is SIMULATED vs CSV or MQTT.',
    '5. Never declare an industrial facility area "safe" or bypass certified SIS/ESD interlocks.',
  ].join('\n');

  const historyContext = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n');

  const initialPrompt = historyContext
    ? `RECENT CONVERSATION:\n${historyContext}\n\nCURRENT OPERATOR REQUEST: ${params.question}`
    : params.question;

  const contents: Content[] = [
    { role: 'user', parts: [{ text: initialPrompt }] },
  ];

  let finalAnswer = '';
  const MAX_TURNS = 5;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const response = await ai.models.generateContent({
      model: GEMINI_ASSISTANT_MODEL,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: ASSISTANT_TOOLS }],
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const calls = response.functionCalls;

    if (!calls || calls.length === 0 || !candidateContent) {
      finalAnswer =
        response.text?.trim() ||
        'Completed database query without additional text output.';
      break;
    }

    // Append model turn containing functionCall + thoughtSignature parts
    contents.push(candidateContent);

    // Execute every requested tool call and send functionResponse back
    const responseParts = [];
    for (const call of calls) {
      const started = Date.now();
      const args = (call.args ?? {}) as Record<string, unknown>;
      const exec = await executeToolCall(call.name ?? '', args);
      toolTraces.push({
        name: call.name ?? 'unknown_tool',
        args,
        summary: exec.summary,
        durationMs: Date.now() - started,
      });

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name ?? '',
          response: { result: exec.payload },
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  if (!finalAnswer) {
    finalAnswer =
      'Reached maximum autonomous tool-call steps. Please check Event Management for detailed records.';
  }

  const allEvents = queryEvents({ limit: 80 });
  const referencedEventIds = allEvents
    .map((e) => e.id)
    .filter((id) => finalAnswer.includes(id));

  return {
    answer: finalAnswer,
    referencedEventIds,
    toolCalls: toolTraces,
  };
}
