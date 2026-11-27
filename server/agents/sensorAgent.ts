import mqtt, { MqttClient } from 'mqtt';
import { db, getSettings, saveSettings } from '../database/db.ts';
import type {
  AgentExecutionLog,
  SensorDataSource,
  SensorReading,
  SystemSettings,
} from '../../src/types/safety.ts';

let activeMqttClient: MqttClient | null = null;
let mqttLastError: string | null = null;

export interface SensorAssessment {
  latestReading: SensorReading | null;
  violations: string[];
  isStale: boolean;
  dataQualityIssues: string[];
  log: AgentExecutionLog;
}

function mapSensorRow(r: Record<string, unknown>): SensorReading {
  return {
    id: Number(r.id),
    timestamp: String(r.timestamp),
    source: String(r.source) as SensorDataSource,
    sensorId: String(r.sensor_id),
    gasH2sPpm: Number(r.gas_h2s_ppm),
    gasCh4Lel: Number(r.gas_ch4_lel),
    gasVocPpm: Number(r.gas_voc_ppm),
    temperatureC: Number(r.temperature_c),
    humidityPct: Number(r.humidity_pct),
    pressureBar: Number(r.pressure_bar),
    sensorStatus: String(r.sensor_status) as SensorReading['sensorStatus'],
    alarmState: String(r.alarm_state) as SensorReading['alarmState'],
    qualityNotes: String(r.quality_notes),
  };
}

export function getRecentSensorReadings(limit = 40): SensorReading[] {
  const rows = db
    .prepare('SELECT * FROM sensor_records ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map(mapSensorRow).reverse();
}

export function getLatestSensorReading(): SensorReading | null {
  const row = db
    .prepare('SELECT * FROM sensor_records ORDER BY id DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined;
  return row ? mapSensorRow(row) : null;
}

export function insertSensorReading(reading: Omit<SensorReading, 'id'>): SensorReading {
  const settings = getSettings();
  const violations = evaluateThresholds(reading, settings);
  const alarmState: SensorReading['alarmState'] =
    violations.length > 0 ? 'THRESHOLD_EXCEEDED' : reading.alarmState;

  const info = db
    .prepare(
      `INSERT INTO sensor_records (
        timestamp, source, sensor_id, gas_h2s_ppm, gas_ch4_lel, gas_voc_ppm,
        temperature_c, humidity_pct, pressure_bar, sensor_status, alarm_state, quality_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      reading.timestamp,
      reading.source,
      reading.sensorId,
      reading.gasH2sPpm,
      reading.gasCh4Lel,
      reading.gasVocPpm,
      reading.temperatureC,
      reading.humidityPct,
      reading.pressureBar,
      reading.sensorStatus,
      alarmState,
      reading.qualityNotes
    );

  return {
    ...reading,
    id: Number(info.lastInsertRowid),
    alarmState,
  };
}

export function evaluateThresholds(
  reading: Pick<
    SensorReading,
    'gasH2sPpm' | 'gasCh4Lel' | 'gasVocPpm' | 'temperatureC' | 'pressureBar'
  >,
  settings: SystemSettings
): string[] {
  const t = settings.sensorThresholds;
  const violations: string[] = [];
  if (reading.gasH2sPpm > t.h2sPpm) {
    violations.push(
      `H2S ${reading.gasH2sPpm} ppm exceeds configured threshold (${t.h2sPpm} ppm)`
    );
  }
  if (reading.gasCh4Lel > t.ch4Lel) {
    violations.push(
      `CH4 ${reading.gasCh4Lel}% LEL exceeds configured threshold (${t.ch4Lel}% LEL)`
    );
  }
  if (reading.gasVocPpm > t.vocPpm) {
    violations.push(
      `VOC ${reading.gasVocPpm} ppm exceeds configured threshold (${t.vocPpm} ppm)`
    );
  }
  if (reading.temperatureC > t.tempC) {
    violations.push(
      `Temperature ${reading.temperatureC}°C exceeds configured threshold (${t.tempC}°C)`
    );
  }
  if (
    reading.pressureBar < t.pressureMinBar ||
    reading.pressureBar > t.pressureMaxBar
  ) {
    violations.push(
      `Line pressure ${reading.pressureBar} bar outside configured range (${t.pressureMinBar}–${t.pressureMaxBar} bar)`
    );
  }
  return violations;
}

export function generateSimulatedTick(injectAnomaly?: 'gas' | 'thermal' | 'pressure'): SensorReading {
  const prev = getLatestSensorReading();
  const baseH2s = prev ? prev.gasH2sPpm : 0.8;
  const baseCh4 = prev ? prev.gasCh4Lel : 1.5;
  const baseVoc = prev ? prev.gasVocPpm : 9.0;
  const baseTemp = prev ? prev.temperatureC : 31.5;
  const baseHum = prev ? prev.humidityPct : 54.0;
  const basePress = prev ? prev.pressureBar : 6.4;

  let h2s = Math.max(0.1, Number((baseH2s * 0.7 + 0.8 * 0.3 + (Math.random() - 0.5) * 0.4).toFixed(2)));
  let ch4 = Math.max(0.2, Number((baseCh4 * 0.7 + 1.5 * 0.3 + (Math.random() - 0.5) * 0.5).toFixed(2)));
  let voc = Math.max(1.0, Number((baseVoc * 0.7 + 9.0 * 0.3 + (Math.random() - 0.5) * 2.5).toFixed(1)));
  let temp = Number((baseTemp * 0.8 + 31.5 * 0.2 + (Math.random() - 0.5) * 0.8).toFixed(1));
  const hum = Math.min(95, Math.max(20, Number((baseHum + (Math.random() - 0.5) * 1.5).toFixed(1))));
  let press = Math.max(0.5, Number((basePress * 0.8 + 6.4 * 0.2 + (Math.random() - 0.5) * 0.2).toFixed(2)));
  let note = 'Simulated telemetry reading (non-certified test stream).';

  if (injectAnomaly === 'gas') {
    h2s = Number((12.5 + Math.random() * 6).toFixed(2));
    ch4 = Number((14.2 + Math.random() * 5).toFixed(2));
    voc = Number((68.0 + Math.random() * 20).toFixed(1));
    note = 'SIMULATED TEST ANOMALY: Hydrocarbon/H2S release scenario injected for validation.';
  } else if (injectAnomaly === 'thermal') {
    temp = Number((64.5 + Math.random() * 8).toFixed(1));
    voc = Number((54.0 + Math.random() * 12).toFixed(1));
    note = 'SIMULATED TEST ANOMALY: Elevated manifold thermal signature injected for validation.';
  } else if (injectAnomaly === 'pressure') {
    press = Number((15.8 + Math.random() * 2).toFixed(2));
    note = 'SIMULATED TEST ANOMALY: Line overpressure excursion injected for validation.';
  }

  return insertSensorReading({
    timestamp: new Date().toISOString(),
    source: 'simulated',
    sensorId: 'SECTOR-A-ARRAY-01',
    gasH2sPpm: h2s,
    gasCh4Lel: ch4,
    gasVocPpm: voc,
    temperatureC: temp,
    humidityPct: hum,
    pressureBar: press,
    sensorStatus: 'ONLINE',
    alarmState: 'NORMAL',
    qualityNotes: note,
  });
}

export function ingestCsvTelemetry(csvText: string): {
  importedCount: number;
  latest: SensorReading | null;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one telemetry row.');
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = (name: string) => headers.indexOf(name);

  let importedCount = 0;
  let latest: SensorReading | null = null;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 5) continue;

    const num = (colName: string, fallback: number) => {
      const pos = idx(colName);
      if (pos === -1 || cols[pos] === undefined || cols[pos] === '') return fallback;
      const val = Number(cols[pos]);
      return Number.isFinite(val) ? val : fallback;
    };

    const tsRaw = idx('timestamp') !== -1 ? cols[idx('timestamp')] : '';
    const parsedTs =
      tsRaw && !Number.isNaN(Date.parse(tsRaw))
        ? new Date(tsRaw).toISOString()
        : new Date().toISOString();

    const sensorId =
      idx('sensor_id') !== -1 && cols[idx('sensor_id')]
        ? cols[idx('sensor_id')]
        : 'CSV-IMPORTED-NODE';

    latest = insertSensorReading({
      timestamp: parsedTs,
      source: 'csv',
      sensorId,
      gasH2sPpm: num('gas_h2s_ppm', 0),
      gasCh4Lel: num('gas_ch4_lel', 0),
      gasVocPpm: num('gas_voc_ppm', 0),
      temperatureC: num('temperature_c', 25),
      humidityPct: num('humidity_pct', 50),
      pressureBar: num('pressure_bar', 6.0),
      sensorStatus: 'ONLINE',
      alarmState: 'NORMAL',
      qualityNotes: 'Imported from operator CSV telemetry file.',
    });
    importedCount += 1;
  }

  if (importedCount === 0) {
    throw new Error('No valid telemetry rows found in CSV.');
  }

  const settings = getSettings();
  saveSettings({ ...settings, sensorSource: 'csv' });

  return { importedCount, latest };
}

export function connectMqttInterface(brokerUrl: string, topic: string): {
  connected: boolean;
  message: string;
} {
  if (activeMqttClient) {
    activeMqttClient.end(true);
    activeMqttClient = null;
  }
  mqttLastError = null;

  if (!brokerUrl.trim()) {
    const settings = getSettings();
    saveSettings({
      ...settings,
      mqttConfig: { ...settings.mqttConfig, brokerUrl: '', connected: false },
    });
    return { connected: false, message: 'MQTT client disconnected.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(brokerUrl);
  } catch {
    throw new Error('Invalid MQTT broker URL format.');
  }
  if (!['mqtt:', 'mqtts:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    throw new Error('MQTT broker URL must use mqtt://, mqtts://, ws://, or wss://');
  }

  const client = mqtt.connect(brokerUrl, {
    connectTimeout: 5000,
    reconnectPeriod: 0,
  });
  activeMqttClient = client;

  client.on('connect', () => {
    client.subscribe(topic || 'refinery/sector-a/telemetry');
    const settings = getSettings();
    saveSettings({
      ...settings,
      sensorSource: 'mqtt',
      mqttConfig: {
        brokerUrl,
        topic,
        connected: true,
        lastMessageAt: new Date().toISOString(),
      },
    });
  });

  client.on('message', (_t, payload) => {
    try {
      const data = JSON.parse(payload.toString()) as Record<string, unknown>;
      insertSensorReading({
        timestamp: new Date().toISOString(),
        source: 'mqtt',
        sensorId: String(data.sensorId || 'MQTT-FIELD-NODE'),
        gasH2sPpm: Number(data.gasH2sPpm ?? data.h2s ?? 0),
        gasCh4Lel: Number(data.gasCh4Lel ?? data.ch4 ?? 0),
        gasVocPpm: Number(data.gasVocPpm ?? data.voc ?? 0),
        temperatureC: Number(data.temperatureC ?? data.temperature ?? 25),
        humidityPct: Number(data.humidityPct ?? data.humidity ?? 50),
        pressureBar: Number(data.pressureBar ?? data.pressure ?? 6.0),
        sensorStatus: 'ONLINE',
        alarmState: 'NORMAL',
        qualityNotes: `Received over MQTT topic ${topic}`,
      });
    } catch {
      // Ignore malformed MQTT frame
    }
  });

  client.on('error', (err) => {
    mqttLastError = err.message;
    const settings = getSettings();
    saveSettings({
      ...settings,
      mqttConfig: { ...settings.mqttConfig, connected: false },
    });
  });

  return {
    connected: false,
    message: `MQTT connection initiated to ${parsed.hostname} on topic "${topic}".`,
  };
}

export function getMqttDiagnostics(): { lastError: string | null } {
  return { lastError: mqttLastError };
}

export function runSensorMonitoringAgent(params: {
  workflowRunId: string;
  settings: SystemSettings;
}): SensorAssessment {
  const startedAt = Date.now();
  const latestReading = getLatestSensorReading();
  const now = Date.now();

  if (!latestReading) {
    const log: AgentExecutionLog = {
      workflowRunId: params.workflowRunId,
      timestamp: new Date().toISOString(),
      agentName: 'Agent 6 · Sensor Monitoring',
      status: 'WARNING',
      durationMs: Date.now() - startedAt,
      inputSummary: `Source=${params.settings.sensorSource}`,
      outputSummary: 'No sensor readings present in database.',
      uncertaintyNotes:
        'Sensor telemetry missing; visual findings cannot be cross-checked against gas/thermal instruments.',
    };
    return {
      latestReading: null,
      violations: [],
      isStale: true,
      dataQualityIssues: ['No sensor readings available in database.'],
      log,
    };
  }

  const ageSeconds = Math.round(
    (now - Date.parse(latestReading.timestamp)) / 1000
  );
  const isStale = ageSeconds > params.settings.sensorThresholds.staleSeconds;
  const violations = evaluateThresholds(latestReading, params.settings);
  const dataQualityIssues: string[] = [];

  if (isStale) {
    dataQualityIssues.push(
      `Latest sensor snapshot is stale (${ageSeconds}s old > ${params.settings.sensorThresholds.staleSeconds}s threshold).`
    );
  }
  if (latestReading.source === 'simulated') {
    dataQualityIssues.push(
      'Telemetry source is SIMULATED (prototype demonstration stream, not a certified field SIS bus).'
    );
  }
  if (latestReading.sensorStatus !== 'ONLINE') {
    dataQualityIssues.push(`Sensor reports status: ${latestReading.sensorStatus}.`);
  }

  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 6 · Sensor Monitoring',
    status: violations.length > 0 || isStale ? 'WARNING' : 'SUCCESS',
    durationMs: Date.now() - startedAt,
    inputSummary: `Source=${latestReading.source.toUpperCase()} (${latestReading.sensorId})`,
    outputSummary:
      violations.length > 0
        ? `${violations.length} threshold violation(s): ${violations[0]}`
        : `H2S ${latestReading.gasH2sPpm} ppm · CH4 ${latestReading.gasCh4Lel}% LEL · Temp ${latestReading.temperatureC}°C · Press ${latestReading.pressureBar} bar`,
    uncertaintyNotes: dataQualityIssues.join(' ') || 'Telemetry within expected freshness window.',
  };

  return {
    latestReading,
    violations,
    isStale,
    dataQualityIssues,
    log,
  };
}
