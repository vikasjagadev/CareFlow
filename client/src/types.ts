export type PatientStatus =
  | 'WAITING_TRIAGE'
  | 'WAITING_BAY'
  | 'IN_TREATMENT'
  | 'AWAITING_LABS'
  | 'READY_DISCHARGE'
  | 'TRANSFERRED'
  | 'DISCHARGED';

export type BayStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'RESERVED';

export interface Vitals {
  hr: number;
  bp: string;
  spo2: number;
  temp: number;
  rr: number;
}

export interface WaitPrediction {
  minMins: number;
  maxMins: number;
  pointMins: number;
  confidence: 'high' | 'medium' | 'low';
  label: string;
}

export interface PredictionAccuracy {
  sampleCount: number;
  maeMins: number;
  withinRangePct: number;
  recentComparisons: Array<{
    patientId: string;
    departmentId: string;
    predictedMins: number;
    actualMins: number;
    absErrorMins: number;
  }>;
}

export interface DepartmentMetric {
  id: string;
  name: string;
  code: string;
  total_bays: number;
  avg_turnover_mins: number;
  diversion_status: string;
  specialty_tags: string[];
  occupiedBays: number;
  cleaningBays: number;
  availableBays: number;
  totalBays: number;
  queuedCount: number;
  readyDischargeCount: number;
  activePatientsCount: number;
  occupancyPct: number;
  crowdingScore: number;
  estimatedWaitMins: number;
  waitPrediction?: WaitPrediction;
  loadState: 'OPTIMAL' | 'ELEVATED' | 'CRITICAL';
  cliniciansAvailable: number;
}

export interface Bay {
  id: string;
  department_id: string;
  label: string;
  status: BayStatus;
  acuity_capable: number;
  patient_id: string | null;
  updated_at: string;
}

export interface Clinician {
  id: string;
  hospitalId?: string;
  name: string;
  role: string;
  specialty?: string;
  working_hours?: string;
  avg_consult_mins?: number;
  department_id: string;
  status: string;
  max_load: number;
  currentLoad: number;
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  mrn: string;
  chief_complaint: string;
  esi_level: 1 | 2 | 3 | 4 | 5;
  vitals: Vitals;
  status: PatientStatus;
  department_id: string;
  bay_id: string | null;
  clinician_id: string | null;
  arrival_at: string;
  triage_at: string | null;
  bay_assigned_at: string | null;
  discharged_at: string | null;
  predicted_wait_mins: number;
  priorityTier?: 'emergency' | 'elderly_pregnant' | 'normal';
  waitPrediction?: WaitPrediction;
  routing_reason: string;
  notes: string;
  waitMins: number;
  priorityScore: number;
}

export interface Recommendation {
  id: string;
  type: 'REROUTE_PATIENT' | 'COMPLETE_DISCHARGE';
  patientId: string;
  patientName: string;
  esiLevel: number;
  fromDeptId: string;
  fromDeptCode: string;
  toDeptId: string;
  toDeptName: string;
  toBayId: string;
  toClinicianId: string | null;
  waitSavingsMins: number;
  rationale: string;
}

export interface HandoffEvent {
  id: number;
  patient_id: string | null;
  event_type: string;
  from_dept: string | null;
  to_dept: string | null;
  summary: string;
  actor: string;
  created_at: string;
}

export interface RoutingPreview {
  recommendedDeptId: string;
  recommendedDeptName: string;
  recommendedBayId: string | null;
  recommendedBayLabel: string | null;
  recommendedClinicianId: string | null;
  recommendedClinicianName: string | null;
  estimatedWaitMins: number;
  waitSavingsMins: number;
  reason: string;
}

export interface HourlyForecast {
  hourOffset: number;
  label: string;
  hourLabel: string;
  predictedWalkIns: number;
  scheduledArrivals: number;
  totalPredicted: number;
  capacity: number;
  utilizationPct: number;
  surgeRisk: 'LOW' | 'MODERATE' | 'HIGH';
}

export interface ResourceAction {
  id: string;
  title: string;
  detail: string;
  fromDeptId: string | null;
  toDeptId: string;
}

export interface ArrivalForecast {
  generatedAt: string;
  peakHour: HourlyForecast;
  hourlyForecast: HourlyForecast[];
  resourceActions: ResourceAction[];
}

export interface NoShowPrediction {
  probability: number;
  probabilityPct: number;
  riskLevel: 'low' | 'medium' | 'high';
  factors: string[];
}

export interface OverbookingSuggestion {
  id: string;
  departmentId: string;
  departmentName: string;
  bookedCount: number;
  avgNoShowPct: number;
  recommendedOverbookSlots: number;
  rationale: string;
}

export interface QueueOptimizeDecision {
  patientId: string;
  patientName: string;
  priorityTier: string;
  waitMins: number;
  previousRank: number;
  newRank: number;
  boostApplied: number;
  reason: string;
}

export interface Appointment {
  id: string;
  patient_name: string;
  age: number;
  phone: string;
  reason: string;
  department_id: string;
  clinician_id: string | null;
  scheduled_for: string;
  duration_mins: number;
  status: 'booked' | 'checked-in' | 'in-consult' | 'completed' | 'no-show' | 'cancelled';
  estimated_wait_mins: number;
  noShowPrediction?: NoShowPrediction;
  created_at: string;
}

export interface AppointmentSlot {
  slotId: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  clinicianId: string;
  clinicianName: string;
  clinicianRole: string;
  scheduledFor: string;
  estimatedWaitMins: number;
  availableBays: number;
  isRecommendedLowestWait?: boolean;
  recommendationReason?: string;
}

export interface HospitalNode {
  id: string;
  name: string;
  distance_km: number;
  is_pilot: boolean;
  avg_wait_mins: number;
  open_slots_today: number;
  occupancy_pct: number;
  specialties: string[];
  location?: string;
  address?: string;
  lat?: number;
  lng?: number;
  next_available_slot?: string;
}

export interface HospitalSnapshot {
  timestamp: string;
  summary: {
    activePatients: number;
    waitingCount: number;
    avgWaitMins: number;
    hospitalCrowdingIndex: number;
    availableBays: number;
    cleaningBays: number;
    occupiedBays: number;
    totalBays: number;
    potentialWaitSavingsMins: number;
    scheduledAppointments?: number;
  };
  hospitalId?: string;
  predictionAccuracy?: PredictionAccuracy;
  overbookingSuggestions?: OverbookingSuggestion[];
  departments: DepartmentMetric[];
  bays: Bay[];
  clinicians: Clinician[];
  patients: Patient[];
  dischargedRecent: Patient[];
  recommendations: Recommendation[];
  forecast: ArrivalForecast;
  appointments: Appointment[];
  hospitals: HospitalNode[];
  events: HandoffEvent[];
}

export interface PlanDefinition {
  id: 'starter' | 'growth' | 'enterprise';
  name: string;
  baseMonthlyUsd: number;
  perAppointmentFeeUsd: number;
  includedAppointments: number;
  featureFlags: Record<string, boolean>;
}

export interface InvoiceRecord {
  id: string;
  hospitalId: string;
  planTier: string;
  periodLabel: string;
  baseFeeUsd: number;
  appointmentCount: number;
  perAppointmentFeeUsd: number;
  usageFeeUsd: number;
  totalUsd: number;
  status: 'open' | 'paid';
  paidAt: string | null;
  createdAt: string;
}

export interface BillingSummary {
  hospitalId: string;
  hospitalName: string;
  planTier: 'starter' | 'growth' | 'enterprise';
  planName: string;
  featureFlags: Record<string, boolean>;
  plans: PlanDefinition[];
  usage: {
    appointmentCount: number;
    perAppointmentFeeUsd: number;
    baseFeeUsd: number;
    usageFeeUsd: number;
    totalUsd: number;
    includedAppointments: number;
  };
  invoices: InvoiceRecord[];
}
