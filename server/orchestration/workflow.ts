import crypto from 'crypto';
import { getSettings } from '../database/db.ts';
import { runCameraMonitoringAgent } from '../agents/cameraAgent.ts';
import { runVisionAgentsSuite } from '../agents/visionAgents.ts';
import { runSensorMonitoringAgent } from '../agents/sensorAgent.ts';
import {
  runVerificationAgent,
  runRiskPrioritizationAgent,
  runAlertManagementAgent,
} from '../agents/verificationRiskAlertAgents.ts';
import { runTargetedReflectionAgent } from '../agents/reflectionAndWatchdog.ts';
import {
  saveEventRecord,
  saveAgentLogs,
} from '../agents/memoryReportingAssistantAgents.ts';
import type {
  AgentDeliberationStep,
  AgentExecutionLog,
  EventCategory,
  ImageQualityReport,
  SafetyEventRecord,
  WorkflowInspectionResult,
} from '../../src/types/safety.ts';

function derivePrimaryCategory(params: {
  fireSmokeCount: number;
  zoneConcernCount: number;
  ppeConcernCount: number;
  housekeepingCount: number;
  sensorViolationCount: number;
}): EventCategory {
  const {
    fireSmokeCount,
    zoneConcernCount,
    ppeConcernCount,
    housekeepingCount,
    sensorViolationCount,
  } = params;

  const activeModalities =
    (fireSmokeCount > 0 ? 1 : 0) +
    (zoneConcernCount > 0 ? 1 : 0) +
    (ppeConcernCount > 0 ? 1 : 0) +
    (housekeepingCount > 0 ? 1 : 0) +
    (sensorViolationCount > 0 ? 1 : 0);

  if (activeModalities >= 2 && sensorViolationCount > 0) {
    return 'Multi-Modal Anomaly';
  }
  if (fireSmokeCount > 0) return 'Fire / Smoke Indicator';
  if (sensorViolationCount > 0) return 'Sensor Threshold Violation';
  if (zoneConcernCount > 0) return 'Restricted Zone Entry';
  if (ppeConcernCount > 0) return 'PPE Concern';
  if (housekeepingCount > 0) return 'Housekeeping / Visual Hazard';
  return 'Routine Nominal Check';
}

export async function runSafetyOrchestrationWorkflow(params: {
  cameraId: string;
  frameDataUrl?: string;
  clientQuality?: ImageQualityReport;
}): Promise<WorkflowInspectionResult> {
  const workflowRunId = `RUN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const settings = getSettings();
  const logs: AgentExecutionLog[] = [];
  const deliberation: AgentDeliberationStep[] = [];
  let stepSeq = 1;

  const pushStep = (
    phase: AgentDeliberationStep['phase'],
    agentName: string,
    decision: string,
    rationale: string
  ) => {
    deliberation.push({
      step: stepSeq++,
      phase,
      agentName,
      decision,
      rationale,
      timestamp: new Date().toISOString(),
    });
  };

  // Phase 1: Supervisor Planning & Camera Monitoring Agent
  const camResult = runCameraMonitoringAgent({
    workflowRunId,
    cameraId: params.cameraId,
    frameDataUrl: params.frameDataUrl,
    clientQuality: params.clientQuality,
  });
  logs.push(camResult.log);

  const activeZoneCount = settings.zones.filter(
    (z) => z.enabled && z.cameraId === camResult.camera.id
  ).length;
  pushStep(
    'PLAN',
    'Supervisor Orchestrator',
    `Dispatching 4 vision specialists + sensor telemetry check on ${camResult.camera.name}`,
    `Image quality ${camResult.imageQuality.qualityStatus} (brightness ${camResult.imageQuality.brightness}, sharpness ${camResult.imageQuality.sharpness}). ${activeZoneCount} restricted zone polygon(s) active for this feed.`
  );

  // Phase 2: Computer Vision Suite (Agents 2, 3, 4, 5)
  const visionResult = await runVisionAgentsSuite({
    workflowRunId,
    cameraId: camResult.camera.id,
    mimeType: camResult.mimeType,
    base64Data: camResult.base64Data,
    settings,
  });
  logs.push(...visionResult.logs);

  let detections = visionResult.detections;
  let sceneSummary = visionResult.sceneSummary;

  const flaggedVision = detections.filter(
    (d) => d.severityHint === 'concern' || d.severityHint === 'indicator'
  );
  pushStep(
    'PERCEIVE',
    'Vision Agents (2–5)',
    `Extracted ${detections.length} objects (${flaggedVision.length} safety concern/indicator flags)`,
    sceneSummary
  );

  // Phase 3: Sensor Monitoring Agent (Agent 6)
  const sensorAssessment = runSensorMonitoringAgent({
    workflowRunId,
    settings,
  });
  logs.push(sensorAssessment.log);

  // Phase 4: Verification Agent (Agent 7)
  const { assessment: verification, log: verificationLog } =
    runVerificationAgent({
      workflowRunId,
      imageQuality: camResult.imageQuality,
      detections,
      sensorAssessment,
    });
  logs.push(verificationLog);

  pushStep(
    'VERIFY',
    'Agent 7 · Verification',
    verification.status,
    verification.conflicts.length > 0
      ? verification.conflicts[0]
      : verification.dataQualitySummary
  );

  // Phase 4B: Autonomous Reflection Loop if conflicts or borderline uncertainty exist
  let reflectionTriggered = false;
  const hasAmbiguousHazard = flaggedVision.some(
    (d) => d.confidence >= 0.45 && d.confidence < 0.85
  );
  if (
    verification.conflicts.length > 0 ||
    hasAmbiguousHazard ||
    (camResult.imageQuality.qualityStatus !== 'Good' && detections.length > 0)
  ) {
    reflectionTriggered = true;
    const reflection = await runTargetedReflectionAgent({
      workflowRunId,
      mimeType: camResult.mimeType,
      base64Data: camResult.base64Data,
      detections,
      sensorSnapshot: sensorAssessment.latestReading,
      verification,
    });
    logs.push(reflection.log);

    if (reflection.revisedSummary) {
      sceneSummary = `${sceneSummary} [Reflection: ${reflection.revisedSummary}]`;
    }
    if (reflection.secondaryCues.length > 0) {
      verification.uncertainties.push(
        `Second-pass reflection cues: ${reflection.secondaryCues.join('; ')}`
      );
    }
    if (reflection.recommendedConfidenceAdjustment !== 0) {
      detections = detections.map((d) =>
        d.severityHint === 'concern' || d.severityHint === 'indicator'
          ? {
              ...d,
              confidence: Number(
                Math.max(
                  0.1,
                  Math.min(0.99, d.confidence + reflection.recommendedConfidenceAdjustment)
                ).toFixed(2)
              ),
            }
          : d
      );
    }

    pushStep(
      'REFLECT',
      'Agent 7B · Autonomous Reflection',
      `Re-evaluated ${flaggedVision.length} flagged region(s) (${
        reflection.recommendedConfidenceAdjustment >= 0 ? '+' : ''
      }${Math.round(reflection.recommendedConfidenceAdjustment * 100)}% confidence shift)`,
      `${reflection.reflectionNote}${
        reflection.secondaryCues.length > 0
          ? ` Cues: ${reflection.secondaryCues.join(', ')}`
          : ''
      }`
    );
  }

  // Phase 5: Risk Prioritization Agent (Agent 8)
  const riskResult = runRiskPrioritizationAgent({
    workflowRunId,
    detections,
    sensorAssessment,
    verification,
    settings,
  });
  logs.push(riskResult.log);

  pushStep(
    'TRIAGE',
    'Agent 8 · Risk Prioritization',
    `Assigned ${riskResult.priority} Priority`,
    riskResult.recommendedAction
  );

  // Determine event category and confidence
  const ppeConcernCount = detections.filter(
    (d) => d.agent === 'ppe' && d.severityHint === 'concern'
  ).length;
  const zoneConcernCount = detections.filter(
    (d) => d.agent === 'restricted_zone' && d.severityHint === 'concern'
  ).length;
  const fireSmokeCount = detections.filter((d) => d.agent === 'fire_smoke').length;
  const housekeepingCount = detections.filter(
    (d) => d.agent === 'housekeeping'
  ).length;

  const category = derivePrimaryCategory({
    fireSmokeCount,
    zoneConcernCount,
    ppeConcernCount,
    housekeepingCount,
    sensorViolationCount: sensorAssessment.violations.length,
  });

  const hazardousOrIndicated = detections.filter(
    (d) => d.severityHint === 'concern' || d.severityHint === 'indicator'
  );
  const confidencePool =
    hazardousOrIndicated.length > 0 ? hazardousOrIndicated : detections;
  const confidenceAvg =
    confidencePool.length > 0
      ? Number(
          (
            confidencePool.reduce((sum, d) => sum + d.confidence, 0) /
            confidencePool.length
          ).toFixed(2)
        )
      : 0;

  const eventId = `EVT-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const eventRecord: SafetyEventRecord = {
    id: eventId,
    timestamp: new Date().toISOString(),
    cameraId: camResult.camera.id,
    cameraName: camResult.camera.name,
    category,
    priority: riskResult.priority,
    verificationStatus: verification.status,
    reviewStatus:
      category === 'Routine Nominal Check' && !verification.requiresHumanReview
        ? 'Resolved'
        : 'Pending review',
    confidenceAvg,
    summary: sceneSummary,
    detections,
    sensorSnapshot: sensorAssessment.latestReading,
    verification,
    riskFactors: riskResult.riskFactors,
    missingInfo: riskResult.missingInfo,
    evidenceImageData: camResult.evidenceDataUrl,
    reviewer:
      category === 'Routine Nominal Check' && !verification.requiresHumanReview
        ? 'Automated Nominal Screen'
        : null,
    reviewedAt:
      category === 'Routine Nominal Check' && !verification.requiresHumanReview
        ? new Date().toISOString()
        : null,
    operatorFeedback:
      category === 'Routine Nominal Check' && !verification.requiresHumanReview
        ? 'No visual or sensor anomalies flagged during inspection.'
        : null,
  };

  // Phase 6: Alert Management Agent (Agent 9)
  const { notification, log: alertLog } = await runAlertManagementAgent({
    workflowRunId,
    eventId,
    cameraId: camResult.camera.id,
    category,
    priority: riskResult.priority,
    summary: sceneSummary,
    settings,
  });
  logs.push(alertLog);

  // Phase 7: Memory & Incident History Agent (Agent 10)
  const memStart = Date.now();
  saveEventRecord(eventRecord);
  const memLog: AgentExecutionLog = {
    workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 10 · Memory & Audit',
    status: 'SUCCESS',
    durationMs: Date.now() - memStart + 1,
    inputSummary: `Event=${eventId} (${category})`,
    outputSummary: `Persisted event, evidence snapshot, and sensor state to SQLite (${eventRecord.reviewStatus})`,
    uncertaintyNotes: 'Human review checkpoint enforced for all non-nominal events.',
  };
  logs.push(memLog);

  pushStep(
    'ACT',
    'Agents 9–10 · Alert & Memory',
    notification
      ? `Logged ${eventId} & dispatched notification (${notification.channel})`
      : `Logged nominal check ${eventId} (alert suppressed)`,
    `Review status: ${eventRecord.reviewStatus}`
  );

  saveAgentLogs(logs);

  return {
    workflowRunId,
    event: eventRecord,
    detections,
    imageQuality: camResult.imageQuality,
    sensorSnapshot: sensorAssessment.latestReading,
    verification,
    priority: riskResult.priority,
    riskFactors: riskResult.riskFactors,
    missingInfo: riskResult.missingInfo,
    notification,
    agentLogs: logs,
    deliberation,
    reflectionTriggered,
  };
}
