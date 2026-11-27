import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { dump as dumpYaml } from 'js-yaml';
import { createServer as createViteServer } from 'vite';
import {
  db,
  getSettings,
  initDatabase,
  saveSettings,
} from './server/database/db.ts';
import { listCameras } from './server/agents/cameraAgent.ts';
import {
  connectMqttInterface,
  generateSimulatedTick,
  getLatestSensorReading,
  getMqttDiagnostics,
  getRecentSensorReadings,
  ingestCsvTelemetry,
} from './server/agents/sensorAgent.ts';
import {
  exportEventsCsv,
  generateSafetyReport,
  getEventById,
  getRecentAgentLogs,
  getRecentNotifications,
  queryEvents,
  updateEventReview,
} from './server/agents/memoryReportingAssistantAgents.ts';
import { runAgenticSafetyAssistant } from './server/agents/assistantAgent.ts';
import { runAutonomousWatchdogCycle } from './server/agents/reflectionAndWatchdog.ts';
import { runSafetyOrchestrationWorkflow } from './server/orchestration/workflow.ts';
import type {
  OverviewPayload,
  ReviewStatus,
  SystemSettings,
} from './src/types/safety.ts';

initDatabase();

const app = express();
app.use(express.json({ limit: '15mb' }));

// Overview summary
app.get('/api/overview', (_req, res) => {
  try {
    const cameras = listCameras();
    const latestSensor = getLatestSensorReading();
    const allEvents = queryEvents({ limit: 200 });
    const recentLogs = getRecentAgentLogs(24);
    const recentNotifications = getRecentNotifications(10);

    const payload: OverviewPayload = {
      systemStatus: 'Monitoring Active (Research Prototype)',
      totalEvents: allEvents.length,
      pendingReviews: allEvents.filter(
        (e) => e.reviewStatus === 'Pending review'
      ).length,
      urgentCount: allEvents.filter((e) => e.priority === 'Urgent').length,
      highCount: allEvents.filter((e) => e.priority === 'High').length,
      mediumCount: allEvents.filter((e) => e.priority === 'Medium').length,
      lowCount: allEvents.filter((e) => e.priority === 'Low').length,
      cameras,
      latestSensor,
      recentEvents: allEvents.slice(0, 8),
      recentLogs,
      recentNotifications,
    };

    res.json(payload);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load overview.',
    });
  }
});

// Cameras
app.get('/api/cameras', (_req, res) => {
  try {
    res.json({ cameras: listCameras() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to list cameras.',
    });
  }
});

// Run full multi-agent inspection workflow on a camera frame
app.post('/api/workflow/inspect', async (req, res) => {
  try {
    const { cameraId, frameDataUrl, clientQuality } = req.body ?? {};
    if (typeof cameraId !== 'string' || !cameraId.trim()) {
      res.status(400).json({ error: 'cameraId is required.' });
      return;
    }

    const result = await runSafetyOrchestrationWorkflow({
      cameraId: cameraId.trim(),
      frameDataUrl: typeof frameDataUrl === 'string' ? frameDataUrl : undefined,
      clientQuality:
        clientQuality && typeof clientQuality === 'object'
          ? clientQuality
          : undefined,
    });

    res.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Inspection workflow failed.';
    res.status(500).json({ error: message });
  }
});

// Sensors
app.get('/api/sensors', (req, res) => {
  try {
    const limit = Number(req.query.limit) || 40;
    const readings = getRecentSensorReadings(Math.min(200, Math.max(1, limit)));
    const settings = getSettings();
    const mqttDiag = getMqttDiagnostics();
    res.json({
      readings,
      latest: readings[readings.length - 1] ?? null,
      source: settings.sensorSource,
      thresholds: settings.sensorThresholds,
      mqtt: { ...settings.mqttConfig, lastError: mqttDiag.lastError },
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch sensor data.',
    });
  }
});

app.post('/api/sensors/tick', (_req, res) => {
  try {
    const reading = generateSimulatedTick();
    res.json({ reading });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to simulate tick.',
    });
  }
});

app.post('/api/sensors/anomaly', (req, res) => {
  try {
    const { type } = req.body ?? {};
    if (!['gas', 'thermal', 'pressure'].includes(type)) {
      res.status(400).json({ error: 'Invalid anomaly type.' });
      return;
    }
    const reading = generateSimulatedTick(type);
    res.json({ reading });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to inject anomaly.',
    });
  }
});

app.post('/api/sensors/csv', (req, res) => {
  try {
    const { csvText } = req.body ?? {};
    if (typeof csvText !== 'string' || !csvText.trim()) {
      res.status(400).json({ error: 'csvText is required.' });
      return;
    }
    const result = ingestCsvTelemetry(csvText);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to parse CSV data.',
    });
  }
});

app.post('/api/sensors/mqtt', (req, res) => {
  try {
    const { brokerUrl, topic } = req.body ?? {};
    const result = connectMqttInterface(
      typeof brokerUrl === 'string' ? brokerUrl : '',
      typeof topic === 'string' ? topic : 'refinery/sector-a/telemetry'
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'MQTT connection failed.',
    });
  }
});

// Events & Human Review
app.get('/api/events', (req, res) => {
  try {
    const events = queryEvents({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      category:
        typeof req.query.category === 'string' ? req.query.category : undefined,
      priority:
        typeof req.query.priority === 'string' ? req.query.priority : undefined,
      reviewStatus:
        typeof req.query.reviewStatus === 'string'
          ? req.query.reviewStatus
          : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 100,
    });
    res.json({ events });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to query events.',
    });
  }
});

app.get('/api/events/:id', (req, res) => {
  try {
    const result = getEventById(req.params.id);
    if (!result.event) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch event.',
    });
  }
});

app.patch('/api/events/:id/review', (req, res) => {
  try {
    const { newStatus, reviewer, operatorFeedback } = req.body ?? {};
    const validStatuses: ReviewStatus[] = [
      'Pending review',
      'Confirmed',
      'Rejected',
      'Escalated',
      'Resolved',
    ];
    if (!validStatuses.includes(newStatus)) {
      res.status(400).json({ error: 'Invalid review status.' });
      return;
    }
    const result = updateEventReview({
      eventId: req.params.id,
      newStatus,
      reviewer: typeof reviewer === 'string' ? reviewer : 'HSE Shift Operator',
      operatorFeedback:
        typeof operatorFeedback === 'string' ? operatorFeedback : '',
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to update review.',
    });
  }
});

// Notifications & Agent Logs
app.get('/api/notifications', (_req, res) => {
  try {
    res.json({ notifications: getRecentNotifications(40) });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Failed to load notifications.',
    });
  }
});

app.get('/api/agent-logs', (_req, res) => {
  try {
    res.json({ logs: getRecentAgentLogs(60) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load agent logs.',
    });
  }
});

// Reports
app.get('/api/reports/summary', (req, res) => {
  try {
    const typeRaw = String(req.query.type || 'daily');
    const reportType =
      typeRaw === 'events' || typeRaw === 'review_status' ? typeRaw : 'daily';
    res.json(generateSafetyReport(reportType));
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Failed to generate summary.',
    });
  }
});

app.get('/api/reports/export.csv', (req, res) => {
  try {
    const typeRaw = String(req.query.type || 'daily');
    const reportType =
      typeRaw === 'events' || typeRaw === 'review_status' ? typeRaw : 'daily';
    const csv = exportEventsCsv(reportType);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="petroguard_${reportType}_report_${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`
    );
    res.send(csv);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to export CSV.',
    });
  }
});

// Autonomous Watchdog Supervisor Cycle
app.post('/api/workflow/autonomous-cycle', async (_req, res) => {
  try {
    const cycle = await runAutonomousWatchdogCycle();
    res.json(cycle);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Autonomous watchdog cycle failed.',
    });
  }
});

// Safety Assistant Agent (Agent 12 — Multi-Step Function Calling)
app.post('/api/assistant/chat', async (req, res) => {
  try {
    const { question, history } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'question is required.' });
      return;
    }
    const result = await runAgenticSafetyAssistant({
      question: question.trim(),
      history: Array.isArray(history) ? history : [],
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Safety assistant request failed.',
    });
  }
});

// Settings
app.get('/api/settings', (_req, res) => {
  try {
    res.json({ settings: getSettings() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load settings.',
    });
  }
});

app.put('/api/settings', (req, res) => {
  try {
    const incoming = req.body?.settings as SystemSettings | undefined;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'settings payload is required.' });
      return;
    }
    const saved = saveSettings(incoming);
    res.json({ settings: saved });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to save settings.',
    });
  }
});

app.get('/api/settings/export.yaml', (_req, res) => {
  try {
    const settings = getSettings();
    const yamlStr = dumpYaml(settings, { indent: 2 });
    res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="petroguard_config.yaml"'
    );
    res.send(yamlStr);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to export YAML.',
    });
  }
});

// Reset / clear events if operator wants a clean slate
app.delete('/api/events', (_req, res) => {
  try {
    db.prepare('DELETE FROM notifications').run();
    db.prepare('DELETE FROM review_history').run();
    db.prepare('DELETE FROM safety_events').run();
    db.prepare('DELETE FROM agent_logs').run();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to clear records.',
    });
  }
});

async function startServer() {
  const PORT = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PetroGuard AI Safety Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
