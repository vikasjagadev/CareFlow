import { useState } from 'react';
import { Activity, Building2, PlusCircle, Settings2 } from 'lucide-react';
import { api } from '../api';
import type { DepartmentMetric, HospitalNode, PredictionAccuracy } from '../types';

interface Props {
  departments: DepartmentMetric[];
  hospitals: HospitalNode[];
  predictionAccuracy?: PredictionAccuracy;
  onNotify: (msg: string) => void;
}

export function AdminConsoleView({ departments, hospitals, predictionAccuracy, onNotify }: Props) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [distanceKm, setDistanceKm] = useState(4.2);
  const [avgWait, setAvgWait] = useState(11);
  const [openSlots, setOpenSlots] = useState(18);
  const [specialtiesText, setSpecialtiesText] = useState('Primary Care, Cardiology, Diagnostics');
  const [submitting, setSubmitting] = useState(false);

  async function handleDeptChange(
    deptId: string,
    payload: { avg_turnover_mins?: number; diversion_status?: 'OPEN' | 'CAUTION' | 'DIVERT' }
  ) {
    await api.updateDepartmentSettings(deptId, payload);
    onNotify(`Updated clinic settings for ${deptId.toUpperCase()}.`);
  }

  async function handleOnboard(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      const specialties = specialtiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.onboardHospital({
        name: name.trim(),
        address: address.trim(),
        distance_km: Number(distanceKm) || 4.0,
        avg_wait_mins: Number(avgWait) || 10,
        open_slots_today: Number(openSlots) || 15,
        occupancy_pct: 42,
        specialties: specialties.length > 0 ? specialties : ['Primary Care'],
      });
      setName('');
      setAddress('');
      onNotify('New partner hospital onboarded to CareFlow multi-tenant network.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {predictionAccuracy && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyan-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Predictive Wait-Time Accuracy (MAE)
                </h2>
                <p className="text-xs text-slate-400">
                  Predicted vs. actual wait time across {predictionAccuracy.sampleCount} completed encounters
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-semibold text-cyan-300">
                MAE: {predictionAccuracy.maeMins} min
              </span>
              <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-semibold text-emerald-300">
                Within ±5m: {predictionAccuracy.withinRangePct}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {predictionAccuracy.recentComparisons.map((c) => (
              <div
                key={c.patientId}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
              >
                <div className="font-mono font-semibold text-cyan-300">{c.patientId}</div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Pred: <span className="font-mono text-slate-200">{c.predictedMins}m</span> • Act:{' '}
                  <span className="font-mono text-slate-200">{c.actualMins}m</span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-emerald-300">
                  Error: {c.absErrorMins}m
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Hospital Admin: Clinic Settings */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Hospital Admin — Clinic Settings</h2>
            <p className="text-xs text-slate-400">Configure outpatient department diversion & target consult times</p>
          </div>
        </div>

        <div className="space-y-2.5">
          {departments.map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
            >
              <div>
                <div className="font-semibold text-slate-100">
                  {d.name} <span className="font-mono text-cyan-400">({d.code})</span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {d.totalBays} rooms • {d.occupancyPct}% occupied
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-slate-400">
                  Turnover (m):
                  <input
                    type="number"
                    min={5}
                    max={90}
                    defaultValue={d.avg_turnover_mins}
                    onBlur={(e) => handleDeptChange(d.id, { avg_turnover_mins: Number(e.target.value) })}
                    className="ml-1.5 w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-100"
                  />
                </label>
                <select
                  value={d.diversion_status}
                  onChange={(e) =>
                    handleDeptChange(d.id, {
                      diversion_status: e.target.value as 'OPEN' | 'CAUTION' | 'DIVERT',
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-cyan-300"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="CAUTION">CAUTION</option>
                  <option value="DIVERT">DIVERT</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Super Admin: Multi-Tenant Hospital Onboarding */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Building2 className="h-4 w-4 text-emerald-400" />
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Super Admin — Multi-Tenant Hospital Onboarding
            </h2>
            <p className="text-xs text-slate-400">
              {hospitals.length} facilities active on the CareFlow network
            </p>
          </div>
        </div>

        <form onSubmit={handleOnboard} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Hospital / Clinic Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Northgate Outpatient Pavilion"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Address / Campus</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g., 420 Health Blvd, Suite 200"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Distance (km)</label>
              <input
                type="number"
                step="0.1"
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Avg Wait (m)</label>
              <input
                type="number"
                value={avgWait}
                onChange={(e) => setAvgWait(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Open Slots</label>
              <input
                type="number"
                value={openSlots}
                onChange={(e) => setOpenSlots(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Specialties (comma-separated)</label>
            <input
              type="text"
              value={specialtiesText}
              onChange={(e) => setSpecialtiesText(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <PlusCircle className="h-4 w-4" />
            {submitting ? 'Onboarding...' : 'Onboard Hospital Tenant'}
          </button>
        </form>
      </section>
      </div>
    </div>
  );
}
