import { useEffect, useState } from 'react';
import { Activity, ArrowRight, Sparkles, X } from 'lucide-react';
import { api } from '../api';
import type { RoutingPreview } from '../types';

interface IntakeModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const QUICK_PRESETS = [
  { label: 'Chest Pain (ESI 2)', name: 'Marcus Sterling', age: 62, complaint: 'Substernal chest pain and diaphoresis', esi: 2, hr: 112, bp: '154/92', spo2: 94 },
  { label: 'Minor Laceration (ESI 4)', name: 'Ava Patel', age: 27, complaint: '2cm hand laceration, bleeding controlled', esi: 4, hr: 78, bp: '118/74', spo2: 99 },
  { label: 'Pediatric Fever (ESI 3)', name: 'Leo Park', age: 7, complaint: 'High fever and earache x1 day', esi: 3, hr: 120, bp: '100/64', spo2: 98 },
];

export function IntakeModal({ open, onClose, onCreated }: IntakeModalProps) {
  const [name, setName] = useState('');
  const [age, setAge] = useState(38);
  const [complaint, setComplaint] = useState('');
  const [esi, setEsi] = useState(3);
  const [priorityTier, setPriorityTier] = useState<'emergency' | 'elderly_pregnant' | 'normal'>('normal');
  const [hr, setHr] = useState(86);
  const [bp, setBp] = useState('124/78');
  const [spo2, setSpo2] = useState(98);
  const [autoAssign, setAutoAssign] = useState(true);
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<RoutingPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      api
        .previewRouting({ chief_complaint: complaint, age: Number(age) || 35, esi_level: esi })
        .then(setPreview)
        .catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [open, complaint, age, esi]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !complaint.trim()) {
      setError('Patient name and chief complaint are required.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.createPatient({
        name: name.trim(),
        age: Number(age) || 35,
        chief_complaint: complaint.trim(),
        esi_level: esi,
        vitals: { hr, bp, spo2, temp: 37.0, rr: 16 },
        autoAssign,
        priority_tier: priorityTier,
        is_pregnant: priorityTier === 'elderly_pregnant',
        notes,
      });
      setName('');
      setComplaint('');
      setNotes('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to admit patient');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">Smart Triage & Auto-Routing Intake</h2>
              <p className="text-xs text-slate-400">CareFlow scores acuity and routes to the fastest appropriate bay</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">Quick Presets:</span>
            {QUICK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setName(preset.name);
                  setAge(preset.age);
                  setComplaint(preset.complaint);
                  setEsi(preset.esi);
                  setHr(preset.hr);
                  setBp(preset.bp);
                  setSpo2(preset.spo2);
                }}
                className="rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">Patient Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Jordan Vance"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Age</label>
              <input
                type="number"
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Chief Complaint</label>
            <input
              type="text"
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
              placeholder="e.g., Chest pain, ankle sprain, laceration, pediatric fever..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Priority Tier</label>
              <select
                value={priorityTier}
                onChange={(e) =>
                  setPriorityTier(e.target.value as 'emergency' | 'elderly_pregnant' | 'normal')
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="normal">Normal</option>
                <option value="elderly_pregnant">Elderly / Pregnant</option>
                <option value="emergency">Emergency</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">ESI Acuity (1–5)</label>
              <select
                value={esi}
                onChange={(e) => setEsi(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value={1}>ESI 1 — Resuscitation</option>
                <option value={2}>ESI 2 — Emergent</option>
                <option value={3}>ESI 3 — Urgent</option>
                <option value={4}>ESI 4 — Less Urgent</option>
                <option value={5}>ESI 5 — Non-Urgent</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">HR (bpm)</label>
              <input
                type="number"
                value={hr}
                onChange={(e) => setHr(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">BP (mmHg)</label>
              <input
                type="text"
                value={bp}
                onChange={(e) => setBp(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">SpO2 (%)</label>
              <input
                type="number"
                value={spo2}
                onChange={(e) => setSpo2(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {preview && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/25 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  <Sparkles className="h-4 w-4" />
                  CareFlow Routing Prediction
                </div>
                {preview.waitSavingsMins > 0 && (
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                    Saves ~{preview.waitSavingsMins}m vs Main ED
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-100">
                <span>{preview.recommendedDeptName}</span>
                <ArrowRight className="h-4 w-4 text-cyan-400" />
                <span className="font-mono text-cyan-300">
                  {preview.recommendedBayId ? `${preview.recommendedBayId} (Open)` : 'Department Queue'}
                </span>
                {preview.recommendedClinicianName && (
                  <span className="text-xs text-slate-400">• {preview.recommendedClinicianName}</span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-400">{preview.reason}</p>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={autoAssign}
                onChange={(e) => setAutoAssign(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950 accent-cyan-500"
              />
              Auto-assign recommended bay & clinician immediately
            </label>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-cyan-500 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
            >
              {submitting ? 'Routing...' : 'Admit & Route Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
