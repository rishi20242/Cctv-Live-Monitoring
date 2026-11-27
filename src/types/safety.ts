export type PriorityLevel = 'Urgent' | 'High' | 'Medium' | 'Low';

export type ReviewStatus =
  | 'Pending review'
  | 'Confirmed'
  | 'Rejected'
  | 'Escalated'
  | 'Resolved';

export type EventCategory =
  | 'PPE Concern'
  | 'Fire / Smoke Indicator'
  | 'Restricted Zone Entry'
  | 'Housekeeping / Visual Hazard'
  | 'Sensor Threshold Violation'
  | 'Multi-Modal Anomaly'
  | 'Routine Nominal Check';

export type SensorDataSource = 'simulated' | 'csv' | 'mqtt';

export interface BoundingBox {
  ymin: number; // 0..1000
  xmin: number; // 0..1000
  ymax: number; // 0..1000
  xmax: number; // 0..1000
}

export interface VisionDetection {
  id: string;
  agent: 'ppe' | 'fire_smoke' | 'restricted_zone' | 'housekeeping';
  category: string;
  label: string;
  confidence: number; // 0..1
  bbox: BoundingBox;
  severityHint: 'concern' | 'indicator' | 'nominal';
  notes: string;
}

export interface ImageQualityReport {
  brightness: number; // 0..255
  contrast: number; // 0..128
  sharpness: number; // 0..100
  qualityStatus: 'Good' | 'Degraded' | 'Poor';
  issues: string[];
}

export interface ZonePoint {
  x: number; // 0..1000 normalized
  y: number; // 0..1000 normalized
}

export interface RestrictedZoneConfig {
  id: string;
  name: string;
  cameraId: string;
  policy: string;
  maxOccupancy: number;
  polygon: ZonePoint[];
  enabled: boolean;
}

export interface CameraInfo {
  id: string;
  name: string;
  location: string;
  feedType: 'facility_feed' | 'webcam' | 'upload';
  previewUrl: string;
  status: 'ONLINE' | 'DEGRADED' | 'OFFLINE';
  lastFrameAt: string | null;
  lastQualityStatus: 'Good' | 'Degraded' | 'Poor' | 'Unknown';
}

export interface SensorReading {
  id?: number;
  timestamp: string;
  source: SensorDataSource;
  sensorId: string;
  gasH2sPpm: number;
  gasCh4Lel: number;
  gasVocPpm: number;
  temperatureC: number;
  humidityPct: number;
  pressureBar: number;
  sensorStatus: 'ONLINE' | 'DEGRADED' | 'STALE' | 'OFFLINE';
  alarmState: 'NORMAL' | 'ADVISORY' | 'THRESHOLD_EXCEEDED';
  qualityNotes: string;
}

export interface VerificationAssessment {
  status:
    | 'Corroborated Multi-Modal Signal'
    | 'Visual-Only Indicator (Unconfirmed by Sensors)'
    | 'Sensor-Only Excursion (No Visual Anomaly)'
    | 'Uncertain / Degraded Telemetry'
    | 'No Hazard Indicators Detected';
  conflicts: string[];
  uncertainties: string[];
  dataQualitySummary: string;
  requiresHumanReview: boolean;
}

export interface SafetyEventRecord {
  id: string;
  timestamp: string;
  cameraId: string;
  cameraName: string;
  category: EventCategory;
  priority: PriorityLevel;
  verificationStatus: string;
  reviewStatus: ReviewStatus;
  confidenceAvg: number;
  summary: string;
  detections: VisionDetection[];
  sensorSnapshot: SensorReading | null;
  verification: VerificationAssessment;
  riskFactors: string[];
  missingInfo: string[];
  evidenceImageData: string;
  reviewer: string | null;
  reviewedAt: string | null;
  operatorFeedback: string | null;
}

export interface ReviewAuditEntry {
  id: number;
  eventId: string;
  timestamp: string;
  previousStatus: string;
  newStatus: ReviewStatus;
  reviewer: string;
  notes: string;
}

export interface AgentExecutionLog {
  id?: number;
  workflowRunId: string;
  timestamp: string;
  agentName: string;
  status: 'SUCCESS' | 'WARNING' | 'SKIPPED' | 'ERROR';
  durationMs: number;
  inputSummary: string;
  outputSummary: string;
  uncertaintyNotes: string;
}

export interface NotificationRecord {
  id: number;
  timestamp: string;
  eventId: string;
  priority: PriorityLevel;
  channel: string;
  message: string;
  deduplicated: boolean;
  delivered: boolean;
}

export interface SystemSettings {
  cameraModel: string;
  defaultCameraId: string;
  visionModel: string;
  thresholds: {
    ppe: number;
    fireSmoke: number;
    restrictedZone: number;
    housekeeping: number;
  };
  sensorThresholds: {
    h2sPpm: number;
    ch4Lel: number;
    vocPpm: number;
    tempC: number;
    pressureMinBar: number;
    pressureMaxBar: number;
    staleSeconds: number;
  };
  sensorSource: SensorDataSource;
  mqttConfig: {
    brokerUrl: string;
    topic: string;
    connected: boolean;
    lastMessageAt?: string | null;
  };
  notificationPrefs: {
    dashboardEnabled: boolean;
    localLogEnabled: boolean;
    emailWebhookUrl: string;
    dedupeWindowSeconds: number;
  };
  riskCriteria: {
    urgentRequiresMultiModalOrFire: boolean;
    highConfidenceCutoff: number;
    autoEscalateGasMultiplier: number;
    facilityPolicyNote: string;
  };
  zones: RestrictedZoneConfig[];
}

export interface AgentDeliberationStep {
  step: number;
  phase: 'PLAN' | 'PERCEIVE' | 'VERIFY' | 'REFLECT' | 'TRIAGE' | 'ACT';
  agentName: string;
  decision: string;
  rationale: string;
  timestamp: string;
}

export interface AssistantToolTrace {
  name: string;
  args: Record<string, unknown>;
  summary: string;
  durationMs: number;
}

export interface WorkflowInspectionResult {
  workflowRunId: string;
  event: SafetyEventRecord | null;
  detections: VisionDetection[];
  imageQuality: ImageQualityReport;
  sensorSnapshot: SensorReading | null;
  verification: VerificationAssessment;
  priority: PriorityLevel;
  riskFactors: string[];
  missingInfo: string[];
  notification: NotificationRecord | null;
  agentLogs: AgentExecutionLog[];
  deliberation: AgentDeliberationStep[];
  reflectionTriggered: boolean;
}

export interface WatchdogCycleResult {
  cycleId: string;
  timestamp: string;
  selectedCameraId: string;
  selectedCameraName: string;
  selectionReason: string;
  sensorStatusSummary: string;
  workflowResult: WorkflowInspectionResult;
}

export interface OverviewPayload {
  systemStatus: string;
  totalEvents: number;
  pendingReviews: number;
  urgentCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  cameras: CameraInfo[];
  latestSensor: SensorReading | null;
  recentEvents: SafetyEventRecord[];
  recentLogs: AgentExecutionLog[];
  recentNotifications: NotificationRecord[];
}
