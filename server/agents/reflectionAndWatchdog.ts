import crypto from 'crypto';
import { Type } from '@google/genai';
import { getGeminiClient, GEMINI_VISION_MODEL } from '../gemini.ts';
import { getSettings } from '../database/db.ts';
import { listCameras } from './cameraAgent.ts';
import {
  generateSimulatedTick,
  getLatestSensorReading,
  runSensorMonitoringAgent,
} from './sensorAgent.ts';
import { runSafetyOrchestrationWorkflow } from '../orchestration/workflow.ts';
import type {
  AgentExecutionLog,
  SensorReading,
  VerificationAssessment,
  VisionDetection,
  WatchdogCycleResult,
} from '../../src/types/safety.ts';

export interface ReflectionOutcome {
  revisedSummary: string;
  secondaryCues: string[];
  recommendedConfidenceAdjustment: number; // -0.15 to +0.15
  uncertaintyResolved: boolean;
  reflectionNote: string;
  log: AgentExecutionLog;
}

/**
 * Autonomous Second-Pass Reflection Agent:
 * Invoked automatically when Agent 7 detects cross-modal conflicts or ambiguous
 * visual indicators so the system re-examines the image with sensor & conflict context.
 */
export async function runTargetedReflectionAgent(params: {
  workflowRunId: string;
  mimeType: string;
  base64Data: string;
  detections: VisionDetection[];
  sensorSnapshot: SensorReading | null;
  verification: VerificationAssessment;
}): Promise<ReflectionOutcome> {
  const startedAt = Date.now();
  const ai = getGeminiClient();

  const prompt = [
    'You are the Verification Reflection Agent performing a targeted SECOND-PASS audit of an industrial petroleum camera frame.',
    'The first-pass vision agents and sensor verification agent raised a cross-modal conflict or uncertainty.',
    `FIRST-PASS DETECTIONS: ${JSON.stringify(
      params.detections.map((d) => ({
        agent: d.agent,
        label: d.label,
        confidence: d.confidence,
        bbox: d.bbox,
        severityHint: d.severityHint,
      }))
    )}`,
    `SENSOR SNAPSHOT: ${JSON.stringify(params.sensorSnapshot)}`,
    `CONFLICTS / UNCERTAINTIES: ${JSON.stringify({
      conflicts: params.verification.conflicts,
      uncertainties: params.verification.uncertainties,
    })}`,
    'Re-examine the image carefully around those regions. Look for secondary physical clues:',
    '- If smoke/vapor is flagged without gas spike: check whether plume originates from a pressurized flange/valve vs distant background or steam vent.',
    '- If spill/puddle is flagged: check for dark sheen, specular reflection, or containment boundary.',
    '- If PPE concern is flagged: verify whether occlusion or lighting caused uncertainty.',
    'Do NOT fabricate certainty. If human field verification is still needed, state uncertaintyResolved=false.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_VISION_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          revisedSummary: { type: Type.STRING },
          secondaryCues: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          recommendedConfidenceAdjustment: { type: Type.NUMBER },
          uncertaintyResolved: { type: Type.BOOLEAN },
          reflectionNote: { type: Type.STRING },
        },
        required: [
          'revisedSummary',
          'secondaryCues',
          'recommendedConfidenceAdjustment',
          'uncertaintyResolved',
          'reflectionNote',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ReflectionOutcome>;
  const delta = Math.max(
    -0.15,
    Math.min(0.15, Number(parsed.recommendedConfidenceAdjustment ?? 0))
  );
  const secondaryCues = Array.isArray(parsed.secondaryCues)
    ? parsed.secondaryCues.map(String)
    : [];
  const uncertaintyResolved = Boolean(parsed.uncertaintyResolved);
  const reflectionNote =
    parsed.reflectionNote ||
    'Second-pass visual reflection completed; human verification remains recommended.';
  const revisedSummary = parsed.revisedSummary || '';

  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 7B · Autonomous Reflection Loop',
    status: uncertaintyResolved ? 'SUCCESS' : 'WARNING',
    durationMs: Date.now() - startedAt,
    inputSummary: `Triggered by: ${params.verification.status}`,
    outputSummary: `${secondaryCues.length} secondary cue(s) extracted · Confidence delta ${
      delta >= 0 ? '+' : ''
    }${Math.round(delta * 100)}%`,
    uncertaintyNotes: reflectionNote,
  };

  return {
    revisedSummary,
    secondaryCues,
    recommendedConfidenceAdjustment: delta,
    uncertaintyResolved,
    reflectionNote,
    log,
  };
}

/**
 * Autonomous Watchdog Supervisor:
 * Observes live sensor telemetry and camera freshness, autonomously decides which
 * facility camera requires priority inspection, and runs the full multi-agent pipeline.
 */
export async function runAutonomousWatchdogCycle(): Promise<WatchdogCycleResult> {
  const cycleId = `WDOG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const settings = getSettings();

  // Sample fresh simulated telemetry when running in simulated mode
  if (settings.sensorSource === 'simulated') {
    generateSimulatedTick();
  }

  const sensorAssessment = runSensorMonitoringAgent({
    workflowRunId: cycleId,
    settings,
  });
  const latestSensor = sensorAssessment.latestReading ?? getLatestSensorReading();
  const cameras = listCameras();

  if (cameras.length === 0) {
    throw new Error('No cameras registered for autonomous watchdog inspection.');
  }

  let selected = cameras[0];
  let selectionReason = '';

  if (sensorAssessment.violations.length > 0) {
    // Gas/Thermal/Pressure excursion: prioritize manifold or pump house feeds
    selected =
      cameras.find((c) => c.id.includes('manifold')) ??
      cameras.find((c) => c.id.includes('pumphouse')) ??
      cameras[0];
    selectionReason = `Sensor excursion detected (${sensorAssessment.violations[0]}). Supervisor autonomously prioritized high-pressure containment feed ${selected.name}.`;
  } else {
    // Select the camera with the oldest lastFrameAt timestamp (coverage rotation)
    const sorted = [...cameras].sort((a, b) => {
      const ta = a.lastFrameAt ? Date.parse(a.lastFrameAt) : 0;
      const tb = b.lastFrameAt ? Date.parse(b.lastFrameAt) : 0;
      return ta - tb;
    });
    selected = sorted[0];
    const ageLabel = selected.lastFrameAt
      ? `${Math.max(
          1,
          Math.round((Date.now() - Date.parse(selected.lastFrameAt)) / 1000)
        )}s since last inspection`
      : 'never inspected';
    selectionReason = `Sensors nominal (${latestSensor?.source.toUpperCase() ?? 'N/A'}). Supervisor rotated autonomously to stalest feed ${selected.name} (${ageLabel}).`;
  }

  const workflowResult = await runSafetyOrchestrationWorkflow({
    cameraId: selected.id,
  });

  return {
    cycleId,
    timestamp: new Date().toISOString(),
    selectedCameraId: selected.id,
    selectedCameraName: selected.name,
    selectionReason,
    sensorStatusSummary:
      sensorAssessment.violations.length > 0
        ? sensorAssessment.violations.join('; ')
        : `Nominal (${latestSensor?.gasH2sPpm ?? 0} ppm H2S, ${latestSensor?.gasCh4Lel ?? 0}% LEL)`,
    workflowResult,
  };
}
