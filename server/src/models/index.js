import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['PATIENT', 'RECEPTIONIST', 'DOCTOR', 'HOSPITAL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR', 'CLINICIAN'],
      default: 'PATIENT',
    },
    hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
    departmentId: { type: String, default: null },
    clinicianId: { type: String, default: null },
  },
  { timestamps: true }
);

const hospitalSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  distance_km: { type: Number, required: true },
  is_pilot: { type: Boolean, default: false },
  avg_wait_mins: { type: Number, required: true },
  open_slots_today: { type: Number, required: true },
  occupancy_pct: { type: Number, required: true },
  specialties: [{ type: String }],
  address: { type: String, default: '' },
  location: { type: String, default: 'Metro Center' },
  lat: { type: Number, default: 37.7749 },
  lng: { type: Number, default: -122.4194 },
  next_available_slot: { type: String, default: '' },
  plan_tier: { type: String, enum: ['starter', 'growth', 'enterprise'], default: 'growth' },
  tenant_status: { type: String, enum: ['ACTIVE', 'ONBOARDING'], default: 'ACTIVE' },
});

const departmentSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  name: { type: String, required: true },
  code: { type: String, required: true },
  total_bays: { type: Number, required: true },
  avg_turnover_mins: { type: Number, required: true },
  diversion_status: { type: String, enum: ['OPEN', 'CAUTION', 'DIVERT'], default: 'OPEN' },
  specialty_tags: [{ type: String }],
});

const doctorSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  name: { type: String, required: true },
  role: { type: String, required: true },
  specialty: { type: String, required: true, default: 'General Medicine' },
  working_hours: { type: String, required: true, default: '08:00-17:00' },
  avg_consult_mins: { type: Number, required: true, default: 18 },
  department_id: { type: String, required: true },
  status: { type: String, enum: ['AVAILABLE', 'BUSY', 'BREAK'], default: 'AVAILABLE' },
  max_load: { type: Number, default: 4 },
});

const resourceSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  department_id: { type: String, required: true },
  kind: { type: String, enum: ['room', 'bed', 'equipment', 'staff_shift'], default: 'room' },
  label: { type: String, required: true },
  status: { type: String, enum: ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'RESERVED'], default: 'AVAILABLE' },
  acuity_capable: { type: Number, default: 3 },
  patient_id: { type: String, default: null },
  metadata: { type: String, default: '' },
  updated_at: { type: String, required: true },
});

const patientSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  name: { type: String, required: true },
  age: { type: Number, required: true },
  mrn: { type: String, required: true },
  chief_complaint: { type: String, required: true },
  esi_level: { type: Number, min: 1, max: 5, required: true },
  vitals: {
    hr: { type: Number, default: 80 },
    bp: { type: String, default: '120/78' },
    spo2: { type: Number, default: 98 },
    temp: { type: Number, default: 37.0 },
    rr: { type: Number, default: 16 },
  },
  status: {
    type: String,
    enum: ['WAITING_TRIAGE', 'WAITING_BAY', 'IN_TREATMENT', 'AWAITING_LABS', 'READY_DISCHARGE', 'TRANSFERRED', 'DISCHARGED'],
    required: true,
  },
  department_id: { type: String, required: true },
  bay_id: { type: String, default: null },
  clinician_id: { type: String, default: null },
  arrival_at: { type: String, required: true },
  triage_at: { type: String, default: null },
  bay_assigned_at: { type: String, default: null },
  discharged_at: { type: String, default: null },
  predicted_wait_mins: { type: Number, default: 0 },
  actual_wait_mins: { type: Number, default: null },
  priority_tier: { type: String, enum: ['emergency', 'elderly_pregnant', 'normal'], default: 'normal' },
  is_pregnant: { type: Boolean, default: false },
  manual_priority_boost: { type: Number, default: 0 },
  routing_reason: { type: String, default: '' },
  notes: { type: String, default: '' },
});

const appointmentSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  patient_name: { type: String, required: true },
  age: { type: Number, required: true },
  phone: { type: String, default: '' },
  reason: { type: String, required: true },
  department_id: { type: String, required: true },
  clinician_id: { type: String, default: null },
  scheduled_for: { type: String, required: true },
  duration_mins: { type: Number, default: 20 },
  status: {
    type: String,
    enum: ['booked', 'checked-in', 'in-consult', 'completed', 'no-show', 'cancelled'],
    default: 'booked',
  },
  estimated_wait_mins: { type: Number, default: 5 },
  created_at: { type: String, required: true },
});

const queueEntrySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  patient_id: { type: String, required: true, index: true },
  department_id: { type: String, required: true },
  priority: { type: Number, required: true },
  esi_level: { type: Number, min: 1, max: 5, required: true },
  arrival_at: { type: String, required: true },
  predicted_wait_mins: { type: Number, default: 0 },
  actual_wait_mins: { type: Number, default: null },
  priority_tier: { type: String, enum: ['emergency', 'elderly_pregnant', 'normal'], default: 'normal' },
  status: { type: String, enum: ['waiting', 'called', 'in-consult', 'completed'], default: 'waiting' },
  manual_priority_boost: { type: Number, default: 0 },
});

const arrivalLogSchema = new mongoose.Schema({
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  department_id: { type: String, required: true },
  timestamp: { type: String, required: true },
  hour_of_day: { type: Number, min: 0, max: 23, required: true },
  day_of_week: { type: Number, min: 0, max: 6, required: true },
  arrival_count: { type: Number, required: true },
  source: { type: String, enum: ['walk-in', 'appointment'], default: 'walk-in' },
});

const handoffEventSchema = new mongoose.Schema({
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  patient_id: { type: String, default: null },
  event_type: { type: String, required: true },
  from_dept: { type: String, default: null },
  to_dept: { type: String, default: null },
  summary: { type: String, required: true },
  actor: { type: String, required: true },
  created_at: { type: String, required: true },
});

const auditLogSchema = new mongoose.Schema({
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  actorId: { type: String, default: 'anonymous' },
  actorEmail: { type: String, default: 'system@careflow.org' },
  actorRole: { type: String, default: 'SYSTEM' },
  action: { type: String, required: true },
  resourceType: { type: String, required: true },
  resourceId: { type: String, default: null },
  ip: { type: String, default: '' },
  timestamp: { type: String, required: true },
});

const invoiceSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  hospitalId: { type: String, required: true, default: 'hosp-pilot', index: true },
  planTier: { type: String, enum: ['starter', 'growth', 'enterprise'], required: true },
  periodLabel: { type: String, required: true },
  baseFeeUsd: { type: Number, required: true },
  appointmentCount: { type: Number, required: true },
  perAppointmentFeeUsd: { type: Number, required: true },
  usageFeeUsd: { type: Number, required: true },
  totalUsd: { type: Number, required: true },
  status: { type: String, enum: ['open', 'paid'], default: 'open' },
  paidAt: { type: String, default: null },
  createdAt: { type: String, required: true },
});

export const User = mongoose.models.User || mongoose.model('User', userSchema);
export const Hospital = mongoose.models.Hospital || mongoose.model('Hospital', hospitalSchema);
export const Department = mongoose.models.Department || mongoose.model('Department', departmentSchema);
export const Doctor = mongoose.models.Doctor || mongoose.model('Doctor', doctorSchema);
export const Clinician = Doctor;
export const Resource = mongoose.models.Resource || mongoose.model('Resource', resourceSchema);
export const Bay = Resource;
export const Patient = mongoose.models.Patient || mongoose.model('Patient', patientSchema);
export const Appointment = mongoose.models.Appointment || mongoose.model('Appointment', appointmentSchema);
export const QueueEntry = mongoose.models.QueueEntry || mongoose.model('QueueEntry', queueEntrySchema);
export const ArrivalLog = mongoose.models.ArrivalLog || mongoose.model('ArrivalLog', arrivalLogSchema);
export const HandoffEvent = mongoose.models.HandoffEvent || mongoose.model('HandoffEvent', handoffEventSchema);
export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
export const Invoice = mongoose.models.Invoice || mongoose.model('Invoice', invoiceSchema);
