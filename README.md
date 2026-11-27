# PetroGuard AI — Smart Petroleum Safety Monitoring & Hazard Intelligence System

A research and demonstration prototype implementing a 12-agent safety monitoring, multi-modal verification, SQLite incident memory, and human-in-the-loop review system for petroleum facilities (refineries, pipeline manifold stations, tank farms, and pump houses).

> **Safety Notice:** This prototype is strictly for research, demonstration, and advisory screening. It **must not** be used to independently control industrial equipment, bypass safety interlocks, or replace certified Safety Instrumented Systems (SIS) or Emergency Shutdown (ESD) controllers.

---

## 1. Multi-Agent Architecture

All 12 agents are implemented as modular TypeScript services under `server/agents/` and coordinated through a deterministic structured-state workflow (`server/orchestration/workflow.ts`):

1. **Agent 1 — Camera Monitoring Agent (`server/agents/cameraAgent.ts`)**: Connects to facility CCTV reference feeds, browser webcams, or uploaded image/video frames; evaluates pixel-level brightness, contrast, and edge sharpness (`src/utils/imageQuality.ts`); tracks camera online/degraded status.
2. **Agent 2 — PPE Detection Agent (`server/agents/visionAgents.ts`)**: Screens visible PPE items (hardhats, safety vests, goggles, gloves) and missing-PPE concerns with normalized bounding boxes and confidence scores. Explicitly reports that single-frame visual detection cannot certify full PPE compliance.
3. **Agent 3 — Fire & Smoke Detection Agent (`server/agents/visionAgents.ts`)**: Identifies visual flame, smoke plumes, vapor releases, or abnormal glare indicators; logs uncertainty (e.g., steam vs. hydrocarbon smoke) and flags for human review rather than claiming a confirmed fire incident.
4. **Agent 4 — Restricted Zone Monitoring Agent (`server/agents/visionAgents.ts`)**: Performs geometric point-in-polygon checks on anonymous `person` bounding boxes against configured facility zone polygons. Enforces zero facial/identity recognition.
5. **Agent 5 — Housekeeping & Visual Hazard Agent (`server/agents/visionAgents.ts`)**: Screens for visible oil/liquid spills, walkway obstructions, clutter, and visible pipe/equipment damage.
6. **Agent 6 — Sensor Monitoring Agent (`server/agents/sensorAgent.ts`)**: Monitors H2S (ppm), CH4 (%LEL), VOC (ppm), Temperature (°C), Humidity (%RH), and Line Pressure (bar). Supports clearly labeled **Simulated Telemetry**, **CSV Import**, and an **MQTT Broker Interface** (`mqtt` client). Detects threshold excursions and stale readings.
7. **Agent 7 — Verification Agent (`server/agents/verificationRiskAlertAgents.ts`)**: Cross-checks visual detections against sensor snapshots and data quality; explicitly identifies cross-modal conflicts without assuming absence of one modality disproves a hazard.
8. **Agent 8 — Risk Prioritization Agent (`server/agents/verificationRiskAlertAgents.ts`)**: Assigns `Urgent`, `High`, `Medium`, or `Low` review priorities using only facility-configured policy criteria in SQLite `system_settings`. Never invents safety standards or declares a condition "safe."
9. **Agent 9 — Alert Management Agent (`server/agents/verificationRiskAlertAgents.ts`)**: Dispatches deduplicated dashboard/local-log notifications (and optional SSRF-validated HTTPS webhooks) within configurable cooldown windows. Never triggers plant shutdowns.
10. **Agent 10 — Memory & Incident History Agent (`server/agents/memoryReportingAssistantAgents.ts`)**: Persists events, evidence frames, sensor snapshots, agent logs, and human review audit trails in SQLite (`data/petroleum_safety.db`).
11. **Agent 11 — Reporting Agent (`server/agents/memoryReportingAssistantAgents.ts` + `src/utils/pdfExport.ts`)**: Compiles daily summaries, event reports, and review status reports with CSV and PDF export (including embedded evidence images), separating AI screening predictions from human-verified records.
12. **Agent 12 — Safety Assistant Agent (`server/agents/memoryReportingAssistantAgents.ts`)**: Conversational AI assistant (`gemini-4-hydrogen`) grounded strictly in live SQLite queries.

---

## 2. Project Structure

```
.
├── server.ts                                      # Express + Vite middleware API server (port 3000)
├── server/
│   ├── gemini.ts                                  # Server-side @google/genai client
│   ├── database/db.ts                             # SQLite schema, parameterized queries, settings store
│   ├── orchestration/workflow.ts                  # Structured multi-agent pipeline orchestrator
│   └── agents/
│       ├── cameraAgent.ts                         # Agent 1
│       ├── visionAgents.ts                        # Agents 2, 3, 4, 5
│       ├── sensorAgent.ts                         # Agent 6 (Simulated, CSV, MQTT)
│       ├── verificationRiskAlertAgents.ts         # Agents 7, 8, 9
│       └── memoryReportingAssistantAgents.ts      # Agents 10, 11, 12
├── src/
│   ├── App.tsx                                    # 7-page dashboard shell
│   ├── types/safety.ts                            # Shared TypeScript interfaces
│   ├── utils/imageQuality.ts                      # Canvas brightness/contrast/sharpness analyzer
│   ├── utils/pdfExport.ts                         # jsPDF report generator
│   └── components/
│       ├── DetectionOverlayCanvas.tsx             # Bounding box & zone polygon renderer
│       ├── OverviewPage.tsx                       # Page 1
│       ├── LiveMonitoringPage.tsx                 # Page 2
│       ├── SensorMonitoringPage.tsx               # Page 3
│       ├── EventManagementPage.tsx                # Page 4
│       ├── AiAssistantPage.tsx                    # Page 5
│       ├── ReportsPage.tsx                        # Page 6
│       └── SettingsPage.tsx                       # Page 7
└── data/petroleum_safety.db                       # Local SQLite database (auto-created)
```

---

## 3. Installation & Running Locally

```bash
npm install
# Configure GEMINI_API_KEY in environment / AI Studio Secrets panel
npm run dev
```

Open `http://localhost:3000`.

Production build & start:

```bash
npm run build
npm start
```

---

## 4. Custom YOLO Dataset Preparation & Training Guide

In this browser/Node runtime, vision inference uses Gemini Vision (`gemini-4-hydrogen`) with structured JSON bounding-box schemas so the prototype runs immediately without GPU drivers or local PyTorch weights. For edge/on-premise deployment with custom YOLO models (e.g., Ultralytics YOLOv8/YOLO11):

1. **Dataset Classes**: Organize labeled frames into YOLO format (`images/train`, `images/val`, `labels/train`, `labels/val`) with `data.yaml` classes such as `hardhat`, `no_hardhat`, `safety_vest`, `safety_goggles`, `fire`, `smoke`, `oil_spill`, `blocked_walkway`, `person`.
2. **Annotation Rules**: Label `person` anonymously without facial attributes; distinguish steam plumes from hydrocarbon smoke using multi-angle thermal verification where possible.
3. **Training Example (Edge Python Environment)**:
   ```bash
   pip install ultralytics
   yolo detect train data=petroleum_safety.yaml model=yolo11s.pt imgsz=640 epochs=100
   ```
4. **Integration Interface**: Any external YOLO microservice returning `{ agentGroup, category, label, confidence, ymin, xmin, ymax, xmax, severityHint, notes }` normalized to `0..1000` can drop directly into `server/agents/visionAgents.ts`.

---

## 5. Limitations & Future Improvements

- **Simulated Telemetry Default**: Without an external MQTT broker or CSV upload, Agent 6 uses clearly labeled simulated sensor data for testing multi-modal verification.
- **Single-Frame Visual Uncertainty**: Optical RGB cameras cannot reliably confirm PPE fabric FR-rating, measure gas concentration, or distinguish steam from light smoke without thermal IR and calibrated gas detectors.
- **No Edge Hardware / SIS Integration**: This prototype never writes to PLC, SCADA, or certified safety interlocks.
