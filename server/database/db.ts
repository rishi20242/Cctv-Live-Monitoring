import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import type {
  CameraInfo,
  SensorReading,
  SystemSettings,
  SafetyEventRecord,
  ReviewStatus,
  PriorityLevel,
  EventCategory,
} from '../../src/types/safety.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'petroleum_safety.db');
export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export const DEFAULT_SETTINGS: SystemSettings = {
  cameraModel: 'Facility CCTV + Gemini Vision Multimodal Inspector',
  defaultCameraId: 'cam-walkway-01',
  visionModel: 'gemini-4-hydrogen',
  thresholds: {
    ppe: 0.55,
    fireSmoke: 0.5,
    restrictedZone: 0.55,
    housekeeping: 0.55,
  },
  sensorThresholds: {
    h2sPpm: 10.0,
    ch4Lel: 10.0,
    vocPpm: 50.0,
    tempC: 55.0,
    pressureMinBar: 1.5,
    pressureMaxBar: 14.0,
    staleSeconds: 45,
  },
  sensorSource: 'simulated',
  mqttConfig: {
    brokerUrl: '',
    topic: 'refinery/sector-a/telemetry',
    connected: false,
    lastMessageAt: null,
  },
  notificationPrefs: {
    dashboardEnabled: true,
    localLogEnabled: true,
    emailWebhookUrl: '',
    dedupeWindowSeconds: 120,
  },
  riskCriteria: {
    urgentRequiresMultiModalOrFire: true,
    highConfidenceCutoff: 0.78,
    autoEscalateGasMultiplier: 1.5,
    facilityPolicyNote:
      'Site SOP-HSE-04: All AI detections require human HSE operator verification before incident classification. Prototype never actuates SIS or ESD valves.',
  },
  zones: [
    {
      id: 'zone-tank-apron',
      name: 'Tank Farm Pump Skid Apron',
      cameraId: 'cam-tankfarm-03',
      policy: 'No unauthorized entry during active transfer; hardhats and H2S personal monitors mandatory.',
      maxOccupancy: 0,
      polygon: [
        { x: 320, y: 540 },
        { x: 920, y: 500 },
        { x: 950, y: 920 },
        { x: 580, y: 940 },
      ],
      enabled: true,
    },
    {
      id: 'zone-manifold-flange',
      name: 'High-Pressure Manifold Pad',
      cameraId: 'cam-manifold-02',
      policy: 'Restricted flange containment zone; keep walkways unobstructed.',
      maxOccupancy: 1,
      polygon: [
        { x: 350, y: 450 },
        { x: 640, y: 450 },
        { x: 650, y: 880 },
        { x: 350, y: 880 },
      ],
      enabled: true,
    },
  ],
};

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS safety_events (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      camera_id TEXT NOT NULL,
      camera_name TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      review_status TEXT NOT NULL,
      confidence_avg REAL NOT NULL,
      summary TEXT NOT NULL,
      detections_json TEXT NOT NULL,
      sensor_snapshot_json TEXT,
      verification_json TEXT NOT NULL,
      risk_factors_json TEXT NOT NULL,
      missing_info_json TEXT NOT NULL,
      evidence_image_data TEXT NOT NULL,
      reviewer TEXT,
      reviewed_at TEXT,
      operator_feedback TEXT
    );

    CREATE TABLE IF NOT EXISTS camera_records (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      preview_url TEXT NOT NULL,
      status TEXT NOT NULL,
      last_frame_at TEXT,
      last_quality_status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sensor_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      source TEXT NOT NULL,
      sensor_id TEXT NOT NULL,
      gas_h2s_ppm REAL NOT NULL,
      gas_ch4_lel REAL NOT NULL,
      gas_voc_ppm REAL NOT NULL,
      temperature_c REAL NOT NULL,
      humidity_pct REAL NOT NULL,
      pressure_bar REAL NOT NULL,
      sensor_status TEXT NOT NULL,
      alarm_state TEXT NOT NULL,
      quality_notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workflow_run_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      status TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      input_summary TEXT NOT NULL,
      output_summary TEXT NOT NULL,
      uncertainty_notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS review_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      reviewer TEXT NOT NULL,
      notes TEXT NOT NULL,
      FOREIGN KEY (event_id) REFERENCES safety_events(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      event_id TEXT NOT NULL,
      priority TEXT NOT NULL,
      channel TEXT NOT NULL,
      message TEXT NOT NULL,
      deduplicated INTEGER NOT NULL DEFAULT 0,
      delivered INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  seedDefaultsIfEmpty();
}

function seedDefaultsIfEmpty(): void {
  const settingsRow = db
    .prepare('SELECT value_json FROM system_settings WHERE key = ?')
    .get('global') as { value_json: string } | undefined;

  if (!settingsRow) {
    db.prepare(
      'INSERT INTO system_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
    ).run('global', JSON.stringify(DEFAULT_SETTINGS), new Date().toISOString());
  }

  const camCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM camera_records').get() as { cnt: number }
  ).cnt;

  if (camCount === 0) {
    const insertCam = db.prepare(`
      INSERT INTO camera_records (id, name, location, feed_type, preview_url, status, last_frame_at, last_quality_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const cameras: CameraInfo[] = [
      {
        id: 'cam-walkway-01',
        name: 'CAM-01 Process Catwalk',
        location: 'Distillation Unit A — Elevated Walkway',
        feedType: 'facility_feed',
        previewUrl: '/src/assets/images/cam_refinery_walkway_1795735436292.jpg',
        status: 'ONLINE',
        lastFrameAt: new Date(Date.now() - 180000).toISOString(),
        lastQualityStatus: 'Good',
      },
      {
        id: 'cam-manifold-02',
        name: 'CAM-07 Manifold East',
        location: 'Pipeline Valve Manifold Station',
        feedType: 'facility_feed',
        previewUrl: '/src/assets/images/cam_flare_manifold_1795735437718.jpg',
        status: 'ONLINE',
        lastFrameAt: new Date(Date.now() - 420000).toISOString(),
        lastQualityStatus: 'Good',
      },
      {
        id: 'cam-tankfarm-03',
        name: 'CAM-03 Tank Farm Perimeter',
        location: 'Crude Storage Tank Apron & Pump Skid',
        feedType: 'facility_feed',
        previewUrl: '/src/assets/images/cam_tank_farm_zone_1795735437709.jpg',
        status: 'ONLINE',
        lastFrameAt: new Date(Date.now() - 900000).toISOString(),
        lastQualityStatus: 'Good',
      },
      {
        id: 'cam-pumphouse-04',
        name: 'CAM-04 Pump Bay 2',
        location: 'Compressor & Transfer Pump House',
        feedType: 'facility_feed',
        previewUrl: '/src/assets/images/cam_pump_house_nominal_1795735439118.jpg',
        status: 'ONLINE',
        lastFrameAt: new Date(Date.now() - 1500000).toISOString(),
        lastQualityStatus: 'Good',
      },
    ];
    for (const cam of cameras) {
      insertCam.run(
        cam.id,
        cam.name,
        cam.location,
        cam.feedType,
        cam.previewUrl,
        cam.status,
        cam.lastFrameAt,
        cam.lastQualityStatus
      );
    }
  }

  const sensorCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM sensor_records').get() as { cnt: number }
  ).cnt;

  if (sensorCount === 0) {
    const insertSensor = db.prepare(`
      INSERT INTO sensor_records (
        timestamp, source, sensor_id, gas_h2s_ppm, gas_ch4_lel, gas_voc_ppm,
        temperature_c, humidity_pct, pressure_bar, sensor_status, alarm_state, quality_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const now = Date.now();
    for (let i = 11; i >= 0; i--) {
      const ts = new Date(now - i * 30000).toISOString();
      const isMinorSpike = i === 3;
      const h2s = isMinorSpike ? 4.2 : Number((0.6 + Math.sin(i * 0.7) * 0.35).toFixed(2));
      const ch4 = isMinorSpike ? 3.8 : Number((1.4 + Math.cos(i * 0.5) * 0.4).toFixed(2));
      const voc = isMinorSpike ? 24.5 : Number((8.2 + Math.sin(i * 0.9) * 2.1).toFixed(1));
      const temp = Number((31.2 + Math.sin(i * 0.4) * 1.1).toFixed(1));
      const hum = Number((54.0 + Math.cos(i * 0.3) * 3.0).toFixed(1));
      const press = Number((6.4 + Math.sin(i * 0.6) * 0.25).toFixed(2));
      insertSensor.run(
        ts,
        'simulated',
        'SECTOR-A-ARRAY-01',
        h2s,
        ch4,
        voc,
        temp,
        hum,
        press,
        'ONLINE',
        'NORMAL',
        'Simulated baseline telemetry stream (no physical field bus attached).'
      );
    }
  }
}

export function getSettings(): SystemSettings {
  const row = db
    .prepare('SELECT value_json FROM system_settings WHERE key = ?')
    .get('global') as { value_json: string } | undefined;
  if (!row) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: SystemSettings): SystemSettings {
  db.prepare(
    `INSERT INTO system_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run('global', JSON.stringify(settings), new Date().toISOString());
  return settings;
}

export function mapEventRow(row: Record<string, unknown>): SafetyEventRecord {
  return {
    id: String(row.id),
    timestamp: String(row.timestamp),
    cameraId: String(row.camera_id),
    cameraName: String(row.camera_name),
    category: String(row.category) as EventCategory,
    priority: String(row.priority) as PriorityLevel,
    verificationStatus: String(row.verification_status),
    reviewStatus: String(row.review_status) as ReviewStatus,
    confidenceAvg: Number(row.confidence_avg),
    summary: String(row.summary),
    detections: JSON.parse(String(row.detections_json || '[]')),
    sensorSnapshot: row.sensor_snapshot_json
      ? JSON.parse(String(row.sensor_snapshot_json))
      : null,
    verification: JSON.parse(String(row.verification_json || '{}')),
    riskFactors: JSON.parse(String(row.risk_factors_json || '[]')),
    missingInfo: JSON.parse(String(row.missing_info_json || '[]')),
    evidenceImageData: String(row.evidence_image_data || ''),
    reviewer: row.reviewer ? String(row.reviewer) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    operatorFeedback: row.operator_feedback ? String(row.operator_feedback) : null,
  };
}
