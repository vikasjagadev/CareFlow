import { CheckCircle2, Sparkles, UserCheck } from 'lucide-react';
import { api } from '../api';
import type { Bay, DepartmentMetric, Patient } from '../types';

interface BayBoardProps {
  departments: DepartmentMetric[];
  bays: Bay[];
  patients: Patient[];
}

export function BayBoard({ departments, bays, patients }: BayBoardProps) {
  const patientMap = Object.fromEntries(patients.map((p) => [p.id, p]));

  async function handleToggleBay(bay: Bay) {
    if (bay.status === 'OCCUPIED') return;
    const nextStatus = bay.status === 'CLEANING' ? 'AVAILABLE' : bay.status === 'AVAILABLE' ? 'RESERVED' : 'AVAILABLE';
    await api.updateBayStatus(bay.id, nextStatus);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Live Bed & Bay Turnover Matrix</h2>
          <p className="text-xs text-slate-400">
            Click any <span className="text-amber-300">CLEANING</span> bay to mark it{' '}
            <span className="text-emerald-300">AVAILABLE</span> and immediately unlock capacity.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-emerald-300">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Available
          </span>
          <span className="flex items-center gap-1.5 text-cyan-300">
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> Occupied
          </span>
          <span className="flex items-center gap-1.5 text-amber-300">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Cleaning
          </span>
          <span className="flex items-center gap-1.5 text-violet-300">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-400" /> Reserved
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {departments.map((dept) => {
          const deptBays = bays.filter((b) => b.department_id === dept.id);
          return (
            <div key={dept.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-semibold text-cyan-300">
                    {dept.code}
                  </span>
                  <h3 className="text-sm font-semibold text-slate-100">{dept.name}</h3>
                </div>
                <span className="text-xs text-slate-400">
                  {dept.availableBays} open • {dept.cleaningBays} cleaning • {dept.occupiedBays} occupied
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {deptBays.map((bay) => {
                  const occupant = bay.patient_id ? patientMap[bay.patient_id] : null;
                  const styleByStatus = {
                    AVAILABLE: 'border-emerald-500/40 bg-emerald-950/25 hover:border-emerald-400 cursor-pointer',
                    OCCUPIED: 'border-cyan-500/40 bg-cyan-950/25',
                    CLEANING: 'border-amber-500/40 bg-amber-950/25 hover:border-amber-300 cursor-pointer',
                    RESERVED: 'border-violet-500/40 bg-violet-950/25 hover:border-violet-400 cursor-pointer',
                  }[bay.status];

                  return (
                    <button
                      key={bay.id}
                      type="button"
                      onClick={() => handleToggleBay(bay)}
                      disabled={bay.status === 'OCCUPIED'}
                      className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition ${styleByStatus}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-slate-100">{bay.id}</span>
                        <span className="text-[10px] font-medium text-slate-400">ESI ≥{bay.acuity_capable}</span>
                      </div>

                      {occupant ? (
                        <div className="mt-2">
                          <div className="flex items-center gap-1 text-xs font-medium text-cyan-200 truncate">
                            <UserCheck className="h-3 w-3 shrink-0" />
                            <span className="truncate">{occupant.name}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            ESI {occupant.esi_level} • {occupant.status.replaceAll('_', ' ')}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center gap-1 text-[11px] font-medium">
                          {bay.status === 'CLEANING' ? (
                            <span className="flex items-center gap-1 text-amber-300">
                              <Sparkles className="h-3 w-3" /> Mark Clean
                            </span>
                          ) : bay.status === 'AVAILABLE' ? (
                            <span className="flex items-center gap-1 text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> Ready
                            </span>
                          ) : (
                            <span className="text-violet-300">Reserved</span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
