import { db, getSettings, mapEventRow } from '../database/db.ts';
import { getGeminiClient, GEMINI_ASSISTANT_MODEL } from '../gemini.ts';
import { getRecentSensorReadings } from './sensorAgent.ts';
import type {
  AgentExecutionLog,
  NotificationRecord,
  ReviewAuditEntry,
  ReviewStatus,
  SafetyEventRecord,
} from '../../src/types/safety.ts';

// Agent 10 — Memory & Incident History Agent
export function saveEventRecord(event: SafetyEventRecord): SafetyEventRecord {
  db.prepare(
    `INSERT INTO safety_events (
      id, timestamp, camera_id, camera_name, category, priority,
      verification_status, review_status, confidence_avg, summary,
      detections_json, sensor_snapshot_json, verification_json,
      risk_factors_json, missing_info_json, evidence_image_data,
      reviewer, reviewed_at, operator_feedback
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.id,
    event.timestamp,
    event.cameraId,
    event.cameraName,
    event.category,
    event.priority,
    event.verificationStatus,
    event.reviewStatus,
    event.confidenceAvg,
    event.summary,
    JSON.stringify(event.detections),
    event.sensorSnapshot ? JSON.stringify(event.sensorSnapshot) : null,
    JSON.stringify(event.verification),
    JSON.stringify(event.riskFactors),
    JSON.stringify(event.missingInfo),
    event.evidenceImageData,
    event.reviewer,
    event.reviewedAt,
    event.operatorFeedback
  );

  db.prepare(
    `INSERT INTO review_history (event_id, timestamp, previous_status, new_status, reviewer, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    event.id,
    event.timestamp,
    'Created',
    event.reviewStatus,
    'Multi-Agent Pipeline',
    'AI inspection completed and queued for human review.'
  );

  return event;
}

export function saveAgentLogs(logs: AgentExecutionLog[]): void {
  const stmt = db.prepare(
    `INSERT INTO agent_logs (
      workflow_run_id, timestamp, agent_name, status, duration_ms,
      input_summary, output_summary, uncertainty_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const tx = db.transaction((items: AgentExecutionLog[]) => {
    for (const l of items) {
      stmt.run(
        l.workflowRunId,
        l.timestamp,
        l.agentName,
        l.status,
        l.durationMs,
        l.inputSummary,
        l.outputSummary,
        l.uncertaintyNotes
      );
    }
  });
  tx(logs);
}

export function queryEvents(filters?: {
  search?: string;
  category?: string;
  priority?: string;
  reviewStatus?: string;
  sinceIso?: string;
  limit?: number;
}): SafetyEventRecord[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters?.category && filters.category !== 'ALL') {
    conditions.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.priority && filters.priority !== 'ALL') {
    conditions.push('priority = ?');
    params.push(filters.priority);
  }
  if (filters?.reviewStatus && filters.reviewStatus !== 'ALL') {
    conditions.push('review_status = ?');
    params.push(filters.reviewStatus);
  }
  if (filters?.sinceIso) {
    conditions.push('timestamp >= ?');
    params.push(filters.sinceIso);
  }
  if (filters?.search && filters.search.trim()) {
    conditions.push(
      '(id LIKE ? OR summary LIKE ? OR camera_name LIKE ? OR category LIKE ? OR verification_status LIKE ?)'
    );
    const pattern = `%${filters.search.trim()}%`;
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, filters?.limit ?? 100));
  params.push(limit);

  const rows = db
    .prepare(
      `SELECT * FROM safety_events ${whereClause} ORDER BY timestamp DESC LIMIT ?`
    )
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map(mapEventRow);
}

export function getEventById(id: string): {
  event: SafetyEventRecord | null;
  auditTrail: ReviewAuditEntry[];
} {
  const row = db
    .prepare('SELECT * FROM safety_events WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return { event: null, auditTrail: [] };

  const historyRows = db
    .prepare(
      'SELECT * FROM review_history WHERE event_id = ? ORDER BY id ASC'
    )
    .all(id) as Array<Record<string, unknown>>;

  return {
    event: mapEventRow(row),
    auditTrail: historyRows.map((h) => ({
      id: Number(h.id),
      eventId: String(h.event_id),
      timestamp: String(h.timestamp),
      previousStatus: String(h.previous_status),
      newStatus: String(h.new_status) as ReviewStatus,
      reviewer: String(h.reviewer),
      notes: String(h.notes),
    })),
  };
}

export function updateEventReview(params: {
  eventId: string;
  newStatus: ReviewStatus;
  reviewer: string;
  operatorFeedback: string;
}): { event: SafetyEventRecord; auditTrail: ReviewAuditEntry[] } {
  const existing = db
    .prepare('SELECT * FROM safety_events WHERE id = ?')
    .get(params.eventId) as Record<string, unknown> | undefined;

  if (!existing) {
    throw new Error(`Safety event ${params.eventId} not found.`);
  }

  const prevStatus = String(existing.review_status);
  const nowIso = new Date().toISOString();
  const reviewer = params.reviewer.trim() || 'HSE Shift Operator';
  const feedback = params.operatorFeedback.trim();

  db.prepare(
    `UPDATE safety_events
     SET review_status = ?, reviewer = ?, reviewed_at = ?, operator_feedback = ?
     WHERE id = ?`
  ).run(params.newStatus, reviewer, nowIso, feedback, params.eventId);

  db.prepare(
    `INSERT INTO review_history (event_id, timestamp, previous_status, new_status, reviewer, notes)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    params.eventId,
    nowIso,
    prevStatus,
    params.newStatus,
    reviewer,
    feedback || `Status updated from ${prevStatus} to ${params.newStatus}.`
  );

  const updated = getEventById(params.eventId);
  if (!updated.event) {
    throw new Error('Failed to retrieve updated event.');
  }
  return { event: updated.event, auditTrail: updated.auditTrail };
}

export function getRecentAgentLogs(limit = 48): AgentExecutionLog[] {
  const rows = db
    .prepare('SELECT * FROM agent_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    workflowRunId: String(r.workflow_run_id),
    timestamp: String(r.timestamp),
    agentName: String(r.agent_name),
    status: String(r.status) as AgentExecutionLog['status'],
    durationMs: Number(r.duration_ms),
    inputSummary: String(r.input_summary),
    outputSummary: String(r.output_summary),
    uncertaintyNotes: String(r.uncertainty_notes),
  }));
}

export function getRecentNotifications(limit = 30): NotificationRecord[] {
  const rows = db
    .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    timestamp: String(r.timestamp),
    eventId: String(r.event_id),
    priority: String(r.priority) as NotificationRecord['priority'],
    channel: String(r.channel),
    message: String(r.message),
    deduplicated: Boolean(r.deduplicated),
    delivered: Boolean(r.delivered),
  }));
}

// Agent 11 — Reporting Agent
export interface SafetySummaryReport {
  generatedAt: string;
  reportType: 'daily' | 'events' | 'review_status';
  totals: {
    totalEvents: number;
    pendingReviews: number;
    confirmedIncidents: number;
    rejectedFalsePositives: number;
    escalatedEvents: number;
    resolvedEvents: number;
    aiPredictionsUnverified: number;
  };
  priorityBreakdown: Record<string, number>;
  categoryBreakdown: Record<string, number>;
  events: SafetyEventRecord[];
  sensorSummary: {
    totalReadings: number;
    thresholdExcursions: number;
    latestSource: string;
  };
  disclaimer: string;
}

export function generateSafetyReport(
  reportType: 'daily' | 'events' | 'review_status' = 'daily'
): SafetySummaryReport {
  const sinceIso =
    reportType === 'daily'
      ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      : undefined;

  const events = queryEvents({ sinceIso, limit: 200 });
  const sensors = getRecentSensorReadings(100);

  const priorityBreakdown: Record<string, number> = {
    Urgent: 0,
    High: 0,
    Medium: 0,
    Low: 0,
  };
  const categoryBreakdown: Record<string, number> = {};

  let pendingReviews = 0;
  let confirmedIncidents = 0;
  let rejectedFalsePositives = 0;
  let escalatedEvents = 0;
  let resolvedEvents = 0;

  for (const ev of events) {
    priorityBreakdown[ev.priority] = (priorityBreakdown[ev.priority] ?? 0) + 1;
    categoryBreakdown[ev.category] = (categoryBreakdown[ev.category] ?? 0) + 1;
    if (ev.reviewStatus === 'Pending review') pendingReviews += 1;
    if (ev.reviewStatus === 'Confirmed') confirmedIncidents += 1;
    if (ev.reviewStatus === 'Rejected') rejectedFalsePositives += 1;
    if (ev.reviewStatus === 'Escalated') escalatedEvents += 1;
    if (ev.reviewStatus === 'Resolved') resolvedEvents += 1;
  }

  return {
    generatedAt: new Date().toISOString(),
    reportType,
    totals: {
      totalEvents: events.length,
      pendingReviews,
      confirmedIncidents,
      rejectedFalsePositives,
      escalatedEvents,
      resolvedEvents,
      aiPredictionsUnverified: pendingReviews + escalatedEvents,
    },
    priorityBreakdown,
    categoryBreakdown,
    events,
    sensorSummary: {
      totalReadings: sensors.length,
      thresholdExcursions: sensors.filter(
        (s) => s.alarmState === 'THRESHOLD_EXCEEDED'
      ).length,
      latestSource: sensors[sensors.length - 1]?.source ?? 'none',
    },
    disclaimer:
      'RESEARCH & DEMONSTRATION PROTOTYPE: AI-generated detections and risk scores are advisory screening predictions only and are strictly separated from human-verified safety incidents.',
  };
}

function escapeCsv(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportEventsCsv(reportType: 'daily' | 'events' | 'review_status'): string {
  const report = generateSafetyReport(reportType);
  const headers = [
    'Event ID',
    'Timestamp',
    'Classification Source',
    'Camera Name',
    'Category',
    'Priority',
    'Model Confidence Avg',
    'Verification Status',
    'Review Status',
    'Reviewer',
    'Reviewed At',
    'H2S (ppm)',
    'CH4 (%LEL)',
    'Temp (C)',
    'Pressure (bar)',
    'Sensor Source',
    'Summary',
    'Operator Feedback',
  ];

  const rows = report.events.map((ev) => [
    ev.id,
    ev.timestamp,
    ev.reviewStatus === 'Confirmed' || ev.reviewStatus === 'Resolved'
      ? 'Human-Verified Record'
      : 'AI Screening Prediction',
    ev.cameraName,
    ev.category,
    ev.priority,
    ev.confidenceAvg,
    ev.verificationStatus,
    ev.reviewStatus,
    ev.reviewer ?? '',
    ev.reviewedAt ?? '',
    ev.sensorSnapshot?.gasH2sPpm ?? '',
    ev.sensorSnapshot?.gasCh4Lel ?? '',
    ev.sensorSnapshot?.temperatureC ?? '',
    ev.sensorSnapshot?.pressureBar ?? '',
    ev.sensorSnapshot?.source ?? '',
    ev.summary,
    ev.operatorFeedback ?? '',
  ]);

  return [headers, ...rows]
    .map((line) => line.map(escapeCsv).join(','))
    .join('\n');
}

// Agent 12 — Safety Assistant Agent (Strictly Grounded in SQLite Records)
export async function runSafetyAssistantAgent(params: {
  question: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{ answer: string; referencedEventIds: string[] }> {
  const ai = getGeminiClient();
  const events = queryEvents({ limit: 50 });
  const sensors = getRecentSensorReadings(15);
  const notifications = getRecentNotifications(15);
  const agentLogs = getRecentAgentLogs(24);
  const settings = getSettings();

  const compactEvents = events.map((e) => ({
    id: e.id,
    timestamp: e.timestamp,
    cameraName: e.cameraName,
    category: e.category,
    priority: e.priority,
    reviewStatus: e.reviewStatus,
    verificationStatus: e.verificationStatus,
    confidenceAvg: e.confidenceAvg,
    summary: e.summary,
    riskFactors: e.riskFactors,
    missingInfo: e.missingInfo,
    detections: e.detections.map((d) => ({
      agent: d.agent,
      label: d.label,
      confidence: d.confidence,
      severityHint: d.severityHint,
    })),
    sensorSnapshot: e.sensorSnapshot
      ? {
          source: e.sensorSnapshot.source,
          h2sPpm: e.sensorSnapshot.gasH2sPpm,
          ch4Lel: e.sensorSnapshot.gasCh4Lel,
          vocPpm: e.sensorSnapshot.gasVocPpm,
          tempC: e.sensorSnapshot.temperatureC,
          pressureBar: e.sensorSnapshot.pressureBar,
          alarmState: e.sensorSnapshot.alarmState,
        }
      : null,
    reviewer: e.reviewer,
    operatorFeedback: e.operatorFeedback,
  }));

  const dbContext = {
    currentTimeUtc: new Date().toISOString(),
    totalStoredEvents: events.length,
    pendingReviewCount: events.filter((e) => e.reviewStatus === 'Pending review').length,
    urgentEventsCount: events.filter((e) => e.priority === 'Urgent').length,
    events: compactEvents,
    recentSensorReadings: sensors,
    recentSensorAlarms: sensors.filter((s) => s.alarmState === 'THRESHOLD_EXCEEDED'),
    recentNotifications: notifications,
    recentAgentLogs: agentLogs.slice(0, 12),
    configuredThresholds: settings.sensorThresholds,
    configuredRiskPolicy: settings.riskCriteria,
  };

  const systemInstruction = [
    'You are Agent 12 (Safety Assistant Agent) in the PetroGuard AI Petroleum Safety Monitoring System.',
    'STRICT GROUNDING RULES:',
    '1. Answer ONLY using the real SQLite database records supplied in the JSON context below.',
    '2. NEVER invent events, timestamps, sensor readings, or camera detections. If the database has 0 matching events, state that clearly and suggest running an inspection in Live Monitoring.',
    '3. Clearly distinguish AI predictions (Pending review) from Human-Verified incidents (Confirmed / Resolved / Rejected).',
    '4. Always cite specific Event IDs (e.g., EVT-...), timestamps, confidence scores, and sensor sources (noting when telemetry is SIMULATED).',
    '5. Never claim a facility area is safe or recommend bypassing certified safety instrumented systems (SIS).',
  ].join('\n');

  const conversationHistory = (params.history ?? [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = [
    'DATABASE SNAPSHOT (SQLite live query):',
    JSON.stringify(dbContext),
    '',
    conversationHistory ? `CONVERSATION HISTORY:\n${conversationHistory}\n` : '',
    `OPERATOR QUESTION: ${params.question}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_ASSISTANT_MODEL,
    contents: prompt,
    config: {
      systemInstruction,
    },
  });

  const answer =
    response.text?.trim() ||
    'Unable to generate an assistant response from the current database records.';

  const referencedEventIds = events
    .map((e) => e.id)
    .filter((id) => answer.includes(id));

  return { answer, referencedEventIds };
}
