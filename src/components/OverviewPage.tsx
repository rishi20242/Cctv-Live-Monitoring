import { Play, RefreshCw, ArrowRight, ShieldAlert, Camera, Activity, Cpu } from 'lucide-react';
import type { OverviewPayload, SafetyEventRecord, WatchdogCycleResult } from '../types/safety';

interface OverviewPageProps {
  overview: OverviewPayload | null;
  loading: boolean;
  sweeping: boolean;
  watchdogRunning: boolean;
  watchdogAuto: boolean;
  watchdogCycles: WatchdogCycleResult[];
  onRefresh: () => void;
  onRunSweep: () => void;
  onRunWatchdog: () => void;
  onToggleWatchdogAuto: () => void;
  onNavigate: (page: 'live' | 'sensors' | 'events' | 'assistant' | 'reports' | 'settings') => void;
  onSelectEvent: (event: SafetyEventRecord) => void;
}

const AGENT_PIPELINE_ROSTER = [
  { num: '01', name: 'Camera Monitoring', role: 'Frame capture, quality & status' },
  { num: '02', name: 'PPE Detection', role: 'Hardhat, vest, goggles screening' },
  { num: '03', name: 'Fire & Smoke', role: 'Flame & plume indicator analysis' },
  { num: '04', name: 'Restricted Zone', role: 'Anonymous ROI occupancy checks' },
  { num: '05', name: 'Housekeeping & Hazard', role: 'Spills, obstructions & damage' },
  { num: '06', name: 'Sensor Monitoring', role: 'Gas, thermal, pressure & staleness' },
  { num: '07', name: 'Verification & Reflection', role: 'Cross-modal & second-pass audit' },
  { num: '08', name: 'Risk Prioritization', role: 'Site-configured triage criteria' },
  { num: '09', name: 'Alert Management', role: 'Deduplicated operator alerts' },
  { num: '10', name: 'Memory & History', role: 'SQLite event & audit persistence' },
  { num: '11', name: 'Reporting', role: 'Daily summaries, PDF & CSV exports' },
  { num: '12', name: 'Safety Assistant', role: 'Tool-using agentic operator Q&A' },
];

function priorityTextColor(priority: string): string {
  if (priority === 'Urgent') return 'text-red-700 font-semibold';
  if (priority === 'High') return 'text-amber-700 font-semibold';
  if (priority === 'Medium') return 'text-blue-700 font-medium';
  return 'text-slate-600';
}

export function OverviewPage({
  overview,
  loading,
  sweeping,
  watchdogRunning,
  watchdogAuto,
  watchdogCycles,
  onRefresh,
  onRunSweep,
  onRunWatchdog,
  onToggleWatchdogAuto,
  onNavigate,
  onSelectEvent,
}: OverviewPageProps) {
  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  const onlineCameras =
    overview?.cameras.filter((c) => c.status === 'ONLINE').length ?? 0;
  const totalCameras = overview?.cameras.length ?? 0;
  const latestSensor = overview?.latestSensor;

  return (
    <div className="space-y-6">
      {/* Safety Governance Notice & Autonomous Supervisor Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <p className="text-xs font-medium text-slate-500">
            Research & Demonstration Prototype · Autonomous Screening & Human Verification
          </p>
          <h2 className="text-lg font-semibold text-slate-900">
            Sector A Petroleum Safety & Multi-Agent Intelligence Overview
          </h2>
          <p className="text-sm text-slate-600">
            Supervisor agents autonomously route camera inspections, trigger second-pass reflection on cross-modal conflicts, and escalate findings for human HSE review without controlling certified SIS interlocks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onToggleWatchdogAuto}
            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              watchdogAuto
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {watchdogAuto ? 'Watchdog Loop: ON (20s)' : 'Watchdog Loop: OFF'}
          </button>
          <button
            type="button"
            onClick={onRunWatchdog}
            disabled={watchdogRunning || sweeping}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5 text-blue-700" />
            {watchdogRunning ? 'Watchdog Selecting...' : 'Run Autonomous Watchdog'}
          </button>
          <button
            type="button"
            onClick={onRunSweep}
            disabled={sweeping || watchdogRunning}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {sweeping ? 'Running 4-Feed Sweep...' : 'Run All-Camera Sweep'}
          </button>
        </div>
      </div>

      {/* Autonomous Watchdog Decisions Log */}
      {watchdogCycles.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-700" />
              Autonomous Supervisor Watchdog Decisions
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Goal: Continuous Coverage & Excursion Triage
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {watchdogCycles.map((cycle) => (
              <div
                key={cycle.cycleId}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-blue-700">
                      {cycle.cycleId}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-medium text-slate-900">
                      Routed to {cycle.selectedCameraName}
                    </span>
                    {cycle.workflowResult.reflectionTriggered && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-amber-700 font-medium">
                          2nd-Pass Reflection Triggered
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-slate-600">{cycle.selectionReason}</p>
                </div>
                {cycle.workflowResult.event && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectEvent(cycle.workflowResult.event!);
                      onNavigate('events');
                    }}
                    className="font-mono text-xs text-blue-700 hover:underline shrink-0 cursor-pointer text-left sm:text-right"
                  >
                    {cycle.workflowResult.event.id} ({cycle.workflowResult.priority})
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Total Stored Events</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {overview?.totalEvents ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Persisted in SQLite audit store
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending Human Reviews</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {overview?.pendingReviews ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => onNavigate('events')}
              className="text-blue-700 hover:underline font-medium cursor-pointer"
            >
              Open Event Management
            </button>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Urgent & High Priority</p>
          <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
            {(overview?.urgentCount ?? 0) + (overview?.highCount ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Urgent: {overview?.urgentCount ?? 0} · High: {overview?.highCount ?? 0} · Med: {overview?.mediumCount ?? 0}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Camera & Sensor Status</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {onlineCameras}/{totalCameras} Online
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Telemetry: {latestSensor ? `${latestSensor.source.toUpperCase()} · ${latestSensor.alarmState}` : 'Unavailable'}
          </p>
        </div>
      </div>

      {/* Camera Feeds + Sensor Snapshot Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Facility Camera Registry
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('live')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Inspect Live Feeds
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {(overview?.cameras ?? []).map((cam) => (
              <div
                key={cam.id}
                className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    {cam.name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {cam.location} · Quality: {cam.lastQualityStatus}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`text-xs font-mono font-medium ${
                      cam.status === 'ONLINE'
                        ? 'text-emerald-700'
                        : cam.status === 'DEGRADED'
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {cam.status}
                  </span>
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {cam.lastFrameAt
                      ? new Date(cam.lastFrameAt).toLocaleTimeString()
                      : 'No capture'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg flex flex-col justify-between">
          <div>
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Latest Sensor Telemetry
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sensors')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Open Charts
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {latestSensor ? (
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-600">
                    {latestSensor.sensorId} · Source: {latestSensor.source.toUpperCase()}
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      latestSensor.alarmState === 'THRESHOLD_EXCEEDED'
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {latestSensor.alarmState}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">H2S Gas</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.gasH2sPpm} ppm
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">CH4 LEL</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.gasCh4Lel}%
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">VOC Vapor</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.gasVocPpm} ppm
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">Temperature</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.temperatureC} °C
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">Humidity</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.humidityPct}% RH
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-100 pb-1.5">
                    <span className="text-slate-500">Line Pressure</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {latestSensor.pressureBar} bar
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  {latestSensor.qualityNotes}
                </p>
              </div>
            ) : (
              <div className="p-5 text-sm text-slate-500">
                No sensor readings recorded yet.
              </div>
            )}
          </div>
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 text-xs text-slate-500 font-mono tabular-nums">
            Last Sample: {latestSensor ? new Date(latestSensor.timestamp).toLocaleString() : '—'}
          </div>
        </div>
      </div>

      {/* Recent Safety Events */}
      <div className="bg-white border border-slate-200 rounded-lg">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              Recent Safety Events
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            View All & Review
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {overview && overview.recentEvents.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Event ID</th>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Camera</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Priority</th>
                  <th className="py-2.5 px-4">Review Status</th>
                  <th className="py-2.5 px-4 text-right">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {overview.recentEvents.map((ev) => (
                  <tr
                    key={ev.id}
                    onClick={() => {
                      onSelectEvent(ev);
                      onNavigate('events');
                    }}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {ev.id}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(ev.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                      {ev.cameraName}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                      {ev.category}
                    </td>
                    <td className={`py-2.5 px-4 text-xs whitespace-nowrap ${priorityTextColor(ev.priority)}`}>
                      {ev.priority}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {ev.reviewStatus}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {Math.round(ev.confidenceAvg * 100)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              No safety inspections have been recorded in the SQLite database yet.
            </p>
            <button
              type="button"
              onClick={onRunSweep}
              disabled={sweeping}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run First Multi-Agent Inspection Sweep
            </button>
          </div>
        )}
      </div>

      {/* 12-Agent Architecture Roster */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Multi-Agent Orchestration Roster (12 Specialized Agents)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Structured state pipeline: Camera → Vision Suite → Sensor → Verification → Risk → Alert → Human Review → Memory & Reporting
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {overview?.recentLogs.length ?? 0} recent logs recorded
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {AGENT_PIPELINE_ROSTER.map((agent) => {
            const latestLog = overview?.recentLogs.find((l) =>
              l.agentName.includes(agent.name.split(' ')[0])
            );
            return (
              <div
                key={agent.num}
                className="p-3 border border-slate-200 rounded-md bg-slate-50/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {agent.num}. {agent.name}
                  </span>
                  <span
                    className={`text-[11px] font-mono ${
                      latestLog?.status === 'WARNING'
                        ? 'text-amber-700'
                        : latestLog?.status === 'ERROR'
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {latestLog ? latestLog.status : 'READY'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 truncate">
                  {agent.role}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
