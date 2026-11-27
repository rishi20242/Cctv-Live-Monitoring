import { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import {
  exportSafetyReportPdf,
  type ReportSummaryData,
} from '../utils/pdfExport';

export function ReportsPage() {
  const [reportType, setReportType] = useState<'daily' | 'events' | 'review_status'>('daily');
  const [report, setReport] = useState<ReportSummaryData | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReport = async (type: 'daily' | 'events' | 'review_status') => {
    setLoading(true);
    try {
      const resp = await fetch(`/api/reports/summary?type=${type}`);
      const data = await resp.json();
      setReport(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport(reportType);
  }, [reportType]);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'daily', label: 'Daily Safety Summary' },
            { id: 'events', label: 'All Event Summary' },
            { id: 'review_status', label: 'Review Status Report' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() =>
                setReportType(tab.id as 'daily' | 'events' | 'review_status')
              }
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                reportType === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <a
            href={`/api/reports/export.csv?type=${reportType}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            Export CSV
          </a>
          <button
            type="button"
            disabled={!report}
            onClick={() => report && exportSafetyReportPdf(report)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF Report
          </button>
        </div>
      </div>

      {loading && !report ? (
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : report ? (
        <div className="space-y-6">
          {/* Disclaimer Banner */}
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900">
            <strong>AI Prediction vs. Verified Incident Governance:</strong>{' '}
            {report.disclaimer}
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Records in Scope</p>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {report.totals.totalEvents}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">AI Predictions (Unverified)</p>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-amber-700">
                {report.totals.aiPredictionsUnverified}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Human-Verified Confirmed</p>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-red-700">
                {report.totals.confirmedIncidents}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Resolved / Rejected</p>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
                {report.totals.resolvedEvents + report.totals.rejectedFalsePositives}
              </p>
            </div>
          </div>

          {/* Report Table Preview */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Report Preview ({report.events.length} events)
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                Generated {new Date(report.generatedAt).toLocaleString()}
              </span>
            </div>

            {report.events.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No events recorded for this report scope yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-4">Event ID</th>
                      <th className="py-2.5 px-4">Evidence</th>
                      <th className="py-2.5 px-4">Classification</th>
                      <th className="py-2.5 px-4">Category & Confidence</th>
                      <th className="py-2.5 px-4">Sensor Context</th>
                      <th className="py-2.5 px-4">Review Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.events.map((ev) => {
                      const isVerified =
                        ev.reviewStatus === 'Confirmed' ||
                        ev.reviewStatus === 'Resolved';
                      return (
                        <tr key={ev.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="font-mono font-medium text-slate-900">
                              {ev.id}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {new Date(ev.timestamp).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            {ev.evidenceImageData ? (
                              <img
                                src={ev.evidenceImageData}
                                alt={ev.id}
                                className="w-16 h-10 object-cover rounded border border-slate-200"
                              />
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={
                                isVerified
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              {isVerified
                                ? 'Human-Verified Record'
                                : 'AI Screening Prediction'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">
                              {ev.category} ({ev.priority})
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                              Confidence {Math.round(ev.confidenceAvg * 100)}%
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 tabular-nums">
                            {ev.sensorSnapshot
                              ? `H2S ${ev.sensorSnapshot.gasH2sPpm} ppm · CH4 ${ev.sensorSnapshot.gasCh4Lel}% · ${ev.sensorSnapshot.temperatureC}°C`
                              : 'Unavailable'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap text-slate-700">
                            <div>{ev.reviewStatus}</div>
                            {ev.reviewer && (
                              <div className="text-[11px] text-slate-400">
                                {ev.reviewer}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
