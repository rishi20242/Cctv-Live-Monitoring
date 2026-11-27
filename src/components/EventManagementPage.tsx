import { useEffect, useState } from 'react';
import { Search, CheckCircle2, Clock } from 'lucide-react';
import { DetectionOverlayCanvas } from './DetectionOverlayCanvas';
import type {
  ReviewAuditEntry,
  ReviewStatus,
  SafetyEventRecord,
  SystemSettings,
} from '../types/safety';

interface EventManagementPageProps {
  events: SafetyEventRecord[];
  selectedEvent: SafetyEventRecord | null;
  settings: SystemSettings | null;
  onSelectEvent: (ev: SafetyEventRecord | null) => void;
  onReviewSaved: (updated: SafetyEventRecord) => void;
}

const REVIEW_STATUSES: ReviewStatus[] = [
  'Pending review',
  'Confirmed',
  'Rejected',
  'Escalated',
  'Resolved',
];

export function EventManagementPage({
  events,
  selectedEvent,
  settings,
  onSelectEvent,
  onReviewSaved,
}: EventManagementPageProps) {
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [reviewer, setReviewer] = useState('Shift HSE Supervisor');
  const [feedback, setFeedback] = useState('');
  const [targetStatus, setTargetStatus] = useState<ReviewStatus>('Confirmed');
  const [auditTrail, setAuditTrail] = useState<ReviewAuditEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedEvent) {
      setAuditTrail([]);
      return;
    }
    setTargetStatus(selectedEvent.reviewStatus);
    setFeedback(selectedEvent.operatorFeedback ?? '');
    if (selectedEvent.reviewer) {
      setReviewer(selectedEvent.reviewer);
    }
    setSaveMessage(null);

    fetch(`/api/events/${encodeURIComponent(selectedEvent.id)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.auditTrail)) {
          setAuditTrail(d.auditTrail);
        }
      })
      .catch(() => {});
  }, [selectedEvent]);

  const filtered = events.filter((ev) => {
    if (priorityFilter !== 'ALL' && ev.priority !== priorityFilter) return false;
    if (statusFilter !== 'ALL' && ev.reviewStatus !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        ev.id.toLowerCase().includes(q) ||
        ev.category.toLowerCase().includes(q) ||
        ev.cameraName.toLowerCase().includes(q) ||
        ev.summary.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const resp = await fetch(
        `/api/events/${encodeURIComponent(selectedEvent.id)}/review`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            newStatus: targetStatus,
            reviewer,
            operatorFeedback: feedback,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to save review.');
      setAuditTrail(data.auditTrail ?? []);
      onReviewSaved(data.event);
      setSaveMessage(`Saved review status: ${targetStatus}`);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event ID, camera, category..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {['ALL', 'Urgent', 'High', 'Medium', 'Low'].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  priorityFilter === p
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p === 'ALL' ? 'All Priorities' : p}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
          >
            <option value="ALL">All Review Statuses</option>
            {REVIEW_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split: Event Table + Review Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          className={`${
            selectedEvent ? 'lg:col-span-6' : 'lg:col-span-12'
          } bg-white border border-slate-200 rounded-lg overflow-hidden`}
        >
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Safety Events ({filtered.length})
            </h3>
            <span className="text-xs text-slate-500">
              Click any row to inspect evidence & record review
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No safety events match the active filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-3">Event</th>
                    <th className="py-2.5 px-3">Category & Camera</th>
                    <th className="py-2.5 px-3">Priority</th>
                    <th className="py-2.5 px-3">Review Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((ev) => {
                    const isSelected = selectedEvent?.id === ev.id;
                    return (
                      <tr
                        key={ev.id}
                        onClick={() => onSelectEvent(ev)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-medium text-blue-700">
                            {ev.id}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                            {new Date(ev.timestamp).toLocaleTimeString()}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">
                            {ev.category}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                            {ev.cameraName} · Conf {Math.round(ev.confidenceAvg * 100)}%
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              ev.priority === 'Urgent'
                                ? 'text-red-700'
                                : ev.priority === 'High'
                                ? 'text-amber-700'
                                : ev.priority === 'Medium'
                                ? 'text-blue-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {ev.priority}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={
                              ev.reviewStatus === 'Pending review'
                                ? 'text-amber-700 font-medium'
                                : ev.reviewStatus === 'Confirmed'
                                ? 'text-red-700 font-medium'
                                : ev.reviewStatus === 'Resolved'
                                ? 'text-emerald-700 font-medium'
                                : 'text-slate-700'
                            }
                          >
                            {ev.reviewStatus}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Detail & Human Review Panel */}
        {selectedEvent && (
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-mono text-slate-500">
                  {selectedEvent.id} · {new Date(selectedEvent.timestamp).toLocaleString()}
                </p>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  {selectedEvent.category} — {selectedEvent.cameraName}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Verification: {selectedEvent.verificationStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectEvent(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <DetectionOverlayCanvas
              imageSrc={selectedEvent.evidenceImageData}
              alt={`Evidence for ${selectedEvent.id}`}
              detections={selectedEvent.detections}
              zones={
                settings?.zones.filter(
                  (z) => z.cameraId === selectedEvent.cameraId
                ) ?? []
              }
            />

            <div className="space-y-2 text-xs">
              <p className="font-semibold text-slate-800">AI Scene Summary</p>
              <p className="text-slate-700">{selectedEvent.summary}</p>
            </div>

            {selectedEvent.riskFactors.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-slate-800">
                  Priority Factors ({selectedEvent.priority})
                </p>
                <ul className="list-disc pl-4 text-slate-700 space-y-1">
                  {selectedEvent.riskFactors.map((rf, i) => (
                    <li key={i}>{rf}</li>
                  ))}
                </ul>
              </div>
            )}

            {selectedEvent.sensorSnapshot && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
                <p className="font-semibold text-slate-800">
                  Correlated Sensor Snapshot ({selectedEvent.sensorSnapshot.source.toUpperCase()})
                </p>
                <p className="font-mono tabular-nums text-slate-700">
                  H2S: {selectedEvent.sensorSnapshot.gasH2sPpm} ppm · CH4:{' '}
                  {selectedEvent.sensorSnapshot.gasCh4Lel}% LEL · VOC:{' '}
                  {selectedEvent.sensorSnapshot.gasVocPpm} ppm · Temp:{' '}
                  {selectedEvent.sensorSnapshot.temperatureC} °C · Press:{' '}
                  {selectedEvent.sensorSnapshot.pressureBar} bar
                </p>
              </div>
            )}

            {/* Human Review Form */}
            <form
              onSubmit={handleSaveReview}
              className="border-t border-slate-200 pt-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-blue-700" />
                Human Safety Review Checkpoint
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Review Decision
                  </label>
                  <select
                    value={targetStatus}
                    onChange={(e) => setTargetStatus(e.target.value as ReviewStatus)}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {REVIEW_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Authorized Reviewer
                  </label>
                  <input
                    type="text"
                    value={reviewer}
                    onChange={(e) => setReviewer(e.target.value)}
                    required
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Operator Feedback & Field Verification Notes
                </label>
                <textarea
                  rows={2}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Record field confirmation, false-positive cause (e.g., harmless steam vent), or corrective action..."
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-emerald-700 font-medium">
                  {saveMessage}
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Review Decision'}
                </button>
              </div>
            </form>

            {/* Audit Trail */}
            {auditTrail.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  Audit Trail
                </div>
                <div className="space-y-1.5 text-xs">
                  {auditTrail.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-2 bg-slate-50 border border-slate-200 rounded-md flex items-start justify-between gap-2"
                    >
                      <div>
                        <span className="font-medium text-slate-900">
                          {entry.previousStatus} → {entry.newStatus}
                        </span>
                        <p className="text-slate-600 mt-0.5">{entry.notes}</p>
                      </div>
                      <div className="text-right text-[11px] font-mono text-slate-500 shrink-0">
                        <div>{entry.reviewer}</div>
                        <div className="tabular-nums">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
