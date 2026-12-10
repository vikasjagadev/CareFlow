import { useState } from 'react';
import { CheckCircle2, Clock, PlayCircle, Stethoscope } from 'lucide-react';
import { api, type AuthUser } from '../api';
import type { Appointment, Clinician, Patient } from '../types';

interface Props {
  user: AuthUser | null;
  clinicians: Clinician[];
  appointments: Appointment[];
  patients: Patient[];
  onNotify: (msg: string) => void;
}

export function DoctorScheduleView({ user, clinicians, appointments, patients, onNotify }: Props) {
  const [selectedClinicianId, setSelectedClinicianId] = useState(
    user?.clinicianId || clinicians[0]?.id || 'cl-5'
  );

  const activeClinician = clinicians.find((c) => c.id === selectedClinicianId) || clinicians[0];
  const myAppointments = appointments.filter((a) => a.clinician_id === selectedClinicianId);
  const myPatients = patients.filter((p) => p.clinician_id === selectedClinicianId);

  async function handleApptStatus(appt: Appointment, status: 'in-consult' | 'completed') {
    await api.updateAppointment(appt.id, { status });
    onNotify(`Consultation ${status} for ${appt.patient_name}.`);
  }

  async function handlePatientStatus(patient: Patient, status: 'IN_TREATMENT' | 'DISCHARGED') {
    await api.updatePatientStatus(patient.id, status);
    onNotify(
      status === 'IN_TREATMENT'
        ? `Consultation started for ${patient.name}.`
        : `Consultation completed & checked out for ${patient.name}.`
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
            <Stethoscope className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Doctor Schedule & Consultations</h2>
            <p className="text-xs text-slate-400">
              {activeClinician ? `${activeClinician.name} • ${activeClinician.role}` : 'Select clinician'}
            </p>
          </div>
        </div>
        <select
          value={selectedClinicianId}
          onChange={(e) => setSelectedClinicianId(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          {clinicians.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.department_id.toUpperCase()})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            My Scheduled Appointments ({myAppointments.length})
          </h3>
          {myAppointments.length === 0 ? (
            <p className="text-xs text-slate-400">No upcoming appointments assigned to this clinician.</p>
          ) : (
            <div className="space-y-2.5">
              {myAppointments.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-cyan-300">{a.id}</span>
                      <span className="font-semibold text-slate-100">{a.patient_name}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {a.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-300">{a.reason}</p>
                    <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3 text-cyan-400" />
                      {new Date(a.scheduled_for).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    {a.status !== 'in-consult' && a.status !== 'completed' && (
                      <button
                        onClick={() => handleApptStatus(a, 'in-consult')}
                        className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/30"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Start
                      </button>
                    )}
                    {a.status !== 'completed' && (
                      <button
                        onClick={() => handleApptStatus(a, 'completed')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-100">
            My Active Room Consultations ({myPatients.length})
          </h3>
          {myPatients.length === 0 ? (
            <p className="text-xs text-slate-400">No patients currently in exam rooms for this clinician.</p>
          ) : (
            <div className="space-y-2.5">
              {myPatients.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-cyan-300">{p.bay_id || p.id}</span>
                      <span className="font-semibold text-slate-100">{p.name}</span>
                    </div>
                    <p className="mt-0.5 text-slate-300">{p.chief_complaint}</p>
                    <span className="mt-1 inline-block text-[11px] text-slate-400">
                      Status: {p.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    {p.status !== 'IN_TREATMENT' && (
                      <button
                        onClick={() => handlePatientStatus(p, 'IN_TREATMENT')}
                        className="rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/30"
                      >
                        Start Consult
                      </button>
                    )}
                    <button
                      onClick={() => handlePatientStatus(p, 'DISCHARGED')}
                      className="rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                    >
                      Complete & Checkout
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
