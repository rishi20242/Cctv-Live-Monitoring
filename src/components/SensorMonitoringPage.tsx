import { useRef, useState } from 'react';
import { Activity, Upload, AlertTriangle, Play, Download } from 'lucide-react';
import type { SensorReading, SystemSettings } from '../types/safety';

interface SensorMonitoringPageProps {
  readings: SensorReading[];
  settings: SystemSettings | null;
  onRefresh: () => void;
}

function MultiSeriesSvgChart({
  title,
  series,
  timestamps,
}: {
  title: string;
  timestamps: string[];
  series: Array<{
    label: string;
    unit: string;
    color: string;
    values: number[];
    threshold?: number;
  }>;
}) {
  const w = 680;
  const h = 210;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allValues = series.flatMap((s) =>
    s.threshold !== undefined ? [...s.values, s.threshold] : s.values
  );
  const maxVal = Math.max(10, ...allValues) * 1.12;
  const minVal = 0;

  const count = Math.max(1, timestamps.length);
  const toX = (i: number) =>
    count <= 1 ? padL : padL + (i / (count - 1)) * plotW;
  const toY = (v: number) =>
    padT + plotH - ((v - minVal) / (maxVal - minVal || 1)) * plotH;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {series.map((s) => {
            const latestVal = s.values[s.values.length - 1];
            return (
              <span key={s.label} className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-xs"
                  style={{ backgroundColor: s.color }}
                />
                {s.label}: {latestVal !== undefined ? `${latestVal} ${s.unit}` : '—'}
              </span>
            );
          })}
        </div>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-52 overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padT + frac * plotH;
          const val = Math.round(maxVal * (1 - frac) * 10) / 10;
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
                fontFamily="JetBrains Mono, monospace"
              >
                {val}
              </text>
            </g>
          );
        })}

        {series.map((s) =>
          s.threshold !== undefined ? (
            <line
              key={`${s.label}-thresh`}
              x1={padL}
              y1={toY(s.threshold)}
              x2={w - padR}
              y2={toY(s.threshold)}
              stroke={s.color}
              strokeWidth="1"
              strokeDasharray="4 4"
              opacity="0.6"
            />
          ) : null
        )}

        {series.map((s) => {
          if (s.values.length === 0) return null;
          const pts = s.values.map((v, i) => `${toX(i)},${toY(v)}`).join(' ');
          return (
            <polyline
              key={s.label}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              points={pts}
            />
          );
        })}

        {timestamps.length > 0 && (
          <>
            <text
              x={padL}
              y={h - 6}
              fontSize="10"
              fill="#64748B"
              fontFamily="JetBrains Mono, monospace"
            >
              {new Date(timestamps[0]).toLocaleTimeString()}
            </text>
            <text
              x={w - padR}
              y={h - 6}
              textAnchor="end"
              fontSize="10"
              fill="#64748B"
              fontFamily="JetBrains Mono, monospace"
            >
              {new Date(timestamps[timestamps.length - 1]).toLocaleTimeString()}
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

export function SensorMonitoringPage({
  readings,
  settings,
  onRefresh,
}: SensorMonitoringPageProps) {
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const latest = readings[readings.length - 1] ?? null;
  const thresholds = settings?.sensorThresholds;

  const isStale =
    latest && thresholds
      ? (Date.now() - Date.parse(latest.timestamp)) / 1000 > thresholds.staleSeconds
      : true;

  const postAction = async (url: string, body?: Record<string, unknown>) => {
    setBusy(true);
    setStatusNote(null);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Sensor action failed.');
      onRefresh();
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await postAction('/api/sensors/csv', { csvText: text });
    setStatusNote(`Imported CSV telemetry from ${file.name}.`);
  };

  const downloadCsvTemplate = () => {
    const sample = [
      'timestamp,sensor_id,gas_h2s_ppm,gas_ch4_lel,gas_voc_ppm,temperature_c,humidity_pct,pressure_bar',
      `${new Date(Date.now() - 120000).toISOString()},MANIFOLD-CSV-01,1.1,2.0,12.4,32.5,52.0,6.5`,
      `${new Date(Date.now() - 60000).toISOString()},MANIFOLD-CSV-01,3.8,4.9,28.1,36.2,50.4,6.9`,
      `${new Date().toISOString()},MANIFOLD-CSV-01,11.4,12.6,61.0,44.8,48.9,7.4`,
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_petroleum_sensors.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const timestamps = readings.map((r) => r.timestamp);
  const alarms = readings.filter((r) => r.alarmState === 'THRESHOLD_EXCEEDED').reverse();

  return (
    <div className="space-y-6">
      {/* Source & Safety Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono">
            <span
              className={`font-semibold ${
                latest?.source === 'mqtt'
                  ? 'text-emerald-700'
                  : latest?.source === 'csv'
                  ? 'text-blue-700'
                  : 'text-amber-700'
              }`}
            >
              ACTIVE DATA SOURCE: {(latest?.source ?? settings?.sensorSource ?? 'simulated').toUpperCase()}
            </span>
            <span className="text-slate-400">·</span>
            <span className={isStale ? 'text-amber-700 font-medium' : 'text-slate-600'}>
              {isStale ? 'STALE / AGED SNAPSHOT' : 'FRESH TELEMETRY'}
            </span>
          </div>
          <p className="text-sm text-slate-700">
            {latest?.source === 'simulated' || !latest
              ? 'Simulated test telemetry is active because no physical industrial field bus or MQTT stream is supplying live values. Never use prototype telemetry to bypass certified SIS/ESD systems.'
              : latest.source === 'csv'
              ? 'Displaying operator-imported CSV sensor records.'
              : 'Displaying live MQTT broker telemetry.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => postAction('/api/sensors/tick')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            Step Simulated Tick
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => postAction('/api/sensors/anomaly', { type: 'gas' })}
            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            Inject Gas Spike (Test)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => postAction('/api/sensors/anomaly', { type: 'thermal' })}
            className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
          >
            Inject Thermal Spike
          </button>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={downloadCsvTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV Template
          </button>
        </div>
      </div>

      {statusNote && (
        <div className="bg-slate-100 border border-slate-300 rounded-lg px-4 py-2.5 text-xs text-slate-800">
          {statusNote}
        </div>
      )}

      {/* Current Instrument Readout Strip */}
      {latest && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: 'H2S Concentration',
              value: `${latest.gasH2sPpm} ppm`,
              limit: `Limit ${thresholds?.h2sPpm ?? 10} ppm`,
              exceeded: latest.gasH2sPpm > (thresholds?.h2sPpm ?? 10),
            },
            {
              label: 'CH4 Combustible',
              value: `${latest.gasCh4Lel}% LEL`,
              limit: `Limit ${thresholds?.ch4Lel ?? 10}%`,
              exceeded: latest.gasCh4Lel > (thresholds?.ch4Lel ?? 10),
            },
            {
              label: 'VOC Vapor',
              value: `${latest.gasVocPpm} ppm`,
              limit: `Limit ${thresholds?.vocPpm ?? 50} ppm`,
              exceeded: latest.gasVocPpm > (thresholds?.vocPpm ?? 50),
            },
            {
              label: 'Temperature',
              value: `${latest.temperatureC} °C`,
              limit: `Limit ${thresholds?.tempC ?? 55} °C`,
              exceeded: latest.temperatureC > (thresholds?.tempC ?? 55),
            },
            {
              label: 'Humidity',
              value: `${latest.humidityPct}% RH`,
              limit: 'Ambient envelope',
              exceeded: false,
            },
            {
              label: 'Line Pressure',
              value: `${latest.pressureBar} bar`,
              limit: `${thresholds?.pressureMinBar ?? 1.5}–${thresholds?.pressureMaxBar ?? 14} bar`,
              exceeded:
                latest.pressureBar < (thresholds?.pressureMinBar ?? 1.5) ||
                latest.pressureBar > (thresholds?.pressureMaxBar ?? 14),
            },
          ].map((m) => (
            <div
              key={m.label}
              className={`bg-white border rounded-lg p-3.5 ${
                m.exceeded ? 'border-red-300 bg-red-50/30' : 'border-slate-200'
              }`}
            >
              <p className="text-xs text-slate-500">{m.label}</p>
              <p
                className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                  m.exceeded ? 'text-red-700' : 'text-slate-900'
                }`}
              >
                {m.value}
              </p>
              <p className="mt-0.5 text-[11px] font-mono text-slate-500">
                {m.exceeded ? `EXCEEDED (${m.limit})` : m.limit}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MultiSeriesSvgChart
          title="Gas Telemetry (H2S, CH4 %LEL, VOC)"
          timestamps={timestamps}
          series={[
            {
              label: 'H2S',
              unit: 'ppm',
              color: '#DC2626',
              values: readings.map((r) => r.gasH2sPpm),
              threshold: thresholds?.h2sPpm,
            },
            {
              label: 'CH4',
              unit: '%LEL',
              color: '#D97706',
              values: readings.map((r) => r.gasCh4Lel),
              threshold: thresholds?.ch4Lel,
            },
            {
              label: 'VOC',
              unit: 'ppm',
              color: '#2563EB',
              values: readings.map((r) => r.gasVocPpm),
              threshold: thresholds?.vocPpm,
            },
          ]}
        />

        <MultiSeriesSvgChart
          title="Process Environment (Temperature, Humidity, Pressure)"
          timestamps={timestamps}
          series={[
            {
              label: 'Temp',
              unit: '°C',
              color: '#EA580C',
              values: readings.map((r) => r.temperatureC),
              threshold: thresholds?.tempC,
            },
            {
              label: 'Humidity',
              unit: '%',
              color: '#0D9488',
              values: readings.map((r) => r.humidityPct),
            },
            {
              label: 'Pressure',
              unit: 'bar',
              color: '#4F46E5',
              values: readings.map((r) => r.pressureBar),
              threshold: thresholds?.pressureMaxBar,
            },
          ]}
        />
      </div>

      {/* Alarm History & Data Quality Table */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              Configured Threshold Violations & Data Quality Log
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {alarms.length} excursion(s) in buffer
          </span>
        </div>

        {alarms.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4">Sensor ID</th>
                  <th className="py-2.5 px-4">H2S</th>
                  <th className="py-2.5 px-4">CH4</th>
                  <th className="py-2.5 px-4">Temp</th>
                  <th className="py-2.5 px-4">Pressure</th>
                  <th className="py-2.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {alarms.map((a, idx) => (
                  <tr key={a.id ?? idx} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {new Date(a.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono uppercase text-amber-700 whitespace-nowrap">
                      {a.source}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-800 whitespace-nowrap">
                      {a.sensorId}
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-red-700 whitespace-nowrap">
                      {a.gasH2sPpm} ppm
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {a.gasCh4Lel}%
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {a.temperatureC} °C
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {a.pressureBar} bar
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{a.qualityNotes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-sm text-slate-500 flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-400" />
            <span>
              No configured sensor threshold violations in the current telemetry window. Use the anomaly test buttons or CSV import to verify alerting behavior.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
