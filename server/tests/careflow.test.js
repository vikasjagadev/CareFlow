import request from 'supertest';
import { connectDatabase, disconnectDatabase, seedHospitalData } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { Doctor, Hospital, Patient } from '../src/models/index.js';
import { estimatePredictiveWait, estimateQueueingWaitMins } from '../src/services/predictionService.js';
import { computePriorityScore, recommendRouting } from '../src/services/queueOptimizer.js';
import { generateSyntheticHistory } from '../src/services/syntheticGenerator.js';
import { decryptField, encryptField, maskPhone } from '../src/utils/crypto.js';

let app;

beforeAll(async () => {
  await connectDatabase();
  app = createApp();
});

beforeEach(async () => {
  await seedHospitalData();
});

afterAll(async () => {
  await disconnectDatabase();
});

describe('CareFlow Prediction & Queueing Models', () => {
  test('M/M/c queueing wait estimate scales with queue length and open rooms', () => {
    const idleWait = estimateQueueingWaitMins({
      queueLength: 0,
      cliniciansCount: 2,
      avgServiceMins: 20,
      openRooms: 2,
    });
    const busyWait = estimateQueueingWaitMins({
      queueLength: 5,
      cliniciansCount: 1,
      avgServiceMins: 20,
      openRooms: 0,
    });
    expect(idleWait).toBe(4);
    expect(busyWait).toBeGreaterThan(idleWait);
  });

  test('Routing engine routes outpatient visits by age, urgency, and complaint', async () => {
    const peds = await recommendRouting({ chief_complaint: 'Fever and earache', age: 7, esi_level: 3 });
    expect(peds.recommendedDeptId).toBe('pediatrics');

    const cardiac = await recommendRouting({ chief_complaint: 'Chest tightness', age: 58, esi_level: 2 });
    expect(cardiac.recommendedDeptId).toBe('cardiac');

    const fastTrack = await recommendRouting({ chief_complaint: 'Minor ankle sprain', age: 26, esi_level: 4 });
    expect(fastTrack.recommendedDeptId).toBe('fast-track');
  });

  test('Priority score ranks higher acuity above lower acuity', () => {
    const now = new Date().toISOString();
    expect(computePriorityScore({ esi_level: 1, arrival_at: now })).toBeGreaterThan(
      computePriorityScore({ esi_level: 4, arrival_at: now })
    );
  });
});

describe('CareFlow REST API (Auth, Validation, Appointments, Queue Optimization)', () => {
  test('JWT Auth register, login, refresh token, /me, and role-based middleware', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      email: 'nurse.test@careflow.org',
      name: 'Test Patient',
      password: 'password123',
      role: 'PATIENT',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.token).toBeDefined();
    expect(regRes.body.refreshToken).toBeDefined();

    // Refresh token flow
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: regRes.body.refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.token).toBeDefined();

    // Role-based middleware: unauthenticated -> 401, PATIENT -> 403, HOSPITAL_ADMIN -> 200
    const unauthAdmin = await request(app).get('/api/auth/admin-check');
    expect(unauthAdmin.status).toBe(401);

    const patientAdmin = await request(app)
      .get('/api/auth/admin-check')
      .set('Authorization', `Bearer ${regRes.body.token}`);
    expect(patientAdmin.status).toBe(403);

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@careflow.org',
      password: 'careflow123',
    });
    expect(adminLogin.status).toBe(200);
    const adminCheck = await request(app)
      .get('/api/auth/admin-check')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminCheck.status).toBe(200);
    expect(adminCheck.body.ok).toBe(true);
  });

  test('Seed script populates 3 hospitals, 20 doctors, and 500 patients', async () => {
    const [hospCount, docCount, patCount] = await Promise.all([
      Hospital.countDocuments(),
      Doctor.countDocuments(),
      Patient.countDocuments(),
    ]);
    expect(hospCount).toBe(3);
    expect(docCount).toBe(20);
    expect(patCount).toBe(500);
  });

  test('Zod validation rejects malformed patient intake', async () => {
    const res = await request(app).post('/api/patients').send({ name: 'A', chief_complaint: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
  });

  test('Snapshot, queue optimization apply, intake, and checkout lifecycle', async () => {
    const snapRes = await request(app).get('/api/snapshot');
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.departments).toHaveLength(6);
    expect(snapRes.body.hospitals).toHaveLength(3);
    expect(snapRes.body.forecast.hourlyForecast).toHaveLength(8);
    expect(snapRes.body.recommendations.length).toBeGreaterThanOrEqual(2);

    const firstRec = snapRes.body.recommendations[0];
    const applyRes = await request(app).post(`/api/recommendations/${firstRec.id}/apply`);
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.recommendations.length).toBeLessThan(snapRes.body.recommendations.length);

    const intakeRes = await request(app).post('/api/patients').send({
      name: 'Test Outpatient',
      age: 30,
      chief_complaint: 'Minor forearm laceration',
      esi_level: 4,
      autoAssign: true,
    });
    expect(intakeRes.status).toBe(201);
    expect(intakeRes.body.recommendation.recommendedDeptId).toBe('fast-track');

    const checkoutRes = await request(app)
      .patch(`/api/patients/${intakeRes.body.id}/status`)
      .send({ status: 'DISCHARGED' });
    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.patients.some((p) => p.id === intakeRes.body.id)).toBe(false);
  });

  test('Smart appointment slot discovery, booking, check-in, and clinician reallocation', async () => {
    const slotsRes = await request(app).get('/api/appointments/slots?departmentId=fast-track');
    expect(slotsRes.status).toBe(200);
    expect(slotsRes.body.slots.length).toBeGreaterThan(0);

    const slot = slotsRes.body.slots[0];
    const bookRes = await request(app).post('/api/appointments').send({
      patient_name: 'Elena Vance',
      age: 31,
      reason: 'Follow-up wound check',
      department_id: slot.departmentId,
      clinician_id: slot.clinicianId,
      scheduled_for: slot.scheduledFor,
      estimated_wait_mins: slot.estimatedWaitMins,
    });
    expect(bookRes.status).toBe(201);

    const checkinRes = await request(app).post(`/api/appointments/${bookRes.body.id}/checkin`);
    expect(checkinRes.status).toBe(200);
    expect(checkinRes.body.patients.some((p) => p.name === 'Elena Vance')).toBe(true);

    const reallocRes = await request(app)
      .patch('/api/clinicians/cl-3')
      .send({ department_id: 'ed' });
    expect(reallocRes.status).toBe(200);
    expect(reallocRes.body.clinicians.find((c) => c.id === 'cl-3').department_id).toBe('ed');
  });

  test('RBAC 5-role workflows: queue reorder, reschedule, consult start/complete, settings, and multi-tenant onboarding', async () => {
    const docLogin = await request(app).post('/api/auth/login').send({
      email: 'doctor@careflow.org',
      password: 'careflow123',
    });
    expect(docLogin.status).toBe(200);
    expect(docLogin.body.user.role).toBe('DOCTOR');
    expect(docLogin.body.user.clinicianId).toBe('cl-5');

    // Receptionist queue reorder
    const reorderRes = await request(app)
      .patch('/api/patients/CF-4811/priority')
      .send({ delta: 500 });
    expect(reorderRes.status).toBe(200);
    const boosted = reorderRes.body.patients.find((p) => p.id === 'CF-4811');
    expect(boosted.manual_priority_boost).toBe(500);

    // Patient reschedule + Doctor start/complete consultation
    const nextIso = new Date(Date.now() + 120 * 60_000).toISOString();
    const reschedRes = await request(app)
      .patch('/api/appointments/APT-201')
      .send({ scheduled_for: nextIso });
    expect(reschedRes.status).toBe(200);
    expect(reschedRes.body.appointments.find((a) => a.id === 'APT-201').scheduled_for).toBe(nextIso);

    const startRes = await request(app)
      .patch('/api/appointments/APT-201')
      .send({ status: 'in-consult' });
    expect(startRes.status).toBe(200);
    expect(startRes.body.appointments.find((a) => a.id === 'APT-201').status).toBe('in-consult');
    expect(startRes.body.hospitalId).toBe('hosp-pilot');
    expect(startRes.body.queueEntries.length).toBeGreaterThanOrEqual(4);
    expect(startRes.body.resources.some((r) => r.kind === 'equipment')).toBe(true);

    // Hospital Admin clinic settings
    const deptRes = await request(app)
      .patch('/api/departments/ed')
      .send({ avg_turnover_mins: 18, diversion_status: 'OPEN' });
    expect(deptRes.status).toBe(200);
    expect(deptRes.body.departments.find((d) => d.id === 'ed').avg_turnover_mins).toBe(18);

    // Super Admin multi-tenant hospital onboarding
    const onboardRes = await request(app)
      .post('/api/hospitals')
      .send({
        name: 'Northgate Outpatient Pavilion',
        distance_km: 4.2,
        avg_wait_mins: 11,
        open_slots_today: 18,
        occupancy_pct: 42,
        specialties: ['Primary Care', 'Cardiology'],
        address: '420 Health Blvd',
      });
    expect(onboardRes.status).toBe(201);
    expect(onboardRes.body.snapshot.hospitals.some((h) => h.name === 'Northgate Outpatient Pavilion')).toBe(true);
  });

  test('Synthetic 6-month history generator is reproducible and models realistic patterns', () => {
    const runA = generateSyntheticHistory({ seed: 998877, months: 6, noShowRate: 0.125 });
    const runB = generateSyntheticHistory({ seed: 998877, months: 6, noShowRate: 0.125 });

    // Reproducibility: identical seed produces identical output
    expect(runA.stats).toEqual(runB.stats);
    expect(runA.arrivalLogs[0]).toEqual(runB.arrivalLogs[0]);
    expect(runA.historicalAppointments[0]).toEqual(runB.historicalAppointments[0]);

    // 6 months = 180 days * 3 hospitals * 4 hour buckets = 2160 logs/appointments
    expect(runA.stats.totalDays).toBe(180);
    expect(runA.arrivalLogs).toHaveLength(2160);
    expect(runA.historicalAppointments).toHaveLength(2160);

    // ~10-15% no-show rate
    expect(runA.stats.actualNoShowRate).toBeGreaterThanOrEqual(0.10);
    expect(runA.stats.actualNoShowRate).toBeLessThanOrEqual(0.15);

    // Weekday average arrivals exceed weekend average arrivals
    expect(runA.stats.avgWeekdayArrivalsPerDay).toBeGreaterThan(runA.stats.avgWeekendArrivalsPerDay);

    // Variable consult durations
    const durations = new Set(runA.historicalAppointments.map((a) => a.duration_mins));
    expect(durations.size).toBeGreaterThan(5);
  });

  test('Phase 3: Doctor availability, double-booking prevention (409), and Email/SMS reminder hooks', async () => {
    const availRes = await request(app).get('/api/doctors/cl-5/availability');
    expect(availRes.status).toBe(200);
    expect(availRes.body.doctor.id).toBe('cl-5');
    expect(availRes.body.openSlots.length).toBeGreaterThan(0);

    const slot = availRes.body.openSlots[0];
    const firstBook = await request(app).post('/api/appointments').send({
      patient_name: 'Patient One',
      age: 40,
      phone: '555-0101',
      reason: 'Cardiology consult',
      department_id: slot.departmentId,
      clinician_id: slot.clinicianId,
      scheduled_for: slot.scheduledFor,
      estimated_wait_mins: slot.estimatedWaitMins,
    });
    expect(firstBook.status).toBe(201);
    expect(firstBook.body.reminders.length).toBeGreaterThanOrEqual(2);

    // Attempt double-booking the exact same doctor & slot -> 409 Conflict
    const doubleBook = await request(app).post('/api/appointments').send({
      patient_name: 'Patient Two',
      age: 42,
      phone: '555-0102',
      reason: 'Duplicate slot attempt',
      department_id: slot.departmentId,
      clinician_id: slot.clinicianId,
      scheduled_for: slot.scheduledFor,
      estimated_wait_mins: slot.estimatedWaitMins,
    });
    expect(doubleBook.status).toBe(409);

    // Cancel and verify reminder log
    const cancelRes = await request(app)
      .patch(`/api/appointments/${firstBook.body.id}`)
      .send({ status: 'cancelled' });
    expect(cancelRes.status).toBe(200);

    const remRes = await request(app).get('/api/reminders');
    expect(remRes.status).toBe(200);
    expect(remRes.body.reminders.some((r) => r.event === 'BOOKING_CONFIRMED')).toBe(true);
    expect(remRes.body.reminders.some((r) => r.event === 'CANCELLED')).toBe(true);
  });

  test('Phase 4: Priority ordering (emergency > elderly/pregnant > normal) and queue position lookup', async () => {
    const now = new Date().toISOString();
    const emergencyScore = computePriorityScore({ esi_level: 3, priority_tier: 'emergency', arrival_at: now });
    const elderlyScore = computePriorityScore({ esi_level: 3, priority_tier: 'elderly_pregnant', age: 72, arrival_at: now });
    const normalScore = computePriorityScore({ esi_level: 3, priority_tier: 'normal', age: 30, arrival_at: now });
    expect(emergencyScore).toBeGreaterThan(elderlyScore);
    expect(elderlyScore).toBeGreaterThan(normalScore);

    // Walk-in queued patient with elderly_pregnant priority
    const walkIn = await request(app).post('/api/patients').send({
      name: 'Grace Senior',
      age: 74,
      chief_complaint: 'Mild dizziness',
      esi_level: 4,
      priority_tier: 'elderly_pregnant',
      autoAssign: false,
    });
    expect(walkIn.status).toBe(201);

    const posRes = await request(app).get(`/api/queue/position/${walkIn.body.id}`);
    expect(posRes.status).toBe(200);
    expect(posRes.body.priorityTier).toBe('elderly_pregnant');
    expect(posRes.body.position).toBeGreaterThanOrEqual(1);
    expect(posRes.body.estimatedWaitMins).toBeGreaterThanOrEqual(4);
  });

  test('Phase 5: Predictive waiting time range + confidence and MAE accuracy tracking', async () => {
    const pred = estimatePredictiveWait({
      queueLength: 3,
      doctorAvgConsultMins: 20,
      currentDelayMins: 8,
      historicalNoShowRate: 0.125,
      hourOfDay: 10,
      cliniciansCount: 2,
      openRooms: 0,
    });
    expect(pred.minMins).toBeLessThan(pred.maxMins);
    expect(['high', 'medium', 'low']).toContain(pred.confidence);
    expect(pred.label).toContain('confidence');

    const snapRes = await request(app).get('/api/snapshot');
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.predictionAccuracy.sampleCount).toBeGreaterThan(0);
    expect(snapRes.body.predictionAccuracy.maeMins).toBeGreaterThanOrEqual(0);
    expect(snapRes.body.departments[0].waitPrediction).toBeDefined();
    expect(snapRes.body.patients[0].waitPrediction.label).toContain('min');
  });

  test('Phase 6: No-show prediction, overbooking suggestions, lowest-wait slot, and fairness reorder explanations', async () => {
    const snapRes = await request(app).get('/api/snapshot');
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.appointments[0].noShowPrediction).toBeDefined();
    expect(snapRes.body.appointments[0].noShowPrediction.probabilityPct).toBeGreaterThan(0);
    expect(Array.isArray(snapRes.body.overbookingSuggestions)).toBe(true);
    expect(snapRes.body.overbookingSuggestions.length).toBeGreaterThan(0);

    const slotsRes = await request(app).get('/api/appointments/slots');
    expect(slotsRes.status).toBe(200);
    expect(slotsRes.body.slots[0].isRecommendedLowestWait).toBe(true);

    const optRes = await request(app).post('/api/queue/optimize');
    expect(optRes.status).toBe(200);
    expect(optRes.body.reorderedCount).toBeGreaterThanOrEqual(1);
    expect(optRes.body.decisions[0].reason).toContain('Fairness anti-starvation boost');
  });

  test('Phase 8: Multi-hospital discovery filters by specialty, location, distance, and sorts by lowest wait / earliest slot', async () => {
    const cardioRes = await request(app).get('/api/hospitals/discover?specialty=Cardiology&sortBy=lowest_wait');
    expect(cardioRes.status).toBe(200);
    expect(cardioRes.body.hospitals.length).toBeGreaterThanOrEqual(2);
    expect(cardioRes.body.hospitals[0].avg_wait_mins).toBeLessThanOrEqual(cardioRes.body.hospitals[1].avg_wait_mins);
    expect(cardioRes.body.hospitals[0].lat).toBeDefined();
    expect(cardioRes.body.hospitals[0].lng).toBeDefined();

    const nearRes = await request(app).get('/api/hospitals/discover?maxDistanceKm=4&location=Midtown&sortBy=earliest_slot');
    expect(nearRes.status).toBe(200);
    expect(nearRes.body.hospitals).toHaveLength(1);
    expect(nearRes.body.hospitals[0].id).toBe('hosp-stjude');
  });

  test('Phase 9: Security headers (helmet), AES-256-GCM encryption, phone masking, and RBAC audit logs', async () => {
    // Field-level encryption & masking
    const encrypted = encryptField('555-867-5309');
    expect(encrypted).not.toContain('5309');
    expect(decryptField(encrypted)).toBe('555-867-5309');
    expect(maskPhone('555-867-5309')).toBe('***-***-5309');

    // Helmet security header
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');

    // Audit log RBAC: 401 unauthenticated, 403 PATIENT, 200 HOSPITAL_ADMIN
    const unauthAudit = await request(app).get('/api/audit-logs');
    expect(unauthAudit.status).toBe(401);

    const patLogin = await request(app).post('/api/auth/login').send({
      email: 'patient@careflow.org',
      password: 'patient123',
    });
    const patAudit = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${patLogin.body.token}`);
    expect(patAudit.status).toBe(403);

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@careflow.org',
      password: 'careflow123',
    });
    const adminAudit = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.logs.length).toBeGreaterThan(0);
  });

  test('Phase 10: SaaS plan tiers, feature flags, per-appointment fee tracking, and mock invoice payment', async () => {
    const billRes = await request(app).get('/api/billing?hospitalId=hosp-pilot');
    expect(billRes.status).toBe(200);
    expect(billRes.body.planTier).toBe('growth');
    expect(billRes.body.plans).toHaveLength(3);
    expect(billRes.body.usage.appointmentCount).toBeGreaterThan(0);

    // Switch plan to enterprise -> enables customMlEndpoint and lowers per-appointment fee to $0.50
    const switchRes = await request(app)
      .patch('/api/billing/plan')
      .send({ planTier: 'enterprise', hospitalId: 'hosp-pilot' });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.planTier).toBe('enterprise');
    expect(switchRes.body.featureFlags.customMlEndpoint).toBe(true);
    expect(switchRes.body.usage.perAppointmentFeeUsd).toBe(0.5);

    // Mock invoice payment
    const payRes = await request(app).post('/api/billing/invoices/INV-2026-12/pay');
    expect(payRes.status).toBe(200);
    const paidInv = payRes.body.invoices.find((i) => i.id === 'INV-2026-12');
    expect(paidInv.status).toBe('paid');
    expect(paidInv.paidAt).toBeTruthy();
  });

  test('OpenAPI 3.0.3 spec and Swagger UI docs are served', async () => {
    const specRes = await request(app).get('/api/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.0.3');
    expect(specRes.body.paths['/billing']).toBeDefined();
    expect(specRes.body.paths['/hospitals/discover']).toBeDefined();

    const docsRes = await request(app).get('/api/docs/');
    expect(docsRes.status).toBe(200);
    expect(docsRes.text).toContain('Swagger UI');
  });
});
