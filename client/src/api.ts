import type {
  AppointmentSlot,
  BillingSummary,
  HospitalNode,
  HospitalSnapshot,
  PatientStatus,
  QueueOptimizeDecision,
  RoutingPreview,
} from './types';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'PATIENT' | 'RECEPTIONIST' | 'DOCTOR' | 'HOSPITAL_ADMIN' | 'SUPER_ADMIN' | 'COORDINATOR' | 'CLINICIAN';
  departmentId?: string | null;
  clinicianId?: string | null;
}

const TOKEN_KEY = 'careflow_jwt';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${url}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  getSnapshot: () => request<HospitalSnapshot>('/api/snapshot'),

  previewRouting: (payload: { chief_complaint: string; age: number; esi_level: number }) =>
    request<RoutingPreview>('/api/routing/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createPatient: (payload: {
    name: string;
    age: number;
    chief_complaint: string;
    esi_level: number;
    vitals: { hr: number; bp: string; spo2: number; temp: number; rr: number };
    autoAssign: boolean;
    priority_tier?: 'emergency' | 'elderly_pregnant' | 'normal';
    is_pregnant?: boolean;
    notes: string;
  }) =>
    request<{ id: string; recommendation: RoutingPreview; snapshot: HospitalSnapshot }>('/api/patients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  assignPatient: (patientId: string, payload: { departmentId?: string; bayId?: string; clinicianId?: string }) =>
    request<HospitalSnapshot>(`/api/patients/${patientId}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePatientStatus: (patientId: string, status: PatientStatus) =>
    request<HospitalSnapshot>(`/api/patients/${patientId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  applyRecommendation: (recId: string) =>
    request<HospitalSnapshot>(`/api/recommendations/${recId}/apply`, {
      method: 'POST',
    }),

  updateBayStatus: (bayId: string, status: 'AVAILABLE' | 'CLEANING' | 'RESERVED') =>
    request<HospitalSnapshot>(`/api/bays/${bayId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  simulateSurge: () =>
    request<HospitalSnapshot>('/api/simulate/surge', {
      method: 'POST',
    }),

  resetDemo: () =>
    request<HospitalSnapshot>('/api/reset', {
      method: 'POST',
    }),

  getAppointmentSlots: (departmentId = 'ALL') =>
    request<{ slots: AppointmentSlot[] }>(`/api/appointments/slots?departmentId=${encodeURIComponent(departmentId)}`),

  createAppointment: (payload: {
    patient_name: string;
    age: number;
    reason: string;
    department_id: string;
    clinician_id: string | null;
    scheduled_for: string;
    estimated_wait_mins: number;
  }) =>
    request<{ id: string; snapshot: HospitalSnapshot }>('/api/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkInAppointment: (appointmentId: string) =>
    request<HospitalSnapshot>(`/api/appointments/${appointmentId}/checkin`, {
      method: 'POST',
    }),

  cancelAppointment: (appointmentId: string) =>
    request<HospitalSnapshot>(`/api/appointments/${appointmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    }),

  updateAppointment: (
    appointmentId: string,
    payload: {
      status?: 'booked' | 'checked-in' | 'in-consult' | 'completed' | 'no-show' | 'cancelled';
      scheduled_for?: string;
      clinician_id?: string | null;
      department_id?: string;
    }
  ) =>
    request<HospitalSnapshot>(`/api/appointments/${appointmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  reorderPatientPriority: (patientId: string, delta: number) =>
    request<HospitalSnapshot>(`/api/patients/${patientId}/priority`, {
      method: 'PATCH',
      body: JSON.stringify({ delta }),
    }),

  updateDepartmentSettings: (
    departmentId: string,
    payload: { avg_turnover_mins?: number; diversion_status?: 'OPEN' | 'CAUTION' | 'DIVERT' }
  ) =>
    request<HospitalSnapshot>(`/api/departments/${departmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  onboardHospital: (payload: {
    name: string;
    distance_km: number;
    avg_wait_mins: number;
    open_slots_today: number;
    occupancy_pct: number;
    specialties: string[];
    address: string;
  }) =>
    request<{ id: string; snapshot: HospitalSnapshot }>('/api/hospitals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateClinician: (clinicianId: string, payload: { department_id?: string; status?: string }) =>
    request<HospitalSnapshot>(`/api/clinicians/${clinicianId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  discoverHospitals: (params: {
    specialty?: string;
    location?: string;
    date?: string;
    maxDistanceKm?: number;
    sortBy?: 'lowest_wait' | 'earliest_slot' | 'distance';
  }) => {
    const qs = new URLSearchParams();
    if (params.specialty) qs.set('specialty', params.specialty);
    if (params.location) qs.set('location', params.location);
    if (params.date) qs.set('date', params.date);
    if (params.maxDistanceKm !== undefined) qs.set('maxDistanceKm', String(params.maxDistanceKm));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    return request<{ hospitals: HospitalNode[]; count: number }>(`/api/hospitals/discover?${qs.toString()}`);
  },

  optimizeQueueFairness: () =>
    request<{ reorderedCount: number; decisions: QueueOptimizeDecision[]; snapshot: HospitalSnapshot }>(
      '/api/queue/optimize',
      { method: 'POST' }
    ),

  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: { email: string; name: string; password: string; role?: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => request<{ user: AuthUser }>('/api/auth/me'),

  getBilling: (hospitalId = 'hosp-pilot') =>
    request<BillingSummary>(`/api/billing?hospitalId=${encodeURIComponent(hospitalId)}`),

  updateBillingPlan: (planTier: 'starter' | 'growth' | 'enterprise', hospitalId = 'hosp-pilot') =>
    request<BillingSummary>('/api/billing/plan', {
      method: 'PATCH',
      body: JSON.stringify({ planTier, hospitalId }),
    }),

  payInvoice: (invoiceId: string) =>
    request<BillingSummary>(`/api/billing/invoices/${invoiceId}/pay`, {
      method: 'POST',
    }),
};
