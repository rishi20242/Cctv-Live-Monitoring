import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Play,
  Upload,
  Video,
  VideoOff,
  Eye,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import { DetectionOverlayCanvas } from './DetectionOverlayCanvas';
import {
  analyzeCanvasImageQuality,
  imageUrlToFrameData,
} from '../utils/imageQuality';
import type {
  CameraInfo,
  ImageQualityReport,
  SystemSettings,
  WorkflowInspectionResult,
} from '../types/safety';

interface LiveMonitoringPageProps {
  cameras: CameraInfo[];
  settings: SystemSettings | null;
  onInspectionComplete: (result: WorkflowInspectionResult) => void;
}

export function LiveMonitoringPage({
  cameras,
  settings,
  onInspectionComplete,
}: LiveMonitoringPageProps) {
  const [sourceMode, setSourceMode] = useState<'facility' | 'webcam' | 'upload'>('facility');
  const [selectedCameraId, setSelectedCameraId] = useState<string>(
    cameras[0]?.id || 'cam-walkway-01'
  );
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string>('');
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string>('');
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [showZones, setShowZones] = useState(true);
  const [showDetections, setShowDetections] = useState(true);
  const [inspecting, setInspecting] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveQuality, setLiveQuality] = useState<ImageQualityReport | null>(null);
  const [lastResult, setLastResult] = useState<WorkflowInspectionResult | null>(null);
  const [capturedSnapshot, setCapturedSnapshot] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedCamera =
    cameras.find((c) => c.id === selectedCameraId) ?? cameras[0];

  // Clean up webcam stream on unmount or mode change
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setWebcamActive(false);
  };

  const startWebcam = async () => {
    setWebcamError(null);
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setWebcamActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setWebcamError(
        err instanceof Error
          ? `Camera access unavailable: ${err.message}`
          : 'Unable to access browser webcam.'
      );
      setWebcamActive(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setLastResult(null);

    if (file.type.startsWith('video/')) {
      const url = URL.createObjectURL(file);
      setUploadedVideoUrl(url);
      setUploadedPreviewUrl('');
    } else if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setUploadedPreviewUrl(reader.result);
          setUploadedVideoUrl('');
        }
      };
      reader.readAsDataURL(file);
    } else {
      setErrorMsg('Please upload a supported image (JPG/PNG/WebP) or video (MP4/WebM) file.');
    }
  };

  const captureVideoElementFrame = (
    videoEl: HTMLVideoElement
  ): { dataUrl: string; quality: ImageQualityReport } => {
    const w = videoEl.videoWidth || 960;
    const h = videoEl.videoHeight || 540;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1024, w);
    canvas.height = Math.round((canvas.width / w) * h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const quality = analyzeCanvasImageQuality(canvas);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { dataUrl, quality };
  };

  const runInspection = async () => {
    setInspecting(true);
    setErrorMsg(null);

    try {
      let frameDataUrl: string | undefined;
      let clientQuality: ImageQualityReport | undefined;
      let cameraIdToSend = selectedCameraId;

      if (sourceMode === 'webcam') {
        if (!webcamActive || !videoRef.current) {
          throw new Error('Start the webcam before running an inspection.');
        }
        const captured = captureVideoElementFrame(videoRef.current);
        frameDataUrl = captured.dataUrl;
        clientQuality = captured.quality;
        cameraIdToSend = 'browser-webcam';
        setCapturedSnapshot(captured.dataUrl);
      } else if (sourceMode === 'upload') {
        cameraIdToSend = 'uploaded-media-feed';
        if (uploadedVideoUrl && uploadedVideoRef.current) {
          const captured = captureVideoElementFrame(uploadedVideoRef.current);
          frameDataUrl = captured.dataUrl;
          clientQuality = captured.quality;
          setCapturedSnapshot(captured.dataUrl);
        } else if (uploadedPreviewUrl) {
          const converted = await imageUrlToFrameData(uploadedPreviewUrl);
          frameDataUrl = converted.dataUrl;
          clientQuality = converted.quality;
          setCapturedSnapshot(converted.dataUrl);
        } else {
          throw new Error('Upload an image or video file to inspect.');
        }
      } else if (selectedCamera?.previewUrl) {
        const converted = await imageUrlToFrameData(selectedCamera.previewUrl);
        frameDataUrl = converted.dataUrl;
        clientQuality = converted.quality;
        setCapturedSnapshot(converted.dataUrl);
      }

      if (clientQuality) {
        setLiveQuality(clientQuality);
      }

      const resp = await fetch('/api/workflow/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cameraId: cameraIdToSend,
          frameDataUrl,
          clientQuality,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Inspection workflow failed.');
      }

      const result = data as WorkflowInspectionResult;
      setLastResult(result);
      setLiveQuality(result.imageQuality);
      onInspectionComplete(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Inspection error.');
      setAutoScan(false);
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (!autoScan) return;
    const timer = setInterval(() => {
      if (!inspecting) {
        runInspection();
      }
    }, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScan, inspecting, sourceMode, selectedCameraId, webcamActive]);

  const activeZones =
    settings?.zones.filter(
      (z) =>
        z.enabled &&
        (sourceMode === 'facility' ? z.cameraId === selectedCameraId : false)
    ) ?? [];

  const displayImageSrc =
    sourceMode === 'facility'
      ? selectedCamera?.previewUrl || ''
      : sourceMode === 'upload'
      ? uploadedPreviewUrl || capturedSnapshot
      : capturedSnapshot;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              setSourceMode('facility');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              sourceMode === 'facility'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Facility CCTV Feeds
          </button>
          <button
            type="button"
            onClick={() => {
              setSourceMode('webcam');
              setLastResult(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              sourceMode === 'webcam'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Live Browser Webcam
          </button>
          <button
            type="button"
            onClick={() => {
              stopWebcam();
              setSourceMode('upload');
              setLastResult(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              sourceMode === 'upload'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Upload Video / Image
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {sourceMode === 'facility' && (
            <select
              value={selectedCameraId}
              onChange={(e) => {
                setSelectedCameraId(e.target.value);
                setLastResult(null);
                setCapturedSnapshot('');
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg"
            >
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.location}
                </option>
              ))}
            </select>
          )}

          {sourceMode === 'webcam' && (
            <button
              type="button"
              onClick={webcamActive ? stopWebcam : startWebcam}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {webcamActive ? (
                <>
                  <VideoOff className="w-3.5 h-3.5 text-red-600" />
                  Stop Webcam
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5 text-blue-700" />
                  Connect Webcam
                </>
              )}
            </button>
          )}

          {sourceMode === 'upload' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Choose Image or Video
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowZones((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              showZones
                ? 'bg-blue-50 text-blue-800 border-blue-200'
                : 'bg-white text-slate-600 border-slate-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Zones
          </button>

          <button
            type="button"
            onClick={() => setShowDetections((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              showDetections
                ? 'bg-blue-50 text-blue-800 border-blue-200'
                : 'bg-white text-slate-600 border-slate-300'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Boxes
          </button>

          <button
            type="button"
            onClick={() => setAutoScan((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
              autoScan
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-white text-slate-600 border-slate-300'
            }`}
          >
            {autoScan ? 'Auto-Scan: ON (15s)' : 'Auto-Scan: OFF'}
          </button>

          <button
            type="button"
            onClick={runInspection}
            disabled={inspecting}
            className="inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {inspecting ? 'Analyzing Frame...' : 'Run Multi-Agent Inspection'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {webcamError && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 text-sm text-amber-800">
          {webcamError}
        </div>
      )}

      {/* Main Split Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-medium text-slate-800 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-slate-500" />
                {sourceMode === 'facility'
                  ? `${selectedCamera?.name} · ${selectedCamera?.location}`
                  : sourceMode === 'webcam'
                  ? 'Live Browser Webcam Feed'
                  : 'Uploaded Inspection Media'}
              </span>
              <span className="font-mono tabular-nums">
                {lastResult
                  ? `Run ${lastResult.workflowRunId} · ${lastResult.detections.length} detections`
                  : 'Ready for inspection'}
              </span>
            </div>

            {sourceMode === 'webcam' && webcamActive ? (
              <div className="space-y-3">
                <div className="relative w-full aspect-video bg-slate-950 rounded-lg overflow-hidden border border-slate-200">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-contain"
                  />
                </div>
                {lastResult && capturedSnapshot && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-600">
                      Latest Captured Evidence Frame with Detection Overlays
                    </p>
                    <DetectionOverlayCanvas
                      imageSrc={capturedSnapshot}
                      alt="Captured webcam frame"
                      detections={lastResult.detections}
                      zones={activeZones}
                      showZones={showZones}
                      showDetections={showDetections}
                    />
                  </div>
                )}
              </div>
            ) : sourceMode === 'upload' && uploadedVideoUrl ? (
              <div className="space-y-3">
                <div className="relative w-full aspect-video bg-slate-950 rounded-lg overflow-hidden border border-slate-200">
                  <video
                    ref={uploadedVideoRef}
                    src={uploadedVideoUrl}
                    controls
                    className="w-full h-full object-contain"
                  />
                </div>
                {lastResult && capturedSnapshot && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-600">
                      Inspected Video Frame Snapshot
                    </p>
                    <DetectionOverlayCanvas
                      imageSrc={capturedSnapshot}
                      alt="Inspected video frame"
                      detections={lastResult.detections}
                      zones={activeZones}
                      showZones={showZones}
                      showDetections={showDetections}
                    />
                  </div>
                )}
              </div>
            ) : (
              <DetectionOverlayCanvas
                imageSrc={displayImageSrc}
                alt={selectedCamera?.name || 'Inspection frame'}
                detections={lastResult?.detections ?? []}
                zones={activeZones}
                showZones={showZones}
                showDetections={showDetections}
              />
            )}

            {/* Image Quality Bar (Agent 1) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 text-xs">
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-500">Quality Status</span>
                <p
                  className={`mt-0.5 font-mono font-semibold ${
                    liveQuality?.qualityStatus === 'Poor'
                      ? 'text-red-700'
                      : liveQuality?.qualityStatus === 'Degraded'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {liveQuality?.qualityStatus ?? selectedCamera?.lastQualityStatus ?? 'Good'}
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-500">Mean Brightness</span>
                <p className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveQuality ? `${liveQuality.brightness} / 255` : 'Pending scan'}
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-500">RMS Contrast</span>
                <p className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveQuality ? `${liveQuality.contrast}` : 'Pending scan'}
                </p>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                <span className="text-slate-500">Edge Sharpness</span>
                <p className="mt-0.5 font-mono tabular-nums font-medium text-slate-900">
                  {liveQuality ? `${liveQuality.sharpness} / 100` : 'Pending scan'}
                </p>
              </div>
            </div>
          </div>

          {/* Inter-Agent Deliberation & Reflection Trace */}
          {lastResult && lastResult.deliberation && lastResult.deliberation.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Inter-Agent Deliberation & Autonomous Reflection ({lastResult.workflowRunId})
                </h3>
                <span
                  className={`text-xs font-mono font-medium ${
                    lastResult.reflectionTriggered
                      ? 'text-amber-700'
                      : 'text-slate-500'
                  }`}
                >
                  {lastResult.reflectionTriggered
                    ? '2nd-Pass Reflection Loop Executed'
                    : 'Single-Pass Consensus'}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {lastResult.deliberation.map((d) => (
                  <div key={d.step} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        <span className="font-mono text-blue-700 mr-2">
                          {d.step}. [{d.phase}]
                        </span>
                        {d.agentName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {new Date(d.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="font-medium text-slate-800">{d.decision}</p>
                    <p className="text-slate-600">{d.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Orchestration Execution Trace */}
          {lastResult && (
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Agent Timing & Telemetry Log ({lastResult.workflowRunId})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Agent</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Structured Output</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lastResult.agentLogs.map((log, i) => (
                      <tr key={i}>
                        <td className="py-2 pr-3 font-medium text-slate-900 whitespace-nowrap">
                          {log.agentName}
                        </td>
                        <td
                          className={`py-2 pr-3 font-mono whitespace-nowrap ${
                            log.status === 'WARNING'
                              ? 'text-amber-700'
                              : log.status === 'ERROR'
                              ? 'text-red-700'
                              : log.status === 'SKIPPED'
                              ? 'text-slate-500'
                              : 'text-emerald-700'
                          }`}
                        >
                          {log.status}
                        </td>
                        <td className="py-2 pr-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {log.durationMs} ms
                        </td>
                        <td className="py-2 pr-3 text-slate-700">
                          {log.outputSummary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Detections & Verification */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Vision & Verification Output
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                AI detections require human confirmation; PPE compliance and plant safety are never certified by AI alone.
              </p>
            </div>

            {!lastResult ? (
              <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg px-4">
                Select a facility feed, webcam, or media file and click{' '}
                <strong className="text-slate-800">Run Multi-Agent Inspection</strong>{' '}
                to execute all vision, sensor, verification, and risk agents.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-600">
                      Event {lastResult.event?.id}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        lastResult.priority === 'Urgent'
                          ? 'text-red-700'
                          : lastResult.priority === 'High'
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }`}
                    >
                      Priority: {lastResult.priority}
                    </span>
                  </div>
                  <p className="text-xs text-slate-800">
                    {lastResult.event?.summary}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">
                    Verification: {lastResult.verification.status}
                  </p>
                </div>

                {/* Detections List */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-700">
                    Detected Objects & Indicators ({lastResult.detections.length})
                  </h4>
                  {lastResult.detections.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No objects exceeded the configured confidence thresholds.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {lastResult.detections.map((d) => (
                        <div key={d.id} className="p-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900">
                              {d.label}
                            </span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {Math.round(d.confidence * 100)}%
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {d.agent.toUpperCase()} · {d.category} · {d.severityHint}
                          </p>
                          <p className="text-[11px] text-slate-600">{d.notes}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Conflicts & Uncertainty */}
                {(lastResult.verification.conflicts.length > 0 ||
                  lastResult.verification.uncertainties.length > 0) && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Verification Conflicts & Uncertainty
                    </h4>
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-md space-y-1.5 text-xs text-amber-900">
                      {lastResult.verification.conflicts.map((c, idx) => (
                        <p key={`c-${idx}`}>{c}</p>
                      ))}
                      {lastResult.verification.uncertainties.map((u, idx) => (
                        <p key={`u-${idx}`} className="text-amber-800">
                          {u}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Missing Information */}
                {lastResult.missingInfo.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Missing Information for Verification
                    </h4>
                    <ul className="list-disc pl-4 text-xs text-slate-600 space-y-1">
                      {lastResult.missingInfo.map((m, i) => (
                        <li key={i}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
