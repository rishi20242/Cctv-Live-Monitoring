import { useEffect, useState } from 'react';
import { Save, Download, Trash2, Radio } from 'lucide-react';
import type { SystemSettings } from '../types/safety';

interface SettingsPageProps {
  settings: SystemSettings | null;
  onSettingsSaved: (updated: SystemSettings) => void;
  onRecordsCleared: () => void;
}

export function SettingsPage({
  settings,
  onSettingsSaved,
  onRecordsCleared,
}: SettingsPageProps) {
  const [form, setForm] = useState<SystemSettings | null>(settings);
  const [saving, setSaving] = useState(false);
  const [mqttStatus, setMqttStatus] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  if (!form) {
    return (
      <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const resp = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings: form }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to save settings.');
      onSettingsSaved(data.settings);
      setMessage('Configuration saved to SQLite settings store.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleMqttConnect = async () => {
    setMqttStatus(null);
    try {
      const resp = await fetch('/api/sensors/mqtt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerUrl: form.mqttConfig.brokerUrl,
          topic: form.mqttConfig.topic,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'MQTT update failed.');
      setMqttStatus(data.message);
    } catch (err) {
      setMqttStatus(err instanceof Error ? err.message : 'MQTT error.');
    }
  };

  const handleClearDatabase = async () => {
    const resp = await fetch('/api/events', { method: 'DELETE' });
    if (resp.ok) {
      setConfirmClear(false);
      setMessage('Event history, notifications, and agent logs cleared.');
      onRecordsCleared();
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            System Configuration & Site-Defined Safety Criteria
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Adjust confidence thresholds, sensor limits, restricted zone policies, MQTT integration, and notification rules.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <a
            href="/api/settings/export.yaml"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export config.yaml
          </a>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {message && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2.5 text-xs text-emerald-800 font-medium">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Vision Thresholds */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h4 className="text-sm font-semibold text-slate-900">
            Computer Vision & Model Thresholds
          </h4>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                PPE Confidence Cutoff
              </label>
              <input
                type="number"
                step="0.05"
                min="0.2"
                max="0.95"
                value={form.thresholds.ppe}
                onChange={(e) =>
                  setForm({
                    ...form,
                    thresholds: { ...form.thresholds, ppe: Number(e.target.value) },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Fire & Smoke Cutoff
              </label>
              <input
                type="number"
                step="0.05"
                min="0.2"
                max="0.95"
                value={form.thresholds.fireSmoke}
                onChange={(e) =>
                  setForm({
                    ...form,
                    thresholds: {
                      ...form.thresholds,
                      fireSmoke: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Restricted Zone Person Cutoff
              </label>
              <input
                type="number"
                step="0.05"
                min="0.2"
                max="0.95"
                value={form.thresholds.restrictedZone}
                onChange={(e) =>
                  setForm({
                    ...form,
                    thresholds: {
                      ...form.thresholds,
                      restrictedZone: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Housekeeping Hazard Cutoff
              </label>
              <input
                type="number"
                step="0.05"
                min="0.2"
                max="0.95"
                value={form.thresholds.housekeeping}
                onChange={(e) =>
                  setForm({
                    ...form,
                    thresholds: {
                      ...form.thresholds,
                      housekeeping: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
          <div className="text-xs">
            <label className="block font-medium text-slate-600 mb-1">
              Active Vision Model
            </label>
            <input
              type="text"
              readOnly
              value={form.visionModel}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-600"
            />
          </div>
        </div>

        {/* Sensor Thresholds */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h4 className="text-sm font-semibold text-slate-900">
            Site-Approved Sensor Limits & Freshness
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                H2S Max (ppm)
              </label>
              <input
                type="number"
                step="0.5"
                value={form.sensorThresholds.h2sPpm}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      h2sPpm: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                CH4 Max (%LEL)
              </label>
              <input
                type="number"
                step="0.5"
                value={form.sensorThresholds.ch4Lel}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      ch4Lel: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                VOC Max (ppm)
              </label>
              <input
                type="number"
                step="1"
                value={form.sensorThresholds.vocPpm}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      vocPpm: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Temp Max (°C)
              </label>
              <input
                type="number"
                step="1"
                value={form.sensorThresholds.tempC}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      tempC: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Pressure Max (bar)
              </label>
              <input
                type="number"
                step="0.5"
                value={form.sensorThresholds.pressureMaxBar}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      pressureMaxBar: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Stale Window (sec)
              </label>
              <input
                type="number"
                step="5"
                value={form.sensorThresholds.staleSeconds}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sensorThresholds: {
                      ...form.sensorThresholds,
                      staleSeconds: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
        </div>

        {/* MQTT Interface */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Radio className="w-4 h-4 text-slate-500" />
              MQTT Sensor Integration Interface
            </h4>
            <span className="text-xs font-mono text-slate-500">
              {form.mqttConfig.connected ? 'CONNECTED' : 'STANDBY / SIMULATED'}
            </span>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Broker URL (mqtt://, mqtts://, ws://, wss://)
              </label>
              <input
                type="text"
                value={form.mqttConfig.brokerUrl}
                onChange={(e) =>
                  setForm({
                    ...form,
                    mqttConfig: { ...form.mqttConfig, brokerUrl: e.target.value },
                  })
                }
                placeholder="e.g. wss://broker.hivemq.com:8884/mqtt"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Subscription Topic
              </label>
              <input
                type="text"
                value={form.mqttConfig.topic}
                onChange={(e) =>
                  setForm({
                    ...form,
                    mqttConfig: { ...form.mqttConfig, topic: e.target.value },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">{mqttStatus}</span>
              <button
                type="button"
                onClick={handleMqttConnect}
                className="px-3.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
              >
                {form.mqttConfig.brokerUrl.trim() ? 'Connect MQTT' : 'Disconnect'}
              </button>
            </div>
          </div>
        </div>

        {/* Notifications & Risk Criteria */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h4 className="text-sm font-semibold text-slate-900">
            Alert Preferences & Priority Criteria
          </h4>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <label className="font-medium text-slate-700">
                Dashboard Notifications Enabled
              </label>
              <input
                type="checkbox"
                checked={form.notificationPrefs.dashboardEnabled}
                onChange={(e) =>
                  setForm({
                    ...form,
                    notificationPrefs: {
                      ...form.notificationPrefs,
                      dashboardEnabled: e.target.checked,
                    },
                  })
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">
                  Alert Dedupe Cooldown (sec)
                </label>
                <input
                  type="number"
                  value={form.notificationPrefs.dedupeWindowSeconds}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      notificationPrefs: {
                        ...form.notificationPrefs,
                        dedupeWindowSeconds: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">
                  High-Confidence Urgent Cutoff
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.5"
                  max="0.99"
                  value={form.riskCriteria.highConfidenceCutoff}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      riskCriteria: {
                        ...form.riskCriteria,
                        highConfidenceCutoff: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Optional HTTPS Email/Alert Webhook URL
              </label>
              <input
                type="url"
                value={form.notificationPrefs.emailWebhookUrl}
                onChange={(e) =>
                  setForm({
                    ...form,
                    notificationPrefs: {
                      ...form.notificationPrefs,
                      emailWebhookUrl: e.target.value,
                    },
                  })
                }
                placeholder="https://hooks.example.com/safety-alerts"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">
                Facility Policy Note
              </label>
              <textarea
                rows={2}
                value={form.riskCriteria.facilityPolicyNote}
                onChange={(e) =>
                  setForm({
                    ...form,
                    riskCriteria: {
                      ...form.riskCriteria,
                      facilityPolicyNote: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Restricted Zones Configuration */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h4 className="text-sm font-semibold text-slate-900">
          Configured Restricted Zones (Agent 4)
        </h4>
        <div className="divide-y divide-slate-100">
          {form.zones.map((zone, idx) => (
            <div key={zone.id} className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900">
                  {zone.name} ({zone.cameraId})
                </p>
                <p className="text-slate-600">{zone.policy}</p>
                <p className="font-mono text-slate-400">
                  Max Occupancy: {zone.maxOccupancy} · Polygon Points: {zone.polygon.length}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={zone.enabled}
                  onChange={(e) => {
                    const next = [...form.zones];
                    next[idx] = { ...zone, enabled: e.target.checked };
                    setForm({ ...form, zones: next });
                  }}
                />
                Zone Active
              </label>
            </div>
          ))}
        </div>
      </div>

      {/* Maintenance Reset */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between gap-4">
        <div className="text-xs text-slate-600">
          Reset local SQLite event history and agent logs for a fresh demonstration run.
        </div>
        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Event Records
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearDatabase}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
            >
              Confirm Clear All
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
