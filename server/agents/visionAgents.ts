import { Type } from '@google/genai';
import { getGeminiClient, GEMINI_VISION_MODEL } from '../gemini.ts';
import type {
  AgentExecutionLog,
  RestrictedZoneConfig,
  SystemSettings,
  VisionDetection,
  ZonePoint,
} from '../../src/types/safety.ts';

export interface VisionSuiteOutput {
  detections: VisionDetection[];
  ppeFindings: VisionDetection[];
  fireSmokeFindings: VisionDetection[];
  restrictedZoneFindings: VisionDetection[];
  housekeepingFindings: VisionDetection[];
  zoneOccupancyCount: number;
  sceneSummary: string;
  logs: AgentExecutionLog[];
}

interface RawGeminiDetection {
  agentGroup: 'ppe' | 'fire_smoke' | 'person' | 'housekeeping';
  category: string;
  label: string;
  confidence: number;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  severityHint: 'concern' | 'indicator' | 'nominal';
  notes: string;
}

function pointInPolygon(point: ZonePoint, polygon: ZonePoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export async function runVisionAgentsSuite(params: {
  workflowRunId: string;
  cameraId: string;
  mimeType: string;
  base64Data: string;
  settings: SystemSettings;
}): Promise<VisionSuiteOutput> {
  const startedAt = Date.now();
  const ai = getGeminiClient();

  const prompt = [
    'You are a multi-agent petroleum facility safety computer vision analyzer.',
    'Inspect ONLY what is directly visible in this camera image. Do NOT fabricate hazards if the scene is clean.',
    'Do NOT perform any facial recognition or identity inference.',
    'Detect and localize visible objects using normalized bounding boxes [ymin, xmin, ymax, xmax] on a 0 to 1000 scale:',
    '1. agentGroup="ppe": Visible PPE items (Hardhat, Safety Vest, Safety Goggles, Gloves) with severityHint="nominal", AND visible workers missing a Hardhat or Safety Vest with category="Missing PPE Concern" and severityHint="concern". Never claim PPE compliance is 100% certified.',
    '2. agentGroup="fire_smoke": Visible flame, fire, smoke plume, steam/vapor release, or abnormal flare glare with severityHint="indicator". Note uncertainty (e.g., whether vapor could be steam vs hydrocarbon smoke).',
    '3. agentGroup="person": Every visible human worker/person as category="Person" (anonymous localization only, no identity) so the Restricted Zone agent can check polygon boundaries.',
    '4. agentGroup="housekeeping": Visible liquid/oil spills, blocked walkways, clutter, debris, or visible pipe/equipment damage with severityHint="concern" or "indicator".',
    'Provide a concise, factual 1-2 sentence sceneSummary.',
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
          sceneSummary: {
            type: Type.STRING,
            description: 'Factual 1-2 sentence visual summary of the scene.',
          },
          detections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                agentGroup: {
                  type: Type.STRING,
                  description: 'One of: ppe, fire_smoke, person, housekeeping',
                },
                category: { type: Type.STRING },
                label: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                ymin: { type: Type.NUMBER },
                xmin: { type: Type.NUMBER },
                ymax: { type: Type.NUMBER },
                xmax: { type: Type.NUMBER },
                severityHint: {
                  type: Type.STRING,
                  description: 'One of: concern, indicator, nominal',
                },
                notes: { type: Type.STRING },
              },
              required: [
                'agentGroup',
                'category',
                'label',
                'confidence',
                'ymin',
                'xmin',
                'ymax',
                'xmax',
                'severityHint',
                'notes',
              ],
            },
          },
        },
        required: ['sceneSummary', 'detections'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  const parsed = JSON.parse(rawText) as {
    sceneSummary?: string;
    detections?: RawGeminiDetection[];
  };
  const rawDetections = Array.isArray(parsed.detections) ? parsed.detections : [];
  const sceneSummary =
    parsed.sceneSummary || 'Visual inspection completed on supplied frame.';

  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
  const nowIso = new Date().toISOString();
  const totalVisionDuration = Date.now() - startedAt;

  // Agent 2: PPE Detection Agent
  const ppeFindings: VisionDetection[] = rawDetections
    .filter(
      (d) =>
        d.agentGroup === 'ppe' && d.confidence >= params.settings.thresholds.ppe
    )
    .map((d, idx) => ({
      id: `ppe-${idx + 1}`,
      agent: 'ppe',
      category: d.category,
      label: d.label,
      confidence: Number(d.confidence.toFixed(2)),
      bbox: {
        ymin: clamp(d.ymin),
        xmin: clamp(d.xmin),
        ymax: clamp(d.ymax),
        xmax: clamp(d.xmax),
      },
      severityHint: d.severityHint,
      notes: `${d.notes} (Visual screening only; full PPE compliance cannot be certified from image alone.)`,
    }));

  // Agent 3: Fire and Smoke Detection Agent
  const fireSmokeFindings: VisionDetection[] = rawDetections
    .filter(
      (d) =>
        d.agentGroup === 'fire_smoke' &&
        d.confidence >= params.settings.thresholds.fireSmoke
    )
    .map((d, idx) => ({
      id: `fs-${idx + 1}`,
      agent: 'fire_smoke',
      category: d.category,
      label: d.label,
      confidence: Number(d.confidence.toFixed(2)),
      bbox: {
        ymin: clamp(d.ymin),
        xmin: clamp(d.xmin),
        ymax: clamp(d.ymax),
        xmax: clamp(d.xmax),
      },
      severityHint: 'indicator',
      notes: `${d.notes} (Visual indicator only — requires human & sensor verification; not a confirmed fire incident.)`,
    }));

  // Agent 4: Restricted Zone Monitoring Agent (anonymous person boxes vs configured polygon ROIs)
  const activeZones: RestrictedZoneConfig[] = params.settings.zones.filter(
    (z) => z.enabled && z.cameraId === params.cameraId
  );
  const personDetections = rawDetections.filter(
    (d) =>
      d.agentGroup === 'person' &&
      d.confidence >= params.settings.thresholds.restrictedZone
  );

  const restrictedZoneFindings: VisionDetection[] = [];
  let zoneOccupancyCount = 0;

  personDetections.forEach((p, idx) => {
    const ymin = clamp(p.ymin);
    const xmin = clamp(p.xmin);
    const ymax = clamp(p.ymax);
    const xmax = clamp(p.xmax);
    // Foot-level anchor (bottom center) + torso center for accurate ground-plane zone checks
    const footPoint: ZonePoint = { x: (xmin + xmax) / 2, y: ymax };
    const centerPoint: ZonePoint = { x: (xmin + xmax) / 2, y: (ymin + ymax) / 2 };

    const matchedZones = activeZones.filter(
      (z) =>
        pointInPolygon(footPoint, z.polygon) ||
        pointInPolygon(centerPoint, z.polygon)
    );

    if (matchedZones.length > 0) {
      zoneOccupancyCount += 1;
      const zoneNames = matchedZones.map((z) => z.name).join(', ');
      const exceedsPolicy = matchedZones.some(
        (z) => zoneOccupancyCount > z.maxOccupancy
      );
      restrictedZoneFindings.push({
        id: `rz-${idx + 1}`,
        agent: 'restricted_zone',
        category: exceedsPolicy
          ? 'Restricted Zone Occupancy'
          : 'Zone Presence Logged',
        label: `Anonymous Person in ${zoneNames}`,
        confidence: Number(p.confidence.toFixed(2)),
        bbox: { ymin, xmin, ymax, xmax },
        severityHint: exceedsPolicy ? 'concern' : 'nominal',
        notes: `Privacy-preserving localization (no facial recognition). Active zone policy: ${matchedZones[0].policy}`,
      });
    }
  });

  // Agent 5: Housekeeping & Visual Hazard Agent
  const housekeepingFindings: VisionDetection[] = rawDetections
    .filter(
      (d) =>
        d.agentGroup === 'housekeeping' &&
        d.confidence >= params.settings.thresholds.housekeeping
    )
    .map((d, idx) => ({
      id: `hk-${idx + 1}`,
      agent: 'housekeeping',
      category: d.category,
      label: d.label,
      confidence: Number(d.confidence.toFixed(2)),
      bbox: {
        ymin: clamp(d.ymin),
        xmin: clamp(d.xmin),
        ymax: clamp(d.ymax),
        xmax: clamp(d.xmax),
      },
      severityHint: d.severityHint === 'nominal' ? 'indicator' : d.severityHint,
      notes: d.notes,
    }));

  const detections = [
    ...ppeFindings,
    ...fireSmokeFindings,
    ...restrictedZoneFindings,
    ...housekeepingFindings,
  ];

  const ppeConcerns = ppeFindings.filter((f) => f.severityHint === 'concern');
  const logs: AgentExecutionLog[] = [
    {
      workflowRunId: params.workflowRunId,
      timestamp: nowIso,
      agentName: 'Agent 2 · PPE Detection',
      status: ppeConcerns.length > 0 ? 'WARNING' : 'SUCCESS',
      durationMs: Math.round(totalVisionDuration * 0.3),
      inputSummary: `Threshold=${params.settings.thresholds.ppe}`,
      outputSummary: `${ppeFindings.length} PPE detections (${ppeConcerns.length} missing/concern flags)`,
      uncertaintyNotes:
        'Single-frame visual detection cannot certify full PPE compliance (e.g. flame-resistant rating or hidden gear).',
    },
    {
      workflowRunId: params.workflowRunId,
      timestamp: nowIso,
      agentName: 'Agent 3 · Fire & Smoke Detection',
      status: fireSmokeFindings.length > 0 ? 'WARNING' : 'SUCCESS',
      durationMs: Math.round(totalVisionDuration * 0.3),
      inputSummary: `Threshold=${params.settings.thresholds.fireSmoke}`,
      outputSummary:
        fireSmokeFindings.length > 0
          ? `${fireSmokeFindings.length} visual fire/smoke/vapor indicator(s) flagged for review`
          : 'No visible fire or smoke plumes detected',
      uncertaintyNotes:
        fireSmokeFindings.length > 0
          ? 'Visual plume may represent steam, venting, or dust; requires thermal/gas confirmation.'
          : 'Camera field of view excludes occluded manifolds.',
    },
    {
      workflowRunId: params.workflowRunId,
      timestamp: nowIso,
      agentName: 'Agent 4 · Restricted Zone Monitoring',
      status:
        restrictedZoneFindings.some((f) => f.severityHint === 'concern')
          ? 'WARNING'
          : 'SUCCESS',
      durationMs: Math.round(totalVisionDuration * 0.2),
      inputSummary: `${activeZones.length} active zone(s) on ${params.cameraId} · ${personDetections.length} person(s) localized`,
      outputSummary: `${zoneOccupancyCount} person(s) inside restricted zone polygon(s)`,
      uncertaintyNotes:
        'Privacy mode enforced: anonymous bounding boxes only; zero identity or facial recognition performed.',
    },
    {
      workflowRunId: params.workflowRunId,
      timestamp: nowIso,
      agentName: 'Agent 5 · Housekeeping & Visual Hazard',
      status: housekeepingFindings.length > 0 ? 'WARNING' : 'SUCCESS',
      durationMs: Math.round(totalVisionDuration * 0.2),
      inputSummary: `Threshold=${params.settings.thresholds.housekeeping}`,
      outputSummary:
        housekeepingFindings.length > 0
          ? `${housekeepingFindings.length} visual hazard/housekeeping item(s) detected`
          : 'Walkways and visible surfaces appear clear',
      uncertaintyNotes:
        'Surface sheen vs water/oil spill cannot always be distinguished by RGB intensity alone.',
    },
  ];

  return {
    detections,
    ppeFindings,
    fireSmokeFindings,
    restrictedZoneFindings,
    housekeepingFindings,
    zoneOccupancyCount,
    sceneSummary,
    logs,
  };
}
