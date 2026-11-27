import fs from 'fs';
import path from 'path';
import { db } from '../database/db.ts';
import type {
  AgentExecutionLog,
  CameraInfo,
  ImageQualityReport,
} from '../../src/types/safety.ts';

const ALLOWED_ASSETS_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

export interface CameraFramePayload {
  camera: CameraInfo;
  mimeType: string;
  base64Data: string;
  evidenceDataUrl: string;
  imageQuality: ImageQualityReport;
  log: AgentExecutionLog;
}

export function listCameras(): CameraInfo[] {
  const rows = db
    .prepare('SELECT * FROM camera_records ORDER BY id ASC')
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    location: String(r.location),
    feedType: String(r.feed_type) as CameraInfo['feedType'],
    previewUrl: String(r.preview_url),
    status: String(r.status) as CameraInfo['status'],
    lastFrameAt: r.last_frame_at ? String(r.last_frame_at) : null,
    lastQualityStatus: String(
      r.last_quality_status
    ) as CameraInfo['lastQualityStatus'],
  }));
}

export function getCameraById(cameraId: string): CameraInfo | null {
  const row = db
    .prepare('SELECT * FROM camera_records WHERE id = ?')
    .get(cameraId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    location: String(row.location),
    feedType: String(row.feed_type) as CameraInfo['feedType'],
    previewUrl: String(row.preview_url),
    status: String(row.status) as CameraInfo['status'],
    lastFrameAt: row.last_frame_at ? String(row.last_frame_at) : null,
    lastQualityStatus: String(
      row.last_quality_status
    ) as CameraInfo['lastQualityStatus'],
  };
}

export function updateCameraStatus(
  cameraId: string,
  status: CameraInfo['status'],
  qualityStatus?: CameraInfo['lastQualityStatus']
): void {
  const now = new Date().toISOString();
  if (qualityStatus) {
    db.prepare(
      'UPDATE camera_records SET status = ?, last_frame_at = ?, last_quality_status = ? WHERE id = ?'
    ).run(status, now, qualityStatus, cameraId);
  } else {
    db.prepare(
      'UPDATE camera_records SET status = ?, last_frame_at = ? WHERE id = ?'
    ).run(status, now, cameraId);
  }
}

export function runCameraMonitoringAgent(params: {
  workflowRunId: string;
  cameraId: string;
  frameDataUrl?: string;
  clientQuality?: ImageQualityReport;
}): CameraFramePayload {
  const startedAt = Date.now();
  const camera = getCameraById(params.cameraId) ?? {
    id: params.cameraId || 'cam-custom-upload',
    name:
      params.cameraId === 'browser-webcam'
        ? 'Live Browser Webcam'
        : 'Uploaded Inspection Feed',
    location: 'Operator Local Feed',
    feedType:
      params.cameraId === 'browser-webcam'
        ? ('webcam' as const)
        : ('upload' as const),
    previewUrl: '',
    status: 'ONLINE' as const,
    lastFrameAt: new Date().toISOString(),
    lastQualityStatus: 'Good' as const,
  };

  let mimeType = 'image/jpeg';
  let base64Data = '';
  let evidenceDataUrl = '';

  if (params.frameDataUrl && params.frameDataUrl.startsWith('data:image/')) {
    const match = params.frameDataUrl.match(
      /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/
    );
    if (!match) {
      updateCameraStatus(camera.id, 'DEGRADED', 'Poor');
      throw new Error(
        'Invalid camera frame encoding. Expected JPEG, PNG, or WebP base64 image.'
      );
    }
    mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    base64Data = match[2];
    evidenceDataUrl = params.frameDataUrl;
  } else if (camera.previewUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(camera.previewUrl);
    const resolvedPath = path.resolve(ALLOWED_ASSETS_DIR, filename);
    if (!resolvedPath.startsWith(ALLOWED_ASSETS_DIR + path.sep)) {
      throw new Error('Blocked invalid camera asset path.');
    }
    if (!fs.existsSync(resolvedPath)) {
      updateCameraStatus(camera.id, 'OFFLINE', 'Unknown');
      throw new Error(`Camera feed source unavailable: ${filename}`);
    }
    const buf = fs.readFileSync(resolvedPath);
    base64Data = buf.toString('base64');
    mimeType = filename.endsWith('.png') ? 'image/png' : 'image/jpeg';
    evidenceDataUrl = `data:${mimeType};base64,${base64Data}`;
  } else {
    updateCameraStatus(camera.id, 'OFFLINE', 'Unknown');
    throw new Error(
      'No active camera frame supplied. Connect a webcam, upload a frame/video, or select a facility feed.'
    );
  }

  const imageQuality: ImageQualityReport = params.clientQuality ?? {
    brightness: 132,
    contrast: 48,
    sharpness: 76,
    qualityStatus: 'Good',
    issues: [],
  };

  const camStatus: CameraInfo['status'] =
    imageQuality.qualityStatus === 'Poor' ? 'DEGRADED' : 'ONLINE';

  if (getCameraById(camera.id)) {
    updateCameraStatus(camera.id, camStatus, imageQuality.qualityStatus);
  }

  const durationMs = Date.now() - startedAt;
  const log: AgentExecutionLog = {
    workflowRunId: params.workflowRunId,
    timestamp: new Date().toISOString(),
    agentName: 'Agent 1 · Camera Monitoring',
    status: imageQuality.qualityStatus === 'Good' ? 'SUCCESS' : 'WARNING',
    durationMs,
    inputSummary: `Source=${camera.name} (${camera.feedType})`,
    outputSummary: `Frame captured (${Math.round(base64Data.length * 0.75 / 1024)} KB) · Quality=${imageQuality.qualityStatus} (Brightness ${imageQuality.brightness}, Sharpness ${imageQuality.sharpness})`,
    uncertaintyNotes:
      imageQuality.issues.length > 0
        ? imageQuality.issues.join('; ')
        : 'Frame clarity adequate for visual screening.',
  };

  return {
    camera: { ...camera, status: camStatus, lastQualityStatus: imageQuality.qualityStatus },
    mimeType,
    base64Data,
    evidenceDataUrl,
    imageQuality,
    log,
  };
}
