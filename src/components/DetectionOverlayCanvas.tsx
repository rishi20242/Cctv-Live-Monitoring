import type { RestrictedZoneConfig, VisionDetection } from '../types/safety';

interface DetectionOverlayCanvasProps {
  imageSrc: string;
  alt: string;
  detections: VisionDetection[];
  zones?: RestrictedZoneConfig[];
  showZones?: boolean;
  showDetections?: boolean;
}

function getBoxStroke(det: VisionDetection): {
  stroke: string;
  bg: string;
  text: string;
} {
  if (det.agent === 'fire_smoke') {
    return { stroke: '#DC2626', bg: '#DC2626', text: '#FFFFFF' };
  }
  if (det.severityHint === 'concern') {
    return { stroke: '#D97706', bg: '#D97706', text: '#FFFFFF' };
  }
  if (det.severityHint === 'indicator') {
    return { stroke: '#2563EB', bg: '#2563EB', text: '#FFFFFF' };
  }
  return { stroke: '#16A34A', bg: '#16A34A', text: '#FFFFFF' };
}

export function DetectionOverlayCanvas({
  imageSrc,
  alt,
  detections,
  zones = [],
  showZones = true,
  showDetections = true,
}: DetectionOverlayCanvasProps) {
  return (
    <div className="relative w-full aspect-video bg-slate-950 rounded-lg overflow-hidden border border-slate-200">
      {imageSrc ? (
        <img
          src={imageSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain select-none"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-sm text-slate-400">
          No camera frame loaded
        </div>
      )}

      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        {showZones &&
          zones
            .filter((z) => z.enabled)
            .map((zone) => {
              const pts = zone.polygon.map((p) => `${p.x},${p.y}`).join(' ');
              const anchor = zone.polygon[0] ?? { x: 40, y: 40 };
              return (
                <g key={zone.id}>
                  <polygon
                    points={pts}
                    fill="rgba(29, 78, 216, 0.12)"
                    stroke="#3B82F6"
                    strokeWidth="3"
                    strokeDasharray="10 6"
                  />
                  <rect
                    x={anchor.x}
                    y={Math.max(8, anchor.y - 28)}
                    width={Math.min(340, zone.name.length * 10 + 18)}
                    height="24"
                    rx="3"
                    fill="rgba(15, 23, 42, 0.85)"
                  />
                  <text
                    x={anchor.x + 8}
                    y={Math.max(24, anchor.y - 11)}
                    fill="#93C5FD"
                    fontSize="16"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="600"
                  >
                    ZONE: {zone.name}
                  </text>
                </g>
              );
            })}

        {showDetections &&
          detections.map((det) => {
            const { ymin, xmin, ymax, xmax } = det.bbox;
            const w = Math.max(8, xmax - xmin);
            const h = Math.max(8, ymax - ymin);
            const colors = getBoxStroke(det);
            const labelText = `${det.label} · ${Math.round(det.confidence * 100)}%`;
            const labelW = Math.min(440, labelText.length * 10 + 16);
            const labelY = ymin > 34 ? ymin - 28 : ymin + 4;

            return (
              <g key={det.id}>
                <rect
                  x={xmin}
                  y={ymin}
                  width={w}
                  height={h}
                  fill="none"
                  stroke={colors.stroke}
                  strokeWidth="3.5"
                />
                <rect
                  x={xmin}
                  y={labelY}
                  width={labelW}
                  height="25"
                  rx="2"
                  fill={colors.bg}
                />
                <text
                  x={xmin + 7}
                  y={labelY + 17}
                  fill={colors.text}
                  fontSize="15"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  {labelText}
                </text>
              </g>
            );
          })}
      </svg>
    </div>
  );
}
