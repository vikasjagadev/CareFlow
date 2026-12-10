import { useEffect, useState } from 'react';
import { Building2, Calendar, CheckCircle2, Clock, MapPin, Stethoscope, TrendingUp, UserPlus, XCircle } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import type {
  Appointment,
  AppointmentSlot,
  ArrivalForecast,
  Clinician,
  DepartmentMetric,
  HospitalNode,
  OverbookingSuggestion,
} from '../types';

interface Props {
  forecast: ArrivalForecast;
  appointments: Appointment[];
  departments: DepartmentMetric[];
  clinicians: Clinician[];
  hospitals: HospitalNode[];
  overbookingSuggestions?: OverbookingSuggestion[];
  onNotify: (msg: string) => void;
}

export function AppointmentsForecastView({
  forecast,
  appointments,
  departments,
  clinicians,
  hospitals,
  overbookingSuggestions = [],
  onNotify,
}: Props) {
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [apptViewMode, setApptViewMode] = useState<'list' | 'calendar'>('list');
  const [slots, setSlots] = useState<AppointmentSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);
  const [patientName, setPatientName] = useState('');
  const [age, setAge] = useState(34);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);

  useEffect(() => {
    api
      .getAppointmentSlots(deptFilter)
      .then((res) => {
        setSlots(res.slots);
        setSelectedSlot(res.slots[0] || null);
      })
      .catch(() => {});
  }, [deptFilter, appointments.length]);

  const deptById = Object.fromEntries(departments.map((d) => [d.id, d]));
  const clinicianById = Object.fromEntries(clinicians.map((c) => [c.id, c]));

  async function handleBook(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSlot || !patientName.trim() || !reason.trim()) return;
    setBooking(true);
    try {
      await api.createAppointment({
        patient_name: patientName.trim(),
        age: Number(age) || 35,
        reason: reason.trim(),
        department_id: selectedSlot.departmentId,
        clinician_id: selectedSlot.clinicianId,
        scheduled_for: selectedSlot.scheduledFor,
        estimated_wait_mins: selectedSlot.estimatedWaitMins,
      });
      setPatientName('');
      setReason('');
      onNotify(`Booked ${selectedSlot.departmentCode} appointment with ${selectedSlot.clinicianName}.`);
    } finally {
      setBooking(false);
    }
  }

  async function handleCheckIn(id: string, name: string) {
    await api.checkInAppointment(id);
    onNotify(`${name} checked in and routed into CareFlow live queue.`);
  }

  async function handleReassignClinician(clinicianId: string, newDeptId: string) {
    await api.updateClinician(clinicianId, { department_id: newDeptId });
    onNotify('Clinician resource allocation updated.');
  }

  return (
    <div className="space-y-5">
      {/* 8-Hour Arrival Prediction & Resource Forecast */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                8-Hour Patient Arrival Prediction vs. Capacity
              </h2>
            </div>
            {forecast.peakHour && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                Peak Window: {forecast.peakHour.hourLabel} ({forecast.peakHour.totalPredicted} arrivals)
              </span>
            )}
          </div>

          <div className="h-56 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={forecast.hourlyForecast} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="hourLabel" tick={{ fill: '#94a3b8', fontSize: 11 }} stroke="#334155" />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} stroke="#334155" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                    color: '#f1f5f9',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', color: '#94a3b8' }} />
                <Bar dataKey="predictedWalkIns" name="Predicted Walk-Ins" stackId="a" fill="#22d3ee" radius={[0, 0, 0, 0]} />
                <Bar dataKey="scheduledArrivals" name="Scheduled Appts" stackId="a" fill="#818cf8" radius={[4, 4, 0, 0]} />
                <Line
                  type="monotone"
                  dataKey="capacity"
                  name="Hourly Capacity"
                  stroke="#34d399"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Resource Allocation Recommendations & Clinician Roster */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Stethoscope className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Staff & Resource Allocation</h2>
          </div>

          {forecast.resourceActions.length > 0 && (
            <div className="mb-3 space-y-2">
              {forecast.resourceActions.map((act) => (
                <div
                  key={act.id}
                  className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5 text-xs"
                >
                  <div className="font-semibold text-amber-200">{act.title}</div>
                  <p className="mt-0.5 text-[11px] text-slate-300">{act.detail}</p>
                </div>
              ))}
            </div>
          )}

          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {clinicians.map((cl) => (
              <div
                key={cl.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-200">{cl.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {cl.role} • Load {cl.currentLoad}/{cl.max_load}
                  </div>
                </div>
                <select
                  value={cl.department_id}
                  onChange={(e) => handleReassignClinician(cl.id, e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-cyan-300 focus:border-cyan-500 focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Smart Appointment Finder & Upcoming Appointments */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Slot Finder & Booking */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-slate-100">Smart Appointment Slot Finder</h2>
            </div>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">All Departments (Fastest First)</option>
              {departments
                .filter((d) => d.id !== 'trauma')
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {slots.map((slot) => {
              const active = selectedSlot?.slotId === slot.slotId;
              return (
                <button
                  key={slot.slotId}
                  type="button"
                  onClick={() => setSelectedSlot(slot)}
                  className={`rounded-lg border p-2.5 text-left transition ${
                    active
                      ? 'border-cyan-400 bg-cyan-950/30'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-cyan-300">
                      {new Date(slot.scheduledFor).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      {slot.isRecommendedLowestWait ? '★ Lowest Wait ' : ''}~{slot.estimatedWaitMins}m
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-200">{slot.departmentName}</div>
                  <div className="text-[11px] text-slate-400">{slot.clinicianName}</div>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleBook} className="mt-4 space-y-3 border-t border-slate-800 pt-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Patient name"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <input
                type="number"
                min={0}
                max={120}
                value={age}
                onChange={(e) => setAge(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Visit reason (e.g., Follow-up ECG, sprain check)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={booking || !selectedSlot}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {booking ? 'Booking...' : 'Book Slot'}
              </button>
            </div>
          </form>
        </div>

        {/* Scheduled Appointments Queue / Staff Calendar */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Upcoming Appointments ({appointments.filter((a) => a.status === 'booked').length} Booked)
            </h2>
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setApptViewMode('list')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  apptViewMode === 'list' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                }`}
              >
                Queue List
              </button>
              <button
                type="button"
                onClick={() => setApptViewMode('calendar')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  apptViewMode === 'calendar' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                }`}
              >
                Staff Calendar
              </button>
            </div>
          </div>

          {apptViewMode === 'calendar' ? (
            <div className="max-h-[360px] space-y-2.5 overflow-y-auto pr-1">
              {clinicians.map((cl) => {
                const clAppts = appointments.filter((a) => a.clinician_id === cl.id);
                return (
                  <div
                    key={cl.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-semibold text-slate-100">{cl.name}</span>
                        <span className="ml-2 text-[11px] text-slate-400">
                          {cl.specialty || cl.role} • {cl.working_hours || '08:00-17:00'}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-cyan-300">
                        {clAppts.length} appts
                      </span>
                    </div>
                    {clAppts.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {clAppts.map((a) => (
                          <span
                            key={a.id}
                            className="rounded border border-cyan-500/30 bg-cyan-950/30 px-2 py-1 text-[11px] text-cyan-200"
                          >
                            {new Date(a.scheduled_for).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            • {a.patient_name} ({a.status})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="max-h-[360px] space-y-2.5 overflow-y-auto pr-1">
            {appointments.map((appt) => {
              const dept = deptById[appt.department_id];
              const cl = appt.clinician_id ? clinicianById[appt.clinician_id] : null;
              return (
                <div
                  key={appt.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-cyan-300">{appt.id}</span>
                      <span className="font-semibold text-slate-100">{appt.patient_name}</span>
                      <span className="text-slate-400">({appt.age}y)</span>
                    </div>
                    <p className="mt-0.5 text-slate-300">{appt.reason}</p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="flex items-center gap-1 text-slate-300">
                        <Clock className="h-3 w-3 text-cyan-400" />
                        {new Date(appt.scheduled_for).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span>• {dept?.name || appt.department_id}</span>
                      {cl && <span>• {cl.name}</span>}
                      {appt.noShowPrediction && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            appt.noShowPrediction.riskLevel === 'high'
                              ? 'bg-rose-500/15 text-rose-300'
                              : appt.noShowPrediction.riskLevel === 'medium'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                          title={appt.noShowPrediction.factors.join(', ')}
                        >
                          {appt.noShowPrediction.probabilityPct}% no-show risk
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {appt.status === 'booked' ? (
                      <>
                        <button
                          onClick={() => handleCheckIn(appt.id, appt.patient_name)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Check In
                        </button>
                        <button
                          onClick={async () => {
                            const nextTime = new Date(new Date(appt.scheduled_for).getTime() + 30 * 60_000).toISOString();
                            await api.updateAppointment(appt.id, { scheduled_for: nextTime });
                            onNotify(`Rescheduled ${appt.id} (+30m).`);
                          }}
                          className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                          title="Reschedule +30 mins"
                        >
                          +30m
                        </button>
                        <button
                          onClick={() => api.cancelAppointment(appt.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                          title="Cancel appointment"
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </>
                    ) : (
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        {appt.status}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      </section>

      {overbookingSuggestions.length > 0 && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-4">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            Controlled Overbooking Suggestions (No-Show Mitigation)
          </h2>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {overbookingSuggestions.map((ob) => (
              <div
                key={ob.id}
                className="rounded-lg border border-amber-500/30 bg-slate-950/60 p-3 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-amber-200">
                  <span>{ob.departmentName}</span>
                  <span className="font-mono text-[11px]">+{ob.recommendedOverbookSlots} standby slot</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-300">{ob.rationale}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Multi-Hospital Availability Discovery */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Multi-Hospital Availability Discovery (Synthetic Network)
              </h2>
              <p className="text-xs text-slate-400">
                Compare live predicted wait times and open outpatient slots across partner clinics
              </p>
            </div>
          </div>
          <select
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="ALL">All Specialties</option>
            <option value="Primary Care">Primary Care</option>
            <option value="Cardiology">Cardiology</option>
            <option value="Pediatrics">Pediatrics</option>
            <option value="Diagnostics">Diagnostics</option>
            <option value="Urgent Walk-In">Urgent Walk-In</option>
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {hospitals
            .filter((h) => specialtyFilter === 'ALL' || h.specialties.includes(specialtyFilter))
            .map((h) => (
              <div
                key={h.id}
                className={`flex flex-col justify-between rounded-xl border p-3.5 ${
                  h.is_pilot
                    ? 'border-cyan-500/40 bg-cyan-950/20'
                    : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{h.name}</span>
                    {h.is_pilot && (
                      <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                        PILOT
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                    <MapPin className="h-3 w-3 text-slate-500" />
                    <span>{h.distance_km === 0 ? 'On-site' : `${h.distance_km} km away`}</span>
                    <span>• {h.occupancy_pct}% full</span>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between font-mono text-xs">
                    <span className="text-emerald-300 font-semibold">~{h.avg_wait_mins}m pred. wait</span>
                    <span className="text-cyan-300">{h.open_slots_today} slots open</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {h.specialties.map((sp) => (
                      <span
                        key={sp}
                        className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] text-slate-300"
                      >
                        {sp}
                      </span>
                    ))}
                  </div>
                </div>
                {!h.is_pilot && (
                  <button
                    type="button"
                    onClick={() =>
                      onNotify(`Referral link prepared for ${h.name} (~${h.avg_wait_mins}m wait, ${h.open_slots_today} slots).`)
                    }
                    className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/50 hover:text-cyan-300"
                  >
                    Route / Refer Outpatient
                  </button>
                )}
              </div>
            ))}
        </div>
      </section>
    </div>
  );
}
