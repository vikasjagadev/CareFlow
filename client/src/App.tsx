import { useEffect, useMemo, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  BedDouble,
  Clock,
  HeartPulse,
  Lock,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken, type AuthUser } from './api';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AppointmentsForecastView } from './components/AppointmentsForecastView';
import { BayBoard } from './components/BayBoard';
import { BillingView } from './components/BillingView';
import { ConsentModal } from './components/ConsentModal';
import { DoctorScheduleView } from './components/DoctorScheduleView';
import { HospitalDiscoveryView } from './components/HospitalDiscoveryView';
import { IntakeModal } from './components/IntakeModal';
import { LoginModal } from './components/LoginModal';
import { WaitingRoomBoard } from './components/WaitingRoomBoard';
import type { HospitalSnapshot, Patient, PatientStatus, QueueOptimizeDecision } from './types';

type StatusFilter = 'ALL' | 'WAITING' | 'IN_CARE' | 'READY_DISCHARGE';

const ESI_STYLES: Record<number, string> = {
  1: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
  2: 'bg-orange-500/20 text-orange-300 border-orange-500/50',
  3: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
  4: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50',
  5: 'bg-slate-700/60 text-slate-300 border-slate-600',
};

const LOAD_STYLES: Record<string, string> = {
  CRITICAL: 'border-rose-500/40 bg-rose-950/20 text-rose-300',
  ELEVATED: 'border-amber-500/40 bg-amber-950/20 text-amber-300',
  OPTIMAL: 'border-emerald-500/30 bg-emerald-950/15 text-emerald-300',
};

export default function App() {
  const [snapshot, setSnapshot] = useState<HospitalSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reorderDecisions, setReorderDecisions] = useState<QueueOptimizeDecision[]>([]);

  function fetchInitialSnapshot() {
    setLoadError(null);
    api
      .getSnapshot()
      .then(setSnapshot)
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Unable to reach CareFlow server.'));
  }

  useEffect(() => {
    fetchInitialSnapshot();
    if (getStoredToken()) {
      api.me().then((r) => setUser(r.user)).catch(() => setStoredToken(null));
    }

    const socketUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '') || '/';
    const socket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 3,
    });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('snapshot', (data: HospitalSnapshot) => {
      setSnapshot(data);
      setConnected(true);
    });

    // Fallback polling when deployed on serverless (no persistent WebSockets)
    const poll = setInterval(() => {
      if (!socket.connected) {
        api.getSnapshot().then(setSnapshot).catch(() => {});
      }
    }, 15_000);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, []);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  const filteredPatients = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.patients.filter((p) => {
      if (deptFilter !== 'ALL' && p.department_id !== deptFilter) return false;
      if (statusFilter === 'WAITING' && !['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status)) return false;
      if (statusFilter === 'IN_CARE' && !['IN_TREATMENT', 'AWAITING_LABS'].includes(p.status)) return false;
      if (statusFilter === 'READY_DISCHARGE' && p.status !== 'READY_DISCHARGE') return false;
      return true;
    });
  }, [snapshot, deptFilter, statusFilter]);

  async function handleApplyRec(recId: string) {
    setBusyId(recId);
    try {
      const next = await api.applyRecommendation(recId);
      setSnapshot(next);
      notify('CareFlow load-balance applied — wait times updated.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssignOpenBay(patient: Patient) {
    setBusyId(patient.id);
    try {
      const next = await api.assignPatient(patient.id, { departmentId: patient.department_id });
      setSnapshot(next);
      notify(`Updated bay assignment for ${patient.name}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No open bay in current department.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusChange(patientId: string, status: PatientStatus) {
    setBusyId(patientId);
    try {
      const next = await api.updatePatientStatus(patientId, status);
      setSnapshot(next);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSurge() {
    const next = await api.simulateSurge();
    setSnapshot(next);
    notify('EMS Surge simulated: 3 patients arrived in Main ED.');
  }

  async function handleReset() {
    const next = await api.resetDemo();
    setSnapshot(next);
    setDeptFilter('ALL');
    setStatusFilter('ALL');
    notify('Hospital demo state reset.');
  }

  if (!snapshot) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-200">
        {loadError ? (
          <div role="alert" className="max-w-md rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-center">
            <p className="text-sm font-semibold text-rose-200">Connection Error</p>
            <p className="mt-1 text-xs text-slate-300">{loadError}</p>
            <button
              type="button"
              onClick={fetchInitialSnapshot}
              className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Retry Connection
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3" role="status" aria-live="polite">
            <Activity className="h-5 w-5 animate-pulse text-cyan-400" />
            <span className="text-sm font-medium">Connecting to CareFlow Command Center...</span>
          </div>
        )}
      </main>
    );
  }

  const { summary, departments, recommendations, events } = snapshot;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-teal-500 text-slate-950 shadow-lg shadow-cyan-500/20">
                <HeartPulse className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tracking-tight text-white">CareFlow</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      connected
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    <Radio className="h-2.5 w-2.5" />
                    {connected ? 'LIVE' : 'SYNC'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">Outpatient Clinic Pilot • CareFlow Metro</p>
              </div>
            </div>

            <nav className="hidden items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/80 p-1 md:flex">
              {(
                [
                  ['/', 'Command Center'],
                  ['/forecast', 'Appointments & Forecast'],
                  ['/discover', 'Discover Hospitals'],
                  ['/doctor', 'Doctor Schedule'],
                  ['/rooms', 'Exam Rooms'],
                  ['/waiting', 'Waiting Room'],
                  ['/admin', 'Admin & Tenants'],
                  ['/billing', 'SaaS & Billing'],
                ] as const
              ).map(([path, label]) => (
                <NavLink
                  key={path}
                  to={path}
                  end={path === '/'}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      isActive
                        ? 'bg-cyan-500/15 text-cyan-300 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`
                  }
                >
                  {label}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <button
                onClick={() => {
                  setStoredToken(null);
                  setUser(null);
                  notify('Signed out.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                title={user.email}
              >
                <LogOut className="h-3.5 w-3.5 text-cyan-400" />
                {user.role}
              </button>
            ) : (
              <button
                onClick={() => setLoginOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                <Lock className="h-3.5 w-3.5 text-cyan-400" />
                Sign In
              </button>
            )}
            <button
              onClick={handleSurge}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20"
            >
              <Zap className="h-3.5 w-3.5" />
              Simulate Surge
            </button>
            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              onClick={() => setIntakeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              <Plus className="h-4 w-4" />
              Smart Triage Intake
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 rounded-xl border border-cyan-500/40 bg-slate-900 px-4 py-2.5 text-xs font-medium text-cyan-200 shadow-xl"
        >
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Mobile Tab Switcher */}
        <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 md:hidden">
          {(
            [
              ['/', 'Command'],
              ['/forecast', 'Appts & Forecast'],
              ['/rooms', 'Rooms'],
              ['/waiting', 'Waiting'],
            ] as const
          ).map(([path, label]) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                `flex-1 rounded-lg py-1.5 text-center text-xs font-medium ${
                  isActive ? 'bg-cyan-500/15 text-cyan-300' : 'text-slate-400'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </div>

        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Crowding Index</span>
              <AlertTriangle
                className={`h-4 w-4 ${
                  summary.hospitalCrowdingIndex >= 65 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-white">{summary.hospitalCrowdingIndex}</span>
              <span className="text-xs text-slate-400">/ 100</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  summary.hospitalCrowdingIndex >= 70
                    ? 'bg-rose-500'
                    : summary.hospitalCrowdingIndex >= 50
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
                style={{ width: `${summary.hospitalCrowdingIndex}%` }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Avg Queue Wait</span>
              <Clock className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-white">{summary.avgWaitMins}</span>
              <span className="text-xs text-slate-400">mins</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Target &lt; 15m across all tracks</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Waiting / Active</span>
              <Users className="h-4 w-4 text-violet-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-white">{summary.waitingCount}</span>
              <span className="text-xs text-slate-400">/ {summary.activePatients} total</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Acuity-weighted priority queue</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Open / Cleaning Bays</span>
              <BedDouble className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-emerald-300">{summary.availableBays}</span>
              <span className="text-xs text-slate-400">
                open • <span className="text-amber-300">{summary.cleaningBays}</span> cleaning
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">{summary.totalBays} total monitored bays</p>
          </div>

          <div className="col-span-2 rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4 lg:col-span-1">
            <div className="flex items-center justify-between text-xs text-cyan-300">
              <span>Recoverable Wait</span>
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="font-mono text-2xl font-bold text-cyan-200">
                {summary.potentialWaitSavingsMins}
              </span>
              <span className="text-xs text-cyan-300/80">mins</span>
            </div>
            <p className="mt-1 text-[11px] text-cyan-300/80">
              {recommendations.length} flow optimizations ready
            </p>
          </div>
        </section>

        <Routes>
          <Route
            path="/forecast"
            element={
              <AppointmentsForecastView
                forecast={snapshot.forecast}
                appointments={snapshot.appointments}
                departments={departments}
                clinicians={snapshot.clinicians}
                hospitals={snapshot.hospitals}
                overbookingSuggestions={snapshot.overbookingSuggestions}
                onNotify={notify}
              />
            }
          />
          <Route
            path="/doctor"
            element={
              <DoctorScheduleView
                user={user}
                clinicians={snapshot.clinicians}
                appointments={snapshot.appointments}
                patients={snapshot.patients}
                onNotify={notify}
              />
            }
          />
          <Route
            path="/admin"
            element={
              <AdminConsoleView
                departments={departments}
                hospitals={snapshot.hospitals}
                predictionAccuracy={snapshot.predictionAccuracy}
                onNotify={notify}
              />
            }
          />
          <Route
            path="/discover"
            element={
              <HospitalDiscoveryView
                initialHospitals={snapshot.hospitals}
                onNotify={notify}
              />
            }
          />
          <Route
            path="/billing"
            element={<BillingView onNotify={notify} />}
          />
          <Route
            path="/rooms"
            element={
              <BayBoard departments={departments} bays={snapshot.bays} patients={snapshot.patients} />
            }
          />
          <Route
            path="/waiting"
            element={<WaitingRoomBoard patients={snapshot.patients} departments={departments} />}
          />
          <Route
            path="/"
            element={
              <>
            {/* CareFlow Load-Balancing Recommendations */}
            <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-cyan-400" />
                  <h2 className="text-sm font-semibold text-slate-100">
                    CareFlow Load-Balancing & Wait-Reduction Actions
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  One-click cross-department routing & bay turnover
                </span>
              </div>

              {recommendations.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 px-4 py-3 text-xs text-emerald-300">
                  All departments are balanced — no immediate rerouting needed.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {recommendations.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-cyan-300">
                            {rec.patientId} • {rec.patientName}
                          </span>
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                            -{rec.waitSavingsMins}m wait
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-200">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px]">
                            {rec.fromDeptCode}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-cyan-400" />
                          <span className="text-cyan-200">{rec.toDeptName}</span>
                          {rec.toBayId && (
                            <span className="font-mono text-[11px] text-slate-400">({rec.toBayId})</span>
                          )}
                        </div>
                        <p className="mt-1.5 text-xs text-slate-400">{rec.rationale}</p>
                      </div>
                      <button
                        onClick={() => handleApplyRec(rec.id)}
                        disabled={busyId === rec.id}
                        className="mt-3 w-full rounded-lg bg-cyan-500/15 py-1.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-50"
                      >
                        {busyId === rec.id ? 'Applying...' : 'Apply Flow Optimization'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Department Capacity Grid */}
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-200">Department Capacity & Crowding</h2>
                {deptFilter !== 'ALL' && (
                  <button
                    onClick={() => setDeptFilter('ALL')}
                    className="text-xs font-medium text-cyan-400 hover:underline"
                  >
                    Show All Departments
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                {departments.map((d) => {
                  const selected = deptFilter === d.id;
                  return (
                    <button
                      key={d.id}
                      onClick={() => setDeptFilter(selected ? 'ALL' : d.id)}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-cyan-400 bg-cyan-950/30 ring-1 ring-cyan-400/50'
                          : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-slate-200">{d.code}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            LOAD_STYLES[d.loadState]
                          }`}
                        >
                          {d.loadState}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate text-xs font-medium text-slate-300">{d.name}</div>
                      <div className="mt-2.5 flex items-baseline justify-between font-mono text-xs">
                        <span className="text-slate-200">{d.occupancyPct}% full</span>
                        <span className="text-cyan-300">~{d.estimatedWaitMins}m wait</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            d.occupancyPct >= 80
                              ? 'bg-rose-500'
                              : d.occupancyPct >= 60
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                          }`}
                          style={{ width: `${d.occupancyPct}%` }}
                        />
                      </div>
                      <div className="mt-2 flex justify-between text-[11px] text-slate-400">
                        <span>{d.availableBays} open</span>
                        <span>{d.queuedCount} queued</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Patient Queue + Handoff Feed */}
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              <div className="xl:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Acuity-Weighted Patient Flow ({filteredPatients.length})
                    </h2>
                    <button
                      onClick={async () => {
                        const res = await api.optimizeQueueFairness();
                        setSnapshot(res.snapshot);
                        setReorderDecisions(res.decisions);
                        notify(
                          res.reorderedCount > 0
                            ? `Fairness reorder applied to ${res.reorderedCount} waiting patient(s).`
                            : 'Queue is already balanced for priority and fairness.'
                        );
                      }}
                      className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 transition hover:bg-cyan-500/20"
                    >
                      Optimize Queue (Fairness)
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['ALL', 'All Active'],
                        ['WAITING', 'Waiting'],
                        ['IN_CARE', 'In Care'],
                        ['READY_DISCHARGE', 'Ready Discharge'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setStatusFilter(key)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                          statusFilter === key
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-slate-800/70 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {reorderDecisions.length > 0 && (
                  <div className="mb-3 space-y-1.5 rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs">
                    <div className="font-semibold text-cyan-200">Queue Reorder Explanations</div>
                    {reorderDecisions.map((d) => (
                      <div key={d.patientId} className="text-[11px] text-slate-300">
                        <span className="font-mono font-semibold text-cyan-300">{d.patientName}</span>{' '}
                        (#{d.previousRank} → #{d.newRank}): {d.reason}
                      </div>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                        <th className="pb-2.5 pr-3">ESI</th>
                        <th className="pb-2.5 pr-3">Patient & Complaint</th>
                        <th className="pb-2.5 pr-3">Vitals</th>
                        <th className="pb-2.5 pr-3">Track / Bay</th>
                        <th className="pb-2.5 pr-3">Wait</th>
                        <th className="pb-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredPatients.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-xs text-slate-300">
                            No patients match the current department or status filter.
                          </td>
                        </tr>
                      ) : (
                        filteredPatients.map((p) => {
                        const isWaiting = ['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status);
                        return (
                          <tr key={p.id} className="hover:bg-slate-800/30">
                            <td className="py-3 pr-3 align-top">
                              <span
                                className={`inline-block rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${
                                  ESI_STYLES[p.esi_level]
                                }`}
                              >
                                ESI {p.esi_level}
                              </span>
                            </td>
                            <td className="py-3 pr-3 align-top">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-100">{p.name}</span>
                                <span className="font-mono text-[11px] text-slate-400">
                                  {p.id} • {p.age}y
                                </span>
                              </div>
                              <p className="mt-0.5 text-slate-300">{p.chief_complaint}</p>
                              {p.routing_reason && (
                                <p className="mt-0.5 text-[11px] text-slate-500">{p.routing_reason}</p>
                              )}
                            </td>
                            <td className="py-3 pr-3 align-top font-mono text-[11px] text-slate-300">
                              <div>HR {p.vitals.hr}</div>
                              <div>BP {p.vitals.bp}</div>
                              <div className={p.vitals.spo2 < 94 ? 'text-rose-400 font-semibold' : ''}>
                                SpO2 {p.vitals.spo2}%
                              </div>
                            </td>
                            <td className="py-3 pr-3 align-top">
                              <div className="font-mono font-semibold text-cyan-300">
                                {p.bay_id || `${p.department_id.toUpperCase()} Queue`}
                              </div>
                              <span className="mt-0.5 inline-block rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                                {p.status.replaceAll('_', ' ')}
                              </span>
                            </td>
                            <td className="py-3 pr-3 align-top font-mono">
                              <span
                                className={
                                  isWaiting && p.waitMins >= 25
                                    ? 'font-semibold text-amber-300'
                                    : 'text-slate-300'
                                }
                              >
                                {p.waitMins}m
                              </span>
                            </td>
                            <td className="py-3 text-right align-top">
                              <div className="flex justify-end gap-1.5">
                                {isWaiting && (
                                  <>
                                    <button
                                      onClick={async () => {
                                        await api.reorderPatientPriority(p.id, 150);
                                        notify(`Moved ${p.name} up in the live queue.`);
                                      }}
                                      className="inline-flex items-center gap-0.5 rounded border border-slate-700 px-1.5 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                                      title="Move up in queue (Receptionist)"
                                    >
                                      <ArrowUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      onClick={() => handleAssignOpenBay(p)}
                                      disabled={busyId === p.id}
                                      className="rounded bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/30"
                                    >
                                      Assign Bay
                                    </button>
                                  </>
                                )}
                                {p.status === 'IN_TREATMENT' && (
                                  <button
                                    onClick={() => handleStatusChange(p.id, 'READY_DISCHARGE')}
                                    disabled={busyId === p.id}
                                    className="rounded bg-violet-500/15 px-2 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/30"
                                  >
                                    Ready DC
                                  </button>
                                )}
                                {p.status !== 'DISCHARGED' && (
                                  <button
                                    onClick={() => handleStatusChange(p.id, 'DISCHARGED')}
                                    disabled={busyId === p.id}
                                    className="rounded bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30"
                                  >
                                    Discharge
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Live Handoff & Coordination Feed */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <h2 className="mb-3 text-sm font-semibold text-slate-100">Live Handoff & Flow Feed</h2>
                <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
                  {events.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                        <span>{ev.event_type.replaceAll('_', ' ')}</span>
                        <span className="font-mono text-slate-500">
                          {new Date(ev.created_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-200">{ev.summary}</p>
                      <div className="mt-1 text-[10px] text-slate-500">Actor: {ev.actor}</div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
              </>
            }
          />
        </Routes>
      </main>

      <IntakeModal
        open={intakeOpen}
        onClose={() => setIntakeOpen(false)}
        onCreated={() => notify('Patient triaged and routed by CareFlow.')}
      />

      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          notify(`Signed in as ${u.name}`);
        }}
      />

      <ConsentModal />
    </div>
  );
}
