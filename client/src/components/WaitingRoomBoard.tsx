import { useState } from 'react';
import { Clock, Monitor, Search, ShieldCheck } from 'lucide-react';
import type { DepartmentMetric, Patient } from '../types';

interface WaitingRoomBoardProps {
  patients: Patient[];
  departments: DepartmentMetric[];
}

function anonymizeName(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return `${parts[0][0]}.`;
  return `${parts[0][0]}. ${parts[parts.length - 1][0]}.`;
}

const TIER_BADGE: Record<string, { label: string; style: string }> = {
  emergency: { label: 'EMERGENCY', style: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  elderly_pregnant: {
    label: 'ELDERLY / PREGNANT',
    style: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  normal: { label: 'STANDARD', style: 'bg-slate-800 text-slate-300 border-slate-700' },
};

export function WaitingRoomBoard({ patients, departments }: WaitingRoomBoardProps) {
  const deptById = Object.fromEntries(departments.map((d) => [d.id, d]));
  const queued = patients.filter((p) => ['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status));
  const inCare = patients.filter((p) => !['WAITING_TRIAGE', 'WAITING_BAY', 'DISCHARGED'].includes(p.status));

  const [lookupId, setLookupId] = useState(queued[0]?.id || '');

  const normalizedQuery = lookupId.trim().toUpperCase();
  const matchedIdx = queued.findIndex((p) => p.id.toUpperCase() === normalizedQuery);
  const matchedPatient = matchedIdx !== -1 ? queued[matchedIdx] : null;
  const matchedInCare = !matchedPatient
    ? inCare.find((p) => p.id.toUpperCase() === normalizedQuery)
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
            <Monitor className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Patient Waiting Room Transparency Display</h2>
            <p className="text-xs text-slate-400">
              Live Socket.IO queue ordered by priority (Emergency &gt; Elderly/Pregnant &gt; Normal)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
          Priority Queue Active
        </div>
      </div>

      {/* Patient-facing "Your Position and Estimated Wait" Screen */}
      <section className="rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-950/30 via-slate-900 to-slate-950 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-cyan-200">
              Your Queue Position &amp; Estimated Wait
            </h3>
            <p className="text-xs text-slate-400">
              Enter your check-in ticket ID (e.g., {queued[0]?.id || 'CF-4809'}) or tap a row below
            </p>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder="Ticket ID (e.g. CF-4809)"
              className="rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>
        </div>

        {matchedPatient ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="text-[11px] text-slate-400">Your Position</div>
              <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">
                #{matchedIdx + 1} <span className="text-xs font-normal text-slate-400">of {queued.length}</span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="text-[11px] text-slate-300">Estimated Wait</div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-300">
                {matchedPatient.waitPrediction
                  ? `${matchedPatient.waitPrediction.minMins} to ${matchedPatient.waitPrediction.maxMins} minutes`
                  : `About ${Math.max(4, deptById[matchedPatient.department_id]?.estimatedWaitMins ?? matchedPatient.predicted_wait_mins)} minutes`}
              </div>
              {matchedPatient.waitPrediction && (
                <div className="mt-0.5 text-[11px] text-slate-300">
                  {matchedPatient.waitPrediction.confidence === 'high'
                    ? 'High certainty — steady clinic flow'
                    : matchedPatient.waitPrediction.confidence === 'medium'
                    ? 'Moderate certainty — may shift slightly'
                    : 'Variable — higher clinic demand right now'}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="text-[11px] text-slate-400">Priority Level</div>
              <div className="mt-1.5">
                <span
                  className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${
                    TIER_BADGE[matchedPatient.priorityTier || 'normal'].style
                  }`}
                >
                  {TIER_BADGE[matchedPatient.priorityTier || 'normal'].label}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="text-[11px] text-slate-400">Assigned Clinic Track</div>
              <div className="mt-1 text-sm font-semibold text-slate-100">
                {deptById[matchedPatient.department_id]?.name || matchedPatient.department_id}
              </div>
            </div>
          </div>
        ) : matchedInCare ? (
          <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4 text-sm text-emerald-200">
            Ticket <span className="font-mono font-bold">{matchedInCare.id}</span> — You are currently being seen in{' '}
            <span className="font-mono font-bold">{matchedInCare.bay_id || matchedInCare.department_id.toUpperCase()}</span>.
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-400">
            No active waiting ticket matches &ldquo;{lookupId}&rdquo;.
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-300">
            Waiting for Exam Room ({queued.length})
          </h3>
          {queued.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
              All checked-in patients are currently assigned to exam rooms.
            </div>
          ) : (
            <div className="space-y-2.5">
              {queued.map((p, idx) => {
                const dept = deptById[p.department_id];
                const estRemaining = Math.max(4, dept ? dept.estimatedWaitMins : p.predicted_wait_mins);
                const tier = TIER_BADGE[p.priorityTier || 'normal'];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setLookupId(p.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-left transition hover:border-cyan-500/40"
                  >
                    <div className="flex items-center gap-4">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 font-mono text-xs font-bold text-slate-300">
                        #{idx + 1}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-cyan-300">{p.id}</span>
                          <span className="text-sm font-medium text-slate-200">({anonymizeName(p.name)})</span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tier.style}`}>
                            {tier.label}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          Assigned Track: <span className="text-slate-200">{dept?.name || p.department_id}</span>
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="flex items-center justify-end gap-1.5 font-mono text-sm font-semibold text-amber-300">
                        <Clock className="h-4 w-4" />~{estRemaining} min
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {p.status === 'WAITING_TRIAGE' ? 'Awaiting Triage' : 'Awaiting Open Room'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-300">
            Recently Called to Room ({inCare.length})
          </h3>
          <div className="space-y-2">
            {inCare.slice(0, 8).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-emerald-300">{p.id}</span>
                  <span className="ml-2 text-xs text-slate-300">({anonymizeName(p.name)})</span>
                </div>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-medium text-emerald-300">
                  {p.bay_id || p.department_id.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
