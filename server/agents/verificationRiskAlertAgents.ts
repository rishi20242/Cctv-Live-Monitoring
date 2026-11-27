import net from 'net';
import { db } from '../database/db.ts';
import type {
  AgentExecutionLog,
  ImageQualityReport,
  NotificationRecord,
  PriorityLevel,
  SystemSettings,
  VerificationAssessment,
  VisionDetection,
} from '../../src/types/safety.ts';
import type { SensorAssessment } from './sensorAgent.ts';

// Agent 7 — Verification Agent
export function runVerificationAgent(params: {
  workflowRunId: string;
  imageQuality: ImageQualityReport;
  detections: VisionDetection[];
  sensorAssessment: SensorAssessment;
}): { assessment: VerificationAssessment; log: AgentExecutionLog } {
  const startedAt = Date.now();
  const { imageQuality, detections, sensorAssessment } = params;

  const hazardousVision = detections.filter(
    (d) => d.severityHint === 'concern' || d.severityHint === 'indicator'
  );
  const fireSmokeSignals = detections.filter((d) => d.agent === 'fire_smoke');
  const sensorViolations = sensorAssessment.violations;
  const conflicts: string[] = [];
  const uncertainties: string[] = [];

  if (imageQuality.qualityStatus !== 'Good') {
    uncertainties.push(
      `Camera image quality is ${imageQuality.qualityStatus}: ${imageQuality.issues.join(', ') || 'reduced visibility'}.`
    );
  }
  if (sensorAssessment.isStale) {
    uncertainties.push(
      'Sensor readings are stale or unavailable; visual detections cannot be corroborated with current telemetry.'
    );
  }
  if (sensorAssessment.latestReading?.source === 'simulated') {
    uncertainties.push(
      'Sensor telemetry is from a simulated stream; cross-check reflects test conditions rather than live field instruments.'
    );
  }

  // Explicitly evaluate cross-modal conflicts without assuming one disproves the other
  if (fireSmokeSignals.length > 0 && sensorViolations.length === 0) {
    conflicts.push(
      'Visual fire/smoke/vapor indicator observed while gas/temperature sensors remain below configured thresholds. Absence of a sensor alarm does NOT rule out a localized visual hazard (wind dispersion, line-of-sight offset, or steam release).'
    );
  }
  if (sensorViolations.length > 0 && hazardousVision.length === 0) {
    conflicts.push(
      'Sensor threshold excursion detected with no corresponding visual anomaly in this camera frame. Absence of visual smoke/spill does NOT rule out colorless gas release (e.g., H2S/CH4) or out-of-frame leakage.'
    );
  }
  if (
    detections.some((d) => d.agent === 'ppe' && d.severityHint === 'concern')
  ) {
    uncertainties.push(
      'PPE visual screening cannot confirm flame-resistant fabric ratings, personal H2S clip badges, or partially occluded gear.'
    );
  }

  let status: VerificationAssessment['status'] = 'No Hazard Indicators Detected';
  if (hazardousVision.length > 0 && sensorViolations.length > 0) {
    status = 'Corroborated Multi-Modal Signal';
  } else if (hazardousVision.length > 0 && sensorViolations.length === 0) {
    status = 'Visual-Only Indicator (Unconfirmed by Sensors)';
  } else if (sensorViolations.length > 0 && hazardousVision.length === 0) {
    status = 'Sensor-Only Excursion (No Visual Anomaly)';
  } else if (imageQuality.qualityStatus === 'Poor' || sensorAssessment.isStale) {
    status = 'Uncertain / Degraded Telemetry';
  }

  const requiresHumanReview =
    hazardousVision.length > 0 ||
    sensorViolations.length > 0 ||
    imageQuality.qualityStatus === 'Poor';

  const dataQualitySummary = `Image Quality: ${imageQuality.qualityStatus} · Sensor Freshness: ${
    sensorAssessment.isStale ? 'Stale/Missing' : 'Current'
  } (${sensorAssessment.latestReading?.source ?? 'none'})`;

  const assessment: VerificationAssessment = {
    status,
    conflicts,
    uncertainties,
    dataQualitySummary,
    requiresHumanReview,
  };

  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 7 · Verification',
    status:
      conflicts.length > 0 || requiresHumanReview ? 'WARNING' : 'SUCCESS',
    durationMs: Date.now() - startedAt,
    inputSummary: `${hazardousVision.length} visual flags · ${sensorViolations.length} sensor violation(s)`,
    outputSummary: `${status} · ${conflicts.length} cross-modal conflict(s)`,
    uncertaintyNotes:
      uncertainties.join(' ') || 'Data sources within expected quality bounds.',
  };

  return { assessment, log };
}

// Agent 8 — Risk Prioritization Agent
export function runRiskPrioritizationAgent(params: {
  workflowRunId: string;
  detections: VisionDetection[];
  sensorAssessment: SensorAssessment;
  verification: VerificationAssessment;
  settings: SystemSettings;
}): {
  priority: PriorityLevel;
  riskFactors: string[];
  missingInfo: string[];
  recommendedAction: string;
  log: AgentExecutionLog;
} {
  const startedAt = Date.now();
  const { detections, sensorAssessment, verification, settings } = params;

  const hazardousVision = detections.filter(
    (d) => d.severityHint === 'concern' || d.severityHint === 'indicator'
  );
  const fireSmoke = detections.filter((d) => d.agent === 'fire_smoke');
  const zoneConcerns = detections.filter(
    (d) => d.agent === 'restricted_zone' && d.severityHint === 'concern'
  );
  const ppeConcerns = detections.filter(
    (d) => d.agent === 'ppe' && d.severityHint === 'concern'
  );
  const housekeepingConcerns = detections.filter(
    (d) => d.agent === 'housekeeping'
  );

  const riskFactors: string[] = [];
  const missingInfo: string[] = [];

  if (fireSmoke.length > 0) {
    riskFactors.push(
      `Fire/smoke/vapor visual indicator (${fireSmoke.map((f) => `${f.label} @ ${Math.round(f.confidence * 100)}%`).join(', ')})`
    );
  }
  if (sensorAssessment.violations.length > 0) {
    riskFactors.push(
      `Configured sensor threshold violation(s): ${sensorAssessment.violations.join('; ')}`
    );
  }
  if (zoneConcerns.length > 0) {
    riskFactors.push(
      `Restricted zone occupancy policy trigger (${zoneConcerns.length} person(s) detected inside configured boundary)`
    );
  }
  if (ppeConcerns.length > 0) {
    riskFactors.push(
      `Potential PPE concern (${ppeConcerns.map((p) => p.label).join(', ')})`
    );
  }
  if (housekeepingConcerns.length > 0) {
    riskFactors.push(
      `Visual housekeeping/spill hazard (${housekeepingConcerns.map((h) => h.label).join(', ')})`
    );
  }

  if (sensorAssessment.isStale || !sensorAssessment.latestReading) {
    missingInfo.push('Current live field sensor telemetry (reading is stale or unavailable).');
  }
  if (sensorAssessment.latestReading?.source === 'simulated') {
    missingInfo.push('Certified physical plant SIS/gas detector verification (current telemetry is simulated).');
  }
  if (fireSmoke.length > 0) {
    missingInfo.push('Thermal IR camera confirmation and field operator visual check.');
  }
  if (zoneConcerns.length > 0) {
    missingInfo.push('Active permit-to-work / authorized entry log for this zone.');
  }

  // Strictly apply facility-configured criteria (never invent safety standards)
  const criteria = settings.riskCriteria;
  const maxConfidence = hazardousVision.reduce(
    (acc, d) => Math.max(acc, d.confidence),
    0
  );
  const reading = sensorAssessment.latestReading;
  const severeGasMultiplier =
    reading &&
    (reading.gasH2sPpm >=
      settings.sensorThresholds.h2sPpm * criteria.autoEscalateGasMultiplier ||
      reading.gasCh4Lel >=
        settings.sensorThresholds.ch4Lel * criteria.autoEscalateGasMultiplier);

  let priority: PriorityLevel = 'Low';
  if (
    (hazardousVision.length > 0 && sensorAssessment.violations.length > 0) ||
    severeGasMultiplier ||
    (criteria.urgentRequiresMultiModalOrFire &&
      fireSmoke.length > 0 &&
      maxConfidence >= criteria.highConfidenceCutoff)
  ) {
    priority = 'Urgent';
  } else if (
    fireSmoke.length > 0 ||
    sensorAssessment.violations.length > 0 ||
    zoneConcerns.length > 0 ||
    (housekeepingConcerns.length > 0 &&
      maxConfidence >= criteria.highConfidenceCutoff)
  ) {
    priority = 'High';
  } else if (ppeConcerns.length > 0 || housekeepingConcerns.length > 0) {
    priority = 'Medium';
  } else {
    priority = 'Low';
  }

  const recommendedAction =
    priority === 'Urgent'
      ? 'Immediate human HSE supervisor review and field verification required. Prototype does NOT actuate safety interlocks.'
      : priority === 'High'
      ? 'Assign to shift safety operator for prompt review and field confirmation.'
      : priority === 'Medium'
      ? 'Log for shift safety review and toolbox coaching follow-up.'
      : 'No active concern prioritized; human operator maintains routine oversight (AI does not certify facility safety).';

  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 8 · Risk Prioritization',
    status: priority === 'Urgent' || priority === 'High' ? 'WARNING' : 'SUCCESS',
    durationMs: Date.now() - startedAt,
    inputSummary: `Criteria: multiModalOrFire=${criteria.urgentRequiresMultiModalOrFire}, cutoff=${criteria.highConfidenceCutoff}`,
    outputSummary: `Priority=${priority} · ${riskFactors.length} factor(s) · ${missingInfo.length} missing info item(s)`,
    uncertaintyNotes:
      'Priority reflects site-configured review triage rules only; AI never independently certifies an industrial area as safe.',
  };

  return { priority, riskFactors, missingInfo, recommendedAction, log };
}

function isBlockedPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(hostname)) {
    const parts = hostname.split('.').map(Number);
    if (parts.length === 4) {
      if (
        parts[0] === 10 ||
        parts[0] === 127 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168)
      ) {
        return true;
      }
    }
  }
  return false;
}

// Agent 9 — Alert Management Agent
export async function runAlertManagementAgent(params: {
  workflowRunId: string;
  eventId: string;
  cameraId: string;
  category: string;
  priority: PriorityLevel;
  summary: string;
  settings: SystemSettings;
}): Promise<{ notification: NotificationRecord | null; log: AgentExecutionLog }> {
  const startedAt = Date.now();
  const { eventId, cameraId, category, priority, summary, settings } = params;

  if (priority === 'Low' && category === 'Routine Nominal Check') {
    const log: AgentExecutionLog = {
      workflowRunId: params.workflowRunId,
      timestamp: new Date().toISOString(),
      agentName: 'Agent 9 · Alert Management',
      status: 'SKIPPED',
      durationMs: Date.now() - startedAt,
      inputSummary: `Priority=${priority} (${category})`,
      outputSummary: 'No alert dispatched for routine nominal inspection.',
      uncertaintyNotes: 'Alert suppression prevents operator alarm fatigue.',
    };
    return { notification: null, log };
  }

  // Deduplication check within configured cooldown window
  const cutoffIso = new Date(
    Date.now() - settings.notificationPrefs.dedupeWindowSeconds * 1000
  ).toISOString();

  const recentDup = db
    .prepare(
      `SELECT n.id FROM notifications n
       JOIN safety_events e ON n.event_id = e.id
       WHERE e.camera_id = ? AND e.category = ? AND n.timestamp >= ? AND n.deduplicated = 0
       LIMIT 1`
    )
    .get(cameraId, category, cutoffIso) as { id: number } | undefined;

  const deduplicated = Boolean(recentDup);
  const nowIso = new Date().toISOString();
  const channels: string[] = [];
  if (settings.notificationPrefs.dashboardEnabled) channels.push('Dashboard');
  if (settings.notificationPrefs.localLogEnabled) channels.push('Local Log');

  let webhookStatus = '';
  const webhookUrl = settings.notificationPrefs.emailWebhookUrl?.trim();
  if (webhookUrl && !deduplicated) {
    try {
      const parsed = new URL(webhookUrl);
      if (
        parsed.protocol === 'https:' &&
        !isBlockedPrivateHost(parsed.hostname)
      ) {
        channels.push('Email Webhook');
        await fetch(parsed.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId,
            priority,
            category,
            cameraId,
            summary,
            timestamp: nowIso,
            advisory:
              'Prototype AI alert for human review only. Not a certified SIS alarm.',
          }),
          signal: AbortSignal.timeout(3000),
        });
      } else {
        webhookStatus = 'Webhook skipped (requires public HTTPS endpoint).';
      }
    } catch {
      webhookStatus = 'Webhook delivery failed; logged locally.';
    }
  }

  const message = `[${priority}] ${category} on ${cameraId}: ${summary}`;
  const info = db
    .prepare(
      `INSERT INTO notifications (timestamp, event_id, priority, channel, message, deduplicated, delivered)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      nowIso,
      eventId,
      priority,
      channels.join(' + ') || 'Local Log',
      message,
      deduplicated ? 1 : 0,
      deduplicated ? 0 : 1
    );

  const notification: NotificationRecord = {
    id: Number(info.lastInsertRowid),
    timestamp: nowIso,
    eventId,
    priority,
    channel: channels.join(' + ') || 'Local Log',
    message,
    deduplicated,
    delivered: !deduplicated,
  };

  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: nowIso,
    agentName: 'Agent 9 · Alert Management',
    status: deduplicated ? 'SKIPPED' : 'SUCCESS',
    durationMs: Date.now() - startedAt,
    inputSummary: `Event=${eventId} · Priority=${priority}`,
    outputSummary: deduplicated
      ? `Alert deduplicated (within ${settings.notificationPrefs.dedupeWindowSeconds}s cooldown)`
      : `Notification recorded on [${notification.channel}]`,
    uncertaintyNotes:
      webhookStatus ||
      'Notification is advisory for human review only; no automated plant shutdown or equipment control triggered.',
  };

  return { notification, log };
}
