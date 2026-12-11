import fs from 'node:fs';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { generateSyntheticHistory } from '../services/syntheticGenerator.js';
import {
  Appointment,
  ArrivalLog,
  Department,
  Doctor,
  HandoffEvent,
  Hospital,
  Invoice,
  Patient,
  QueueEntry,
  Resource,
  User,
} from '../models/index.js';

let memoryServer = null;

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;

  let targetUri = uri;
  if (!targetUri) {
    if (process.env.VERCEL) {
      process.env.HOME = '/tmp';
      fs.mkdirSync('/tmp/mongodb-binaries', { recursive: true });
      fs.mkdirSync('/tmp/mongodb-data', { recursive: true });
      memoryServer = await MongoMemoryServer.create({
        binary: { downloadDir: '/tmp/mongodb-binaries' },
        instance: { dbPath: '/tmp/mongodb-data' },
      });
    } else {
      memoryServer = await MongoMemoryServer.create();
    }
    targetUri = memoryServer.getUri();
  }

  await mongoose.connect(targetUri);

  const deptCount = await Department.countDocuments();
  if (deptCount === 0) {
    await seedHospitalData();
  }
  return mongoose.connection;
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

function minsAgo(mins) {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function minsAhead(mins) {
  return new Date(Date.now() + mins * 60_000).toISOString();
}

export async function seedHospitalData(options = {}) {
  await Promise.all([
    Hospital.deleteMany({}),
    Invoice.deleteMany({}),
    Department.deleteMany({}),
    Doctor.deleteMany({}),
    Resource.deleteMany({}),
    Patient.deleteMany({}),
    Appointment.deleteMany({}),
    QueueEntry.deleteMany({}),
    ArrivalLog.deleteMany({}),
    HandoffEvent.deleteMany({}),
  ]);

  // Seed pilot demo users if none exist
  const userCount = await User.countDocuments();
  if (userCount === 0) {
    const defaultHash = await bcrypt.hash('careflow123', 10);
    const patientHash = await bcrypt.hash('patient123', 10);
    await User.insertMany([
      { email: 'patient@careflow.org', name: 'Clara Jenkins (Patient)', passwordHash: patientHash, role: 'PATIENT' },
      { email: 'reception@careflow.org', name: 'Alex Rivera (Receptionist)', passwordHash: defaultHash, role: 'RECEPTIONIST' },
      { email: 'doctor@careflow.org', name: 'Dr. Priya Nair (Cardiology)', passwordHash: defaultHash, role: 'DOCTOR', departmentId: 'cardiac', clinicianId: 'cl-5' },
      { email: 'admin@careflow.org', name: 'Maya Patel, RN (Hospital Admin)', passwordHash: defaultHash, role: 'HOSPITAL_ADMIN' },
      { email: 'superadmin@careflow.org', name: 'Dr. Jordan Vance (Super Admin)', passwordHash: defaultHash, role: 'SUPER_ADMIN' },
      { email: 'coordinator@careflow.org', name: 'Maya Patel, RN (Clinic Coordinator)', passwordHash: defaultHash, role: 'COORDINATOR' },
    ]);
  }

  await Hospital.insertMany([
    {
      id: 'hosp-pilot',
      name: 'CareFlow Metro Clinic (Pilot)',
      distance_km: 0.0,
      is_pilot: true,
      avg_wait_mins: 16,
      open_slots_today: 14,
      occupancy_pct: 72,
      location: 'Downtown Metro',
      address: '100 Market St, Suite 400',
      lat: 37.7749,
      lng: -122.4194,
      next_available_slot: minsAhead(20),
      specialties: ['Primary Care', 'Cardiology', 'Pediatrics', 'Diagnostics', 'Urgent Walk-In'],
    },
    {
      id: 'hosp-stjude',
      name: 'St. Jude Outpatient Center',
      distance_km: 3.4,
      is_pilot: false,
      avg_wait_mins: 9,
      open_slots_today: 22,
      occupancy_pct: 48,
      location: 'Midtown Medical District',
      address: '450 Geary Blvd',
      lat: 37.7865,
      lng: -122.4328,
      next_available_slot: minsAhead(15),
      specialties: ['Primary Care', 'Cardiology', 'Orthopedics', 'Diagnostics'],
    },
    {
      id: 'hosp-riverside',
      name: 'Riverside Medical Pavilion',
      distance_km: 5.8,
      is_pilot: false,
      avg_wait_mins: 12,
      open_slots_today: 18,
      occupancy_pct: 56,
      location: 'Riverside Heights',
      address: '880 Embarcadero Way',
      lat: 37.7955,
      lng: -122.3937,
      next_available_slot: minsAhead(30),
      specialties: ['Pediatrics', 'Primary Care', 'Urgent Walk-In', 'Lab'],
    },
  ]);

  await Department.insertMany([
    { id: 'ed', name: 'General Outpatient & Walk-In', code: 'OPD', total_bays: 8, avg_turnover_mins: 22, diversion_status: 'CAUTION', specialty_tags: ['general', 'abdominal', 'fever', 'respiratory', 'neuro'] },
    { id: 'fast-track', name: 'Express Primary Care', code: 'EPC', total_bays: 6, avg_turnover_mins: 12, diversion_status: 'OPEN', specialty_tags: ['minor', 'laceration', 'sprain', 'uri', 'uti', 'rash', 'prescription'] },
    { id: 'cardiac', name: 'Cardiology Outpatient', code: 'CAR', total_bays: 5, avg_turnover_mins: 28, diversion_status: 'OPEN', specialty_tags: ['chest-pain', 'cardiac', 'palpitations', 'syncope', 'hypertension'] },
    { id: 'trauma', name: 'Urgent Procedure Suite', code: 'UPS', total_bays: 4, avg_turnover_mins: 35, diversion_status: 'OPEN', specialty_tags: ['procedure', 'suture', 'fracture', 'sepsis', 'urgent'] },
    { id: 'pediatrics', name: 'Pediatrics Outpatient', code: 'PED', total_bays: 5, avg_turnover_mins: 16, diversion_status: 'OPEN', specialty_tags: ['pediatric', 'infant', 'earache', 'croup', 'fever-peds'] },
    { id: 'obs', name: 'Diagnostics & Lab Wing', code: 'LAB', total_bays: 6, avg_turnover_mins: 14, diversion_status: 'OPEN', specialty_tags: ['observation', 'rehydration', 'lab-review', 'post-op'] },
  ]);

  await Doctor.insertMany([
    { id: 'cl-1', hospitalId: 'hosp-pilot', name: 'Dr. Elena Rostova', role: 'Attending MD', specialty: 'Internal Medicine', working_hours: '08:00-17:00', avg_consult_mins: 20, department_id: 'ed', status: 'BUSY', max_load: 4 },
    { id: 'cl-2', hospitalId: 'hosp-pilot', name: 'Dr. Marcus Vance', role: 'Attending MD', specialty: 'General Practice', working_hours: '09:00-18:00', avg_consult_mins: 18, department_id: 'ed', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-3', hospitalId: 'hosp-pilot', name: 'Sarah Chen, NP', role: 'NP / PA', specialty: 'Primary Care', working_hours: '08:00-16:00', avg_consult_mins: 12, department_id: 'fast-track', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-4', hospitalId: 'hosp-pilot', name: "Liam O'Connor, PA", role: 'NP / PA', specialty: 'Urgent Primary Care', working_hours: '10:00-19:00', avg_consult_mins: 14, department_id: 'fast-track', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-5', hospitalId: 'hosp-pilot', name: 'Dr. Priya Nair', role: 'Cardiologist', specialty: 'Cardiology', working_hours: '08:30-16:30', avg_consult_mins: 24, department_id: 'cardiac', status: 'BUSY', max_load: 3 },
    { id: 'cl-6', hospitalId: 'hosp-pilot', name: 'Dr. Devon Brooks', role: 'Procedure Specialist', specialty: 'Outpatient Procedures', working_hours: '08:00-17:00', avg_consult_mins: 28, department_id: 'trauma', status: 'AVAILABLE', max_load: 3 },
    { id: 'cl-7', hospitalId: 'hosp-pilot', name: 'Dr. Hannah Kim', role: 'Pediatrician', specialty: 'Pediatrics', working_hours: '08:00-16:00', avg_consult_mins: 16, department_id: 'pediatrics', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-8', hospitalId: 'hosp-pilot', name: 'Nurse Maya Patel', role: 'Charge RN', specialty: 'Diagnostics & Care Coordination', working_hours: '07:00-19:00', avg_consult_mins: 14, department_id: 'obs', status: 'AVAILABLE', max_load: 6 },
    // Partner Hospital 2: St. Jude Outpatient Center (6 doctors)
    { id: 'cl-9', hospitalId: 'hosp-stjude', name: 'Dr. Julian Mercer', role: 'Attending MD', specialty: 'Primary Care', working_hours: '08:00-17:00', avg_consult_mins: 16, department_id: 'fast-track', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-10', hospitalId: 'hosp-stjude', name: 'Dr. Sofia Alvarez', role: 'Cardiologist', specialty: 'Cardiology', working_hours: '08:30-16:30', avg_consult_mins: 22, department_id: 'cardiac', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-11', hospitalId: 'hosp-stjude', name: 'Dr. Owen Grant', role: 'Orthopedist', specialty: 'Orthopedics', working_hours: '09:00-17:00', avg_consult_mins: 20, department_id: 'ed', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-12', hospitalId: 'hosp-stjude', name: 'Dr. Mei Lin', role: 'Attending MD', specialty: 'Diagnostics', working_hours: '08:00-16:00', avg_consult_mins: 15, department_id: 'obs', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-13', hospitalId: 'hosp-stjude', name: 'Carlos Mendez, PA', role: 'NP / PA', specialty: 'Primary Care', working_hours: '10:00-18:00', avg_consult_mins: 14, department_id: 'fast-track', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-14', hospitalId: 'hosp-stjude', name: 'Dr. Nadia Kapoor', role: 'Pediatrician', specialty: 'Pediatrics', working_hours: '08:00-16:00', avg_consult_mins: 16, department_id: 'pediatrics', status: 'AVAILABLE', max_load: 4 },
    // Partner Hospital 3: Riverside Medical Pavilion (6 doctors)
    { id: 'cl-15', hospitalId: 'hosp-riverside', name: 'Dr. Ethan Cole', role: 'Attending MD', specialty: 'General Medicine', working_hours: '08:00-17:00', avg_consult_mins: 18, department_id: 'ed', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-16', hospitalId: 'hosp-riverside', name: 'Dr. Amara Osei', role: 'Pediatrician', specialty: 'Pediatrics', working_hours: '08:30-16:30', avg_consult_mins: 15, department_id: 'pediatrics', status: 'AVAILABLE', max_load: 4 },
    { id: 'cl-17', hospitalId: 'hosp-riverside', name: 'Rachel Foster, NP', role: 'NP / PA', specialty: 'Urgent Walk-In', working_hours: '09:00-18:00', avg_consult_mins: 13, department_id: 'fast-track', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-18', hospitalId: 'hosp-riverside', name: 'Dr. Kenji Sato', role: 'Cardiologist', specialty: 'Cardiology', working_hours: '08:00-16:00', avg_consult_mins: 24, department_id: 'cardiac', status: 'AVAILABLE', max_load: 3 },
    { id: 'cl-19', hospitalId: 'hosp-riverside', name: 'Dr. Laura Bennett', role: 'Attending MD', specialty: 'Diagnostics', working_hours: '08:00-16:00', avg_consult_mins: 16, department_id: 'obs', status: 'AVAILABLE', max_load: 5 },
    { id: 'cl-20', hospitalId: 'hosp-riverside', name: 'Dr. Tariq Hassan', role: 'Procedure Specialist', specialty: 'Outpatient Procedures', working_hours: '09:00-17:00', avg_consult_mins: 25, department_id: 'trauma', status: 'AVAILABLE', max_load: 3 },
  ]);

  await Patient.insertMany([
    {
      id: 'CF-4801', name: 'Arthur Pendelton', age: 67, mrn: 'MRN-88412',
      chief_complaint: 'Follow-up substernal chest tightness & ECG check', esi_level: 2,
      vitals: { hr: 108, bp: '158/94', spo2: 94, temp: 37.1, rr: 22 },
      status: 'IN_TREATMENT', department_id: 'cardiac', bay_id: 'CCU-01', clinician_id: 'cl-5',
      arrival_at: minsAgo(42), triage_at: minsAgo(39), bay_assigned_at: minsAgo(35),
      predicted_wait_mins: 0, routing_reason: 'Auto-routed to Cardiology Outpatient based on cardiac chief complaint',
    },
    {
      id: 'CF-4802', name: 'Maria Gonzalez', age: 34, mrn: 'MRN-73109',
      chief_complaint: 'Persistent abdominal discomfort & nausea', esi_level: 2,
      vitals: { hr: 112, bp: '118/74', spo2: 98, temp: 38.4, rr: 20 },
      status: 'AWAITING_LABS', department_id: 'ed', bay_id: 'ED-01', clinician_id: 'cl-1',
      arrival_at: minsAgo(55), triage_at: minsAgo(51), bay_assigned_at: minsAgo(41),
      predicted_wait_mins: 0, routing_reason: 'Assigned to General Outpatient Room 01 for lab workup',
    },
    {
      id: 'CF-4803', name: 'Jaden Miller', age: 24, mrn: 'MRN-51204',
      chief_complaint: 'Ankle sprain follow-up', esi_level: 4,
      vitals: { hr: 78, bp: '122/78', spo2: 99, temp: 36.7, rr: 16 },
      status: 'IN_TREATMENT', department_id: 'fast-track', bay_id: 'FT-01', clinician_id: 'cl-3',
      arrival_at: minsAgo(26), triage_at: minsAgo(23), bay_assigned_at: minsAgo(18),
      predicted_wait_mins: 0, routing_reason: 'Express Primary Care routed to offload General OPD',
    },
    {
      id: 'CF-4804', name: 'Evelyn Mercer', age: 79, mrn: 'MRN-20981',
      chief_complaint: 'Shortness of breath, COPD inhaler review', esi_level: 2,
      vitals: { hr: 104, bp: '144/86', spo2: 89, temp: 37.6, rr: 26 },
      status: 'IN_TREATMENT', department_id: 'ed', bay_id: 'ED-02', clinician_id: 'cl-1',
      arrival_at: minsAgo(48), triage_at: minsAgo(46), bay_assigned_at: minsAgo(40),
      predicted_wait_mins: 0, routing_reason: 'Priority ESI 2 respiratory room assignment',
    },
    {
      id: 'CF-4805', name: 'Lucas Thompson', age: 6, mrn: 'MRN-91023',
      chief_complaint: 'Pediatric barking cough & mild fever', esi_level: 3,
      vitals: { hr: 122, bp: '98/62', spo2: 96, temp: 38.1, rr: 26 },
      status: 'IN_TREATMENT', department_id: 'pediatrics', bay_id: 'PED-01', clinician_id: 'cl-7',
      arrival_at: minsAgo(31), triage_at: minsAgo(28), bay_assigned_at: minsAgo(22),
      predicted_wait_mins: 0, routing_reason: 'Routed to Pediatrics Outpatient specialist room',
    },
    {
      id: 'CF-4806', name: 'Nadia Al-Mansoor', age: 52, mrn: 'MRN-66320',
      chief_complaint: 'Lab review & hydration check, stable', esi_level: 4,
      vitals: { hr: 84, bp: '116/72', spo2: 99, temp: 36.9, rr: 16 },
      status: 'READY_DISCHARGE', department_id: 'obs', bay_id: 'OBS-01', clinician_id: 'cl-8',
      arrival_at: minsAgo(95), triage_at: minsAgo(90), bay_assigned_at: minsAgo(80),
      predicted_wait_mins: 0, routing_reason: 'Moved to Diagnostics & Lab Wing to free General OPD room',
    },
    {
      id: 'CF-4807', name: 'Robert Chen', age: 45, mrn: 'MRN-44910',
      chief_complaint: 'Acute high fever & rigors needing urgent IV workup', esi_level: 1,
      vitals: { hr: 132, bp: '86/54', spo2: 92, temp: 39.6, rr: 28 },
      status: 'IN_TREATMENT', department_id: 'trauma', bay_id: 'TR-01', clinician_id: 'cl-6',
      arrival_at: minsAgo(19), triage_at: minsAgo(18), bay_assigned_at: minsAgo(17),
      predicted_wait_mins: 0, routing_reason: 'ESI 1 immediate Urgent Procedure Suite allocation',
    },
    {
      id: 'CF-4808', name: 'Chloe Bennett', age: 29, mrn: 'MRN-33018',
      chief_complaint: '3cm forearm laceration, bleeding controlled', esi_level: 4,
      vitals: { hr: 82, bp: '120/76', spo2: 99, temp: 36.8, rr: 16 },
      status: 'WAITING_BAY', department_id: 'ed', bay_id: null, clinician_id: null,
      arrival_at: minsAgo(34), triage_at: minsAgo(29),
      predicted_wait_mins: 24, routing_reason: 'Queued in General OPD — Express Primary Care transfer recommended',
    },
    {
      id: 'CF-4809', name: 'Samuel Okafor', age: 58, mrn: 'MRN-77541',
      chief_complaint: 'Intermittent palpitations & lightheadedness', esi_level: 2,
      vitals: { hr: 118, bp: '136/84', spo2: 97, temp: 36.9, rr: 19 },
      status: 'WAITING_BAY', department_id: 'ed', bay_id: null, clinician_id: null,
      arrival_at: minsAgo(18), triage_at: minsAgo(14),
      predicted_wait_mins: 11, routing_reason: 'Queued in General OPD — Cardiology Outpatient has open room',
    },
    {
      id: 'CF-4810', name: 'Hannah Abbott', age: 41, mrn: 'MRN-11982',
      chief_complaint: 'Persistent migraine with photophobia', esi_level: 3,
      vitals: { hr: 88, bp: '128/80', spo2: 99, temp: 36.6, rr: 17 },
      status: 'WAITING_BAY', department_id: 'ed', bay_id: null, clinician_id: null,
      arrival_at: minsAgo(41), triage_at: minsAgo(36),
      predicted_wait_mins: 29, routing_reason: 'Queued in General OPD; awaiting next available exam room',
    },
    {
      id: 'CF-4811', name: 'Derek Morales', age: 19, mrn: 'MRN-55821',
      chief_complaint: 'Sore throat and earache x2 days', esi_level: 5,
      vitals: { hr: 74, bp: '114/70', spo2: 99, temp: 37.3, rr: 15 },
      status: 'WAITING_TRIAGE', department_id: 'ed', bay_id: null, clinician_id: null,
      arrival_at: minsAgo(12),
      predicted_wait_mins: 38, routing_reason: 'Awaiting check-in triage — candidate for Express Primary Care',
    },
    ...Array.from({ length: 489 }, (_, i) => {
      const idx = i + 1;
      const hospitalIds = ['hosp-pilot', 'hosp-stjude', 'hosp-riverside'];
      const deptIds = ['ed', 'fast-track', 'cardiac', 'pediatrics', 'obs', 'trauma'];
      const complaints = [
        'Routine blood pressure follow-up',
        'Upper respiratory symptoms',
        'Mild knee sprain',
        'Annual ECG screening',
        'Pediatric earache',
        'Lab result consultation',
      ];
      return {
        id: `CF-${5000 + idx}`,
        hospitalId: hospitalIds[i % hospitalIds.length],
        name: `Outpatient #${idx}`,
        age: 18 + (i % 65),
        mrn: `MRN-${20000 + idx}`,
        chief_complaint: complaints[i % complaints.length],
        esi_level: (i % 5) + 1,
        vitals: { hr: 72 + (i % 25), bp: '120/78', spo2: 98, temp: 36.8, rr: 16 },
        status: 'DISCHARGED',
        department_id: deptIds[i % deptIds.length],
        bay_id: null,
        clinician_id: null,
        arrival_at: minsAgo(120 + (i % 600)),
        triage_at: minsAgo(115 + (i % 600)),
        discharged_at: minsAgo(60 + (i % 500)),
        predicted_wait_mins: 8 + (i % 15),
        actual_wait_mins: Math.max(2, 8 + (i % 15) + ((i % 7) - 3)),
        routing_reason: 'Historical synthetic outpatient encounter',
      };
    }),
  ]);

  const now = new Date().toISOString();
  await Resource.insertMany([
    { id: 'ED-01', department_id: 'ed', label: 'OPD Room 01', status: 'OCCUPIED', acuity_capable: 1, patient_id: 'CF-4802', updated_at: now },
    { id: 'ED-02', department_id: 'ed', label: 'OPD Room 02', status: 'OCCUPIED', acuity_capable: 1, patient_id: 'CF-4804', updated_at: now },
    { id: 'ED-03', department_id: 'ed', label: 'OPD Room 03', status: 'CLEANING', acuity_capable: 2, patient_id: null, updated_at: now },
    { id: 'ED-04', department_id: 'ed', label: 'OPD Room 04', status: 'OCCUPIED', acuity_capable: 2, patient_id: null, updated_at: now },
    { id: 'ED-05', department_id: 'ed', label: 'OPD Room 05', status: 'OCCUPIED', acuity_capable: 3, patient_id: null, updated_at: now },
    { id: 'ED-06', department_id: 'ed', label: 'OPD Room 06', status: 'OCCUPIED', acuity_capable: 3, patient_id: null, updated_at: now },
    { id: 'ED-07', department_id: 'ed', label: 'OPD Room 07', status: 'AVAILABLE', acuity_capable: 3, patient_id: null, updated_at: now },
    { id: 'ED-08', department_id: 'ed', label: 'OPD Room 08', status: 'CLEANING', acuity_capable: 4, patient_id: null, updated_at: now },

    { id: 'FT-01', department_id: 'fast-track', label: 'EPC Room 01', status: 'OCCUPIED', acuity_capable: 4, patient_id: 'CF-4803', updated_at: now },
    { id: 'FT-02', department_id: 'fast-track', label: 'EPC Room 02', status: 'AVAILABLE', acuity_capable: 4, patient_id: null, updated_at: now },
    { id: 'FT-03', department_id: 'fast-track', label: 'EPC Room 03', status: 'AVAILABLE', acuity_capable: 4, patient_id: null, updated_at: now },
    { id: 'FT-04', department_id: 'fast-track', label: 'EPC Room 04', status: 'AVAILABLE', acuity_capable: 5, patient_id: null, updated_at: now },
    { id: 'FT-05', department_id: 'fast-track', label: 'EPC Room 05', status: 'AVAILABLE', acuity_capable: 5, patient_id: null, updated_at: now },
    { id: 'FT-06', department_id: 'fast-track', label: 'EPC Room 06', status: 'CLEANING', acuity_capable: 5, patient_id: null, updated_at: now },

    { id: 'CCU-01', department_id: 'cardiac', label: 'Cardio Room 01', status: 'OCCUPIED', acuity_capable: 1, patient_id: 'CF-4801', updated_at: now },
    { id: 'CCU-02', department_id: 'cardiac', label: 'Cardio Room 02', status: 'AVAILABLE', acuity_capable: 1, patient_id: null, updated_at: now },
    { id: 'CCU-03', department_id: 'cardiac', label: 'Cardio Room 03', status: 'AVAILABLE', acuity_capable: 2, patient_id: null, updated_at: now },
    { id: 'CCU-04', department_id: 'cardiac', label: 'Cardio Room 04', status: 'OCCUPIED', acuity_capable: 2, patient_id: null, updated_at: now },
    { id: 'CCU-05', department_id: 'cardiac', label: 'Cardio Room 05', status: 'AVAILABLE', acuity_capable: 2, patient_id: null, updated_at: now },

    { id: 'TR-01', department_id: 'trauma', label: 'Proc Suite 01', status: 'OCCUPIED', acuity_capable: 1, patient_id: 'CF-4807', updated_at: now },
    { id: 'TR-02', department_id: 'trauma', label: 'Proc Suite 02', status: 'AVAILABLE', acuity_capable: 1, patient_id: null, updated_at: now },
    { id: 'TR-03', department_id: 'trauma', label: 'Proc Suite 03', status: 'AVAILABLE', acuity_capable: 1, patient_id: null, updated_at: now },
    { id: 'TR-04', department_id: 'trauma', label: 'Proc Suite 04', status: 'CLEANING', acuity_capable: 2, patient_id: null, updated_at: now },

    { id: 'PED-01', department_id: 'pediatrics', label: 'Peds Room 01', status: 'OCCUPIED', acuity_capable: 2, patient_id: 'CF-4805', updated_at: now },
    { id: 'PED-02', department_id: 'pediatrics', label: 'Peds Room 02', status: 'AVAILABLE', acuity_capable: 2, patient_id: null, updated_at: now },
    { id: 'PED-03', department_id: 'pediatrics', label: 'Peds Room 03', status: 'AVAILABLE', acuity_capable: 3, patient_id: null, updated_at: now },
    { id: 'PED-04', department_id: 'pediatrics', label: 'Peds Room 04', status: 'AVAILABLE', acuity_capable: 3, patient_id: null, updated_at: now },
    { id: 'PED-05', department_id: 'pediatrics', label: 'Peds Room 05', status: 'AVAILABLE', acuity_capable: 4, patient_id: null, updated_at: now },

    { id: 'OBS-01', department_id: 'obs', label: 'Lab Pod 01', status: 'OCCUPIED', acuity_capable: 4, patient_id: 'CF-4806', updated_at: now },
    { id: 'OBS-02', department_id: 'obs', label: 'Lab Pod 02', status: 'AVAILABLE', acuity_capable: 4, patient_id: null, updated_at: now },
    { id: 'OBS-03', department_id: 'obs', label: 'Lab Pod 03', status: 'AVAILABLE', acuity_capable: 4, patient_id: null, updated_at: now },
    { id: 'OBS-04', department_id: 'obs', label: 'Lab Pod 04', status: 'AVAILABLE', acuity_capable: 5, patient_id: null, updated_at: now },
    { id: 'OBS-05', department_id: 'obs', label: 'Lab Pod 05', status: 'AVAILABLE', acuity_capable: 5, patient_id: null, updated_at: now },
    { id: 'OBS-06', department_id: 'obs', label: 'Lab Pod 06', status: 'AVAILABLE', acuity_capable: 5, patient_id: null, updated_at: now },
    { id: 'EQ-ECG-01', department_id: 'cardiac', kind: 'equipment', label: '12-Lead ECG Cart #1', status: 'OCCUPIED', acuity_capable: 2, patient_id: 'CF-4801', metadata: 'Portable telemetry', updated_at: now },
    { id: 'EQ-XR-01', department_id: 'obs', kind: 'equipment', label: 'Digital X-Ray Unit', status: 'AVAILABLE', acuity_capable: 3, patient_id: null, metadata: 'Diagnostics Wing', updated_at: now },
    { id: 'SH-AM-01', department_id: 'ed', kind: 'staff_shift', label: 'Morning Triage Shift', status: 'OCCUPIED', acuity_capable: 1, patient_id: null, metadata: '07:00-15:00 (4 RNs)', updated_at: now },
  ]);

  await Appointment.insertMany([
    { id: 'APT-201', hospitalId: 'hosp-pilot', patient_name: 'Clara Jenkins', age: 44, phone: '555-0142', reason: 'Follow-up ECG & blood pressure check', department_id: 'cardiac', clinician_id: 'cl-5', scheduled_for: minsAhead(25), duration_mins: 20, status: 'booked', estimated_wait_mins: 6, created_at: now },
    { id: 'APT-202', hospitalId: 'hosp-pilot', patient_name: 'Noah Ramirez', age: 9, phone: '555-0198', reason: 'Persistent earache & fever follow-up', department_id: 'pediatrics', clinician_id: 'cl-7', scheduled_for: minsAhead(40), duration_mins: 20, status: 'booked', estimated_wait_mins: 4, created_at: now },
    { id: 'APT-203', hospitalId: 'hosp-pilot', patient_name: 'Priya Deshmukh', age: 29, phone: '555-0117', reason: 'Suture removal & wound check', department_id: 'fast-track', clinician_id: 'cl-3', scheduled_for: minsAhead(55), duration_mins: 15, status: 'booked', estimated_wait_mins: 3, created_at: now },
    { id: 'APT-204', hospitalId: 'hosp-pilot', patient_name: 'Benjamin Cole', age: 53, phone: '555-0163', reason: 'Post-visit lab review', department_id: 'obs', clinician_id: 'cl-8', scheduled_for: minsAhead(75), duration_mins: 25, status: 'booked', estimated_wait_mins: 5, created_at: now },
    { id: 'APT-205', hospitalId: 'hosp-pilot', patient_name: 'Sienna Brooks', age: 36, phone: '555-0185', reason: 'Acute ankle sprain evaluation', department_id: 'fast-track', clinician_id: 'cl-4', scheduled_for: minsAhead(95), duration_mins: 20, status: 'booked', estimated_wait_mins: 4, created_at: now },
  ]);

  await QueueEntry.insertMany([
    { id: 'Q-4808', hospitalId: 'hosp-pilot', patient_id: 'CF-4808', department_id: 'ed', priority: 192, esi_level: 4, arrival_at: minsAgo(34), predicted_wait_mins: 24, status: 'waiting', manual_priority_boost: 0 },
    { id: 'Q-4809', hospitalId: 'hosp-pilot', patient_id: 'CF-4809', department_id: 'ed', priority: 504, esi_level: 2, arrival_at: minsAgo(18), predicted_wait_mins: 11, status: 'waiting', manual_priority_boost: 0 },
    { id: 'Q-4810', hospitalId: 'hosp-pilot', patient_id: 'CF-4810', department_id: 'ed', priority: 323, esi_level: 3, arrival_at: minsAgo(41), predicted_wait_mins: 29, status: 'waiting', manual_priority_boost: 0 },
    { id: 'Q-4811', hospitalId: 'hosp-pilot', patient_id: 'CF-4811', department_id: 'ed', priority: 76, esi_level: 5, arrival_at: minsAgo(12), predicted_wait_mins: 38, status: 'waiting', manual_priority_boost: 0 },
  ]);

  const synthetic = generateSyntheticHistory({
    seed: options.seed ?? Number(process.env.SYNTHETIC_SEED || 20261210),
    months: options.months ?? 6,
    noShowRate: options.noShowRate ?? 0.125,
  });
  await Appointment.insertMany(synthetic.historicalAppointments);
  await ArrivalLog.insertMany(synthetic.arrivalLogs);

  await HandoffEvent.insertMany([
    { patient_id: 'CF-4801', event_type: 'ROUTED', from_dept: 'ed', to_dept: 'cardiac', summary: 'Arthur Pendelton (ESI 2) auto-routed to Cardio Room 01; saved ~28m wait.', actor: 'CareFlow Engine', created_at: minsAgo(39) },
    { patient_id: 'CF-4807', event_type: 'BAY_ASSIGNED', from_dept: null, to_dept: 'trauma', summary: 'Robert Chen (ESI 1) assigned immediately to Proc Suite 01.', actor: 'Check-In Desk', created_at: minsAgo(17) },
    { patient_id: 'CF-4806', event_type: 'DISCHARGE_READY', from_dept: 'ed', to_dept: 'obs', summary: 'Nadia Al-Mansoor moved to Diagnostics & Lab Wing; ready for checkout.', actor: 'Nurse Maya Patel', created_at: minsAgo(15) },
    { patient_id: 'CF-4808', event_type: 'TRANSFER_SUGGESTED', from_dept: 'ed', to_dept: 'fast-track', summary: 'CareFlow recommends moving Chloe Bennett (ESI 4) to Express Primary Care (4 rooms open).', actor: 'CareFlow Engine', created_at: minsAgo(8) },
    { patient_id: 'CF-4809', event_type: 'TRANSFER_SUGGESTED', from_dept: 'ed', to_dept: 'cardiac', summary: 'CareFlow recommends routing Samuel Okafor (ESI 2, palpitations) to Cardio Room 02.', actor: 'CareFlow Engine', created_at: minsAgo(5) },
  ]);

  await Invoice.insertMany([
    {
      id: 'INV-2026-11',
      hospitalId: 'hosp-pilot',
      planTier: 'growth',
      periodLabel: 'Nov 2026',
      baseFeeUsd: 799,
      appointmentCount: 340,
      perAppointmentFeeUsd: 0.95,
      usageFeeUsd: 323,
      totalUsd: 1122,
      status: 'paid',
      paidAt: minsAgo(14400),
      createdAt: minsAgo(15000),
    },
    {
      id: 'INV-2026-12',
      hospitalId: 'hosp-pilot',
      planTier: 'growth',
      periodLabel: 'Dec 2026 (Current)',
      baseFeeUsd: 799,
      appointmentCount: 120,
      perAppointmentFeeUsd: 0.95,
      usageFeeUsd: 114,
      totalUsd: 913,
      status: 'open',
      paidAt: null,
      createdAt: now,
    },
  ]);

  return synthetic.stats;
}
