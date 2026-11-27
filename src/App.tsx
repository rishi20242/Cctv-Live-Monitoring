import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Camera,
  Activity,
  ShieldAlert,
  MessageSquare,
  FileText,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import { OverviewPage } from './components/OverviewPage';
import { LiveMonitoringPage } from './components/LiveMonitoringPage';
import { SensorMonitoringPage } from './components/SensorMonitoringPage';
import { EventManagementPage } from './components/EventManagementPage';
import { AiAssistantPage } from './components/AiAssistantPage';
import { ReportsPage } from './components/ReportsPage';
import { SettingsPage } from './components/SettingsPage';
import { imageUrlToFrameData } from './utils/imageQuality';
import type {
  OverviewPayload,
  SafetyEventRecord,
  SensorReading,
  SystemSettings,
  WatchdogCycleResult,
  WorkflowInspectionResult,
} from './types/safety';

type PageId =
  | 'overview'
  | 'live'
  | 'sensors'
  | 'events'
  | 'assistant'
  | 'reports'
  | 'settings';

const NAV_ITEMS: Array<{
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Monitoring', icon: Camera },
  { id: 'sensors', label: 'Sensor Monitoring', icon: Activity },
  { id: 'events', label: 'Event Management', icon: ShieldAlert },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquare },
  { id: 'reports', label: 'Reports', icon: FileText },
  { id: 'settings', label: 'System Settings', icon: Settings },
];

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [sensorReadings, setSensorReadings] = useState<SensorReading[]>([]);
  const [events, setEvents] = useState<SafetyEventRecord[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<SafetyEventRecord | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);
  const [watchdogRunning, setWatchdogRunning] = useState(false);
  const [watchdogAuto, setWatchdogAuto] = useState(false);
  const [watchdogCycles, setWatchdogCycles] = useState<WatchdogCycleResult[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setBannerError(null);
    try {
      const [ovRes, senRes, evRes, setRes] = await Promise.all([
        fetch('/api/overview'),
        fetch('/api/sensors?limit=40'),
        fetch('/api/events?limit=100'),
        fetch('/api/settings'),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (senRes.ok) {
        const sData = await senRes.json();
        setSensorReadings(sData.readings ?? []);
      }
      if (evRes.ok) {
        const eData = await evRes.json();
        setEvents(eData.events ?? []);
      }
      if (setRes.ok) {
        const cfgData = await setRes.json();
        setSettings(cfgData.settings ?? null);
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to load system state.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRunSweep = async () => {
    if (!overview || sweeping) return;
    setSweeping(true);
    setBannerError(null);
    try {
      for (const cam of overview.cameras) {
        if (!cam.previewUrl) continue;
        const converted = await imageUrlToFrameData(cam.previewUrl);
        const resp = await fetch('/api/workflow/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cameraId: cam.id,
            frameDataUrl: converted.dataUrl,
            clientQuality: converted.quality,
          }),
        });
        if (!resp.ok) {
          const errData = await resp.json();
          throw new Error(errData.error || `Inspection failed on ${cam.name}`);
        }
      }
      await loadAll();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'All-camera inspection sweep failed.'
      );
    } finally {
      setSweeping(false);
    }
  };

  const handleRunWatchdogCycle = useCallback(async () => {
    if (watchdogRunning) return;
    setWatchdogRunning(true);
    setBannerError(null);
    try {
      const resp = await fetch('/api/workflow/autonomous-cycle', {
        method: 'POST',
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Autonomous watchdog cycle failed.');
      }
      const cycle = data as WatchdogCycleResult;
      setWatchdogCycles((prev) => [cycle, ...prev].slice(0, 6));
      await loadAll();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Autonomous watchdog cycle failed.'
      );
      setWatchdogAuto(false);
    } finally {
      setWatchdogRunning(false);
    }
  }, [watchdogRunning, loadAll]);

  useEffect(() => {
    if (!watchdogAuto) return;
    const id = setInterval(() => {
      handleRunWatchdogCycle();
    }, 20000);
    return () => clearInterval(id);
  }, [watchdogAuto, handleRunWatchdogCycle]);

  const handleInspectionComplete = (_result: WorkflowInspectionResult) => {
    loadAll();
  };

  const handleJumpToEventId = (eventId: string) => {
    const match = events.find((e) => e.id === eventId) ?? null;
    if (match) {
      setSelectedEvent(match);
      setActivePage('events');
    }
  };

  const handleReviewSaved = (updated: SafetyEventRecord) => {
    setSelectedEvent(updated);
    setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    loadAll();
  };

  const activeNavLabel =
    NAV_ITEMS.find((n) => n.id === activePage)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            PetroGuard AI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            const pendingBadge =
              item.id === 'events' && (overview?.pendingReviews ?? 0) > 0
                ? overview?.pendingReviews
                : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white font-medium'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {pendingBadge !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      active ? 'text-amber-300' : 'text-amber-700 font-semibold'
                    }`}
                  >
                    {pendingBadge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <p className="font-medium text-slate-700">Human Review Required</p>
          <p>
            Prototype research system. Does not control safety interlocks or ESD systems.
          </p>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-base font-bold text-slate-900">
                PetroGuard AI
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white font-medium'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-1.5 text-slate-600 hover:text-slate-900"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>Sector A Facility</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('live')}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Live Inspection
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {bannerError && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-4">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-xs font-medium underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {activePage === 'overview' && (
            <OverviewPage
              overview={overview}
              loading={loading}
              sweeping={sweeping}
              watchdogRunning={watchdogRunning}
              watchdogAuto={watchdogAuto}
              watchdogCycles={watchdogCycles}
              onRefresh={loadAll}
              onRunSweep={handleRunSweep}
              onRunWatchdog={handleRunWatchdogCycle}
              onToggleWatchdogAuto={() => setWatchdogAuto((v) => !v)}
              onNavigate={(p) => setActivePage(p)}
              onSelectEvent={(ev) => setSelectedEvent(ev)}
            />
          )}

          {activePage === 'live' && (
            <LiveMonitoringPage
              cameras={overview?.cameras ?? []}
              settings={settings}
              onInspectionComplete={handleInspectionComplete}
            />
          )}

          {activePage === 'sensors' && (
            <SensorMonitoringPage
              readings={sensorReadings}
              settings={settings}
              onRefresh={loadAll}
            />
          )}

          {activePage === 'events' && (
            <EventManagementPage
              events={events}
              selectedEvent={selectedEvent}
              settings={settings}
              onSelectEvent={setSelectedEvent}
              onReviewSaved={handleReviewSaved}
            />
          )}

          {activePage === 'assistant' && (
            <AiAssistantPage
              onJumpToEventId={handleJumpToEventId}
              onAssistantActionComplete={loadAll}
            />
          )}

          {activePage === 'reports' && <ReportsPage />}

          {activePage === 'settings' && (
            <SettingsPage
              settings={settings}
              onSettingsSaved={(updated) => {
                setSettings(updated);
                loadAll();
              }}
              onRecordsCleared={() => {
                setSelectedEvent(null);
                loadAll();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
