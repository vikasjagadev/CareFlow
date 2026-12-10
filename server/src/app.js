import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { seedHospitalData } from './config/db.js';
import {
  Appointment,
  ArrivalLog,
  AuditLog,
  Bay,
  Clinician,
  Department,
  HandoffEvent,
  Hospital,
  Invoice,
  Patient,
  QueueEntry,
} from './models/index.js';
import { createAuthRouter } from './routes/auth.js';
import { optionalAuth, requireAuth, requireRole } from './middleware/auth.js';
import { validateBody } from './middleware/validate.js';
import { encryptField, maskPhone } from './utils/crypto.js';
import { openApiSpec } from './docs/openapi.js';
import { getHospitalBillingSummary, PLAN_CATALOG } from './services/billingService.js';
import {
  generateOverbookingSuggestions,
  predictAppointmentNoShow,
  predictionService,
} from './services/predictionService.js';
import { reminderService } from './services/reminderService.js';
import {
  computeDepartmentMetrics,
  computePriorityScore,
  findAvailableAppointmentSlots,
  generateLoadBalanceRecommendations,
  getDoctorAvailability,
  hasSlotConflict,
  minutesBetween,
  optimizeQueueFairness,
  recommendRouting,
  resolvePriorityTier,
} from './services/queueOptimizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function nextUniqueId(prefix) {
  return `${prefix}-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
}

const routingPreviewSchema = z.object({
  chief_complaint: z.string().default(''),
  age: z.coerce.number().min(0).max(120).default(35),
  esi_level: z.coerce.number().int().min(1).max(5).default(3),
});

const createPatientSchema = z.object({
  name: z.string().min(2).max(100),
  age: z.coerce.number().min(0).max(120).default(35),
  chief_complaint: z.string().min(2).max(300),
  esi_level: z.coerce.number().int().min(1).max(5).default(3),
  vitals: z
    .object({
      hr: z.coerce.number().default(84),
      bp: z.string().default('122/78'),
      spo2: z.coerce.number().default(98),
      temp: z.coerce.number().default(37.0),
      rr: z.coerce.number().default(16),
    })
    .optional()
    .default({ hr: 84, bp: '122/78', spo2: 98, temp: 37.0, rr: 16 }),
  autoAssign: z.boolean().optional().default(true),
  priority_tier: z.enum(['emergency', 'elderly_pregnant', 'normal']).optional(),
  is_pregnant: z.boolean().optional().default(false),
  notes: z.string().optional().default(''),
});

const assignPatientSchema = z.object({
  departmentId: z.string().optional(),
  bayId: z.string().nullable().optional(),
  clinicianId: z.string().nullable().optional(),
});

const statusUpdateSchema = z.object({
  status: z.enum([
    'WAITING_TRIAGE',
    'WAITING_BAY',
    'IN_TREATMENT',
    'AWAITING_LABS',
    'READY_DISCHARGE',
    'DISCHARGED',
  ]),
});

const bayStatusSchema = z.object({
  status: z.enum(['AVAILABLE', 'CLEANING', 'RESERVED']),
});

const createAppointmentSchema = z.object({
  patient_name: z.string().min(2).max(100),
  age: z.coerce.number().min(0).max(120).default(35),
  phone: z.string().optional().default(''),
  reason: z.string().min(2).max(300),
  department_id: z.string().min(1),
  clinician_id: z.string().nullable().optional().default(null),
  scheduled_for: z.string().min(1),
  estimated_wait_mins: z.coerce.number().min(0).default(5),
});

const appointmentUpdateSchema = z.object({
  status: z.enum(['booked', 'checked-in', 'in-consult', 'completed', 'no-show', 'cancelled']).optional(),
  scheduled_for: z.string().optional(),
  clinician_id: z.string().nullable().optional(),
  department_id: z.string().optional(),
});

const priorityReorderSchema = z.object({
  delta: z.coerce.number().min(-1000).max(1000),
});

const departmentSettingsSchema = z.object({
  avg_turnover_mins: z.coerce.number().min(5).max(120).optional(),
  diversion_status: z.enum(['OPEN', 'CAUTION', 'DIVERT']).optional(),
});

const createHospitalSchema = z.object({
  name: z.string().min(3).max(120),
  distance_km: z.coerce.number().min(0).max(200).default(4.5),
  avg_wait_mins: z.coerce.number().min(1).max(180).default(10),
  open_slots_today: z.coerce.number().min(0).max(200).default(16),
  occupancy_pct: z.coerce.number().min(0).max(100).default(45),
  specialties: z.array(z.string()).min(1),
  address: z.string().optional().default(''),
});

const clinicianUpdateSchema = z.object({
  department_id: z.string().optional(),
  status: z.enum(['AVAILABLE', 'BUSY', 'BREAK']).optional(),
});

export async function buildSnapshot(hospitalId = 'hosp-pilot') {
  const [
    departments,
    allResources,
    clinicians,
    rawPatients,
    dischargedRecent,
    recommendations,
    appointments,
    queueEntries,
    arrivalLogs,
    rawHospitals,
    events,
  ] = await Promise.all([
    computeDepartmentMetrics(hospitalId),
    Bay.find({ hospitalId }).sort({ id: 1 }).lean(),
    Clinician.find({ hospitalId }).sort({ department_id: 1, name: 1 }).lean(),
    Patient.find({ hospitalId, status: { $ne: 'DISCHARGED' } }).lean(),
    Patient.find({ hospitalId, status: 'DISCHARGED' }).sort({ discharged_at: -1 }).limit(8).lean(),
    generateLoadBalanceRecommendations(hospitalId),
    Appointment.find({ hospitalId, status: { $in: ['booked', 'checked-in', 'in-consult'] } })
      .sort({ scheduled_for: 1 })
      .lean(),
    QueueEntry.find({ hospitalId, status: { $ne: 'completed' } }).sort({ priority: -1 }).lean(),
    ArrivalLog.find({ hospitalId }).sort({ _id: -1 }).limit(12).lean(),
    Hospital.find().sort({ distance_km: 1 }).lean(),
    HandoffEvent.find({ hospitalId }).sort({ _id: -1 }).limit(30).lean(),
  ]);
  const bays = allResources.filter((r) => r.kind === 'room' || r.kind === 'bed');

  const clinicianLoad = {};
  for (const p of rawPatients) {
    if (p.clinician_id) {
      clinicianLoad[p.clinician_id] = (clinicianLoad[p.clinician_id] || 0) + 1;
    }
  }

  const deptById = Object.fromEntries(departments.map((d) => [d.id, d]));

  const enrichPatient = (p) => ({
    ...p,
    priorityTier: resolvePriorityTier(p),
    waitMins: p.bay_assigned_at
      ? minutesBetween(p.arrival_at, p.bay_assigned_at)
      : minutesBetween(p.arrival_at),
    priorityScore: computePriorityScore(p),
    waitPrediction: deptById[p.department_id]?.waitPrediction || {
      minMins: Math.max(2, p.predicted_wait_mins - 4),
      maxMins: p.predicted_wait_mins + 4,
      pointMins: p.predicted_wait_mins,
      confidence: 'medium',
      label: `${Math.max(2, p.predicted_wait_mins - 4)}-${p.predicted_wait_mins + 4} min, medium confidence`,
    },
  });

  const patients = rawPatients
    .map(enrichPatient)
    .sort((a, b) => b.priorityScore - a.priorityScore);

  const waitingPatients = patients.filter((p) =>
    ['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status)
  );
  const avgWaitMins =
    waitingPatients.length > 0
      ? Math.round(waitingPatients.reduce((acc, p) => acc + p.waitMins, 0) / waitingPatients.length)
      : 0;

  const totalBays = bays.length;
  const availableBays = bays.filter((b) => b.status === 'AVAILABLE').length;
  const cleaningBays = bays.filter((b) => b.status === 'CLEANING').length;
  const occupiedBays = bays.filter((b) => b.status === 'OCCUPIED').length;

  const hospitalCrowdingIndex = Math.round(
    departments.reduce((sum, d) => sum + d.crowdingScore, 0) / Math.max(1, departments.length)
  );

  const recentArrivalsAvg =
    arrivalLogs.length > 0
      ? Math.round(arrivalLogs.reduce((s, l) => s + l.arrival_count, 0) / arrivalLogs.length)
      : patients.length;

  const forecast = await predictionService.forecastDemand({
    metrics: departments,
    appointments: appointments.filter((a) => a.status === 'booked'),
    recentArrivalsCount: recentArrivalsAvg,
    horizonHours: 8,
  });

  const hospitals = rawHospitals.map((h) => ({
    ...h,
    avg_wait_mins: h.is_pilot ? avgWaitMins : h.avg_wait_mins,
    occupancy_pct: h.is_pilot ? Math.round((occupiedBays / Math.max(1, totalBays)) * 100) : h.occupancy_pct,
    open_slots_today: h.is_pilot ? availableBays * 3 : h.open_slots_today,
  }));

  const measuredPatients = await Patient.find({
    hospitalId,
    actual_wait_mins: { $ne: null },
    predicted_wait_mins: { $gt: 0 },
  })
    .sort({ _id: -1 })
    .limit(50)
    .lean();

  const maeMins =
    measuredPatients.length > 0
      ? Number(
          (
            measuredPatients.reduce(
              (sum, p) => sum + Math.abs(p.predicted_wait_mins - p.actual_wait_mins),
              0
            ) / measuredPatients.length
          ).toFixed(2)
        )
      : 0;
  const withinRangeCount = measuredPatients.filter(
    (p) => Math.abs(p.predicted_wait_mins - p.actual_wait_mins) <= 5
  ).length;
  const predictionAccuracy = {
    sampleCount: measuredPatients.length,
    maeMins,
    withinRangePct:
      measuredPatients.length > 0
        ? Math.round((withinRangeCount / measuredPatients.length) * 100)
        : 100,
    recentComparisons: measuredPatients.slice(0, 6).map((p) => ({
      patientId: p.id,
      departmentId: p.department_id,
      predictedMins: p.predicted_wait_mins,
      actualMins: p.actual_wait_mins,
      absErrorMins: Math.abs(p.predicted_wait_mins - p.actual_wait_mins),
    })),
  };

  const enrichedAppointments = appointments.map((a) => ({
    ...a,
    noShowPrediction: predictAppointmentNoShow(a),
  }));
  const overbookingSuggestions = generateOverbookingSuggestions(appointments, departments);

  return {
    timestamp: new Date().toISOString(),
    summary: {
      activePatients: patients.length,
      waitingCount: waitingPatients.length,
      avgWaitMins,
      hospitalCrowdingIndex,
      availableBays,
      cleaningBays,
      occupiedBays,
      totalBays,
      potentialWaitSavingsMins: recommendations.reduce((s, r) => s + r.waitSavingsMins, 0),
      scheduledAppointments: appointments.filter((a) => a.status === 'booked').length,
    },
    hospitalId,
    predictionAccuracy,
    overbookingSuggestions,
    departments,
    bays,
    resources: allResources,
    queueEntries,
    clinicians: clinicians.map((c) => ({ ...c, currentLoad: clinicianLoad[c.id] || 0 })),
    patients,
    dischargedRecent: dischargedRecent.map(enrichPatient),
    recommendations,
    forecast,
    appointments: enrichedAppointments.map((a) => ({
      ...a,
      phone: maskPhone(a.phone),
    })),
    hospitals,
    events: events.map((e) => ({ ...e, id: e._id.toString() })),
  };
}

export function createApp(io = null) {
  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: false, // allow Leaflet OpenStreetMap tiles & inline styles
    })
  );
  const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (process.env.VERCEL_URL) {
    allowedOrigins.push(`https://${process.env.VERCEL_URL}`);
  }

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.length === 0) return callback(null, true);
        if (allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      max: process.env.NODE_ENV === 'test' ? 5000 : 300,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
  app.use(express.json({ limit: '256kb' }));
  app.use(optionalAuth);

  // Audit log middleware for mutating API requests
  app.use('/api', (req, res, next) => {
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 500) {
          AuditLog.create({
            hospitalId: req.user?.hospitalId || 'hosp-pilot',
            actorId: req.user?.sub || 'anonymous',
            actorEmail: req.user?.email || 'anonymous@careflow.org',
            actorRole: req.user?.role || 'PUBLIC',
            action: `${req.method} ${req.path}`,
            resourceType: req.path.split('/')[1] || 'api',
            resourceId: req.params?.id || null,
            ip: req.ip || '',
            timestamp: new Date().toISOString(),
          }).catch(() => {});
        }
      });
    }
    next();
  });

  async function broadcastSnapshot() {
    if (!io) return;
    const snap = await buildSnapshot();
    io.emit('snapshot', snap);
  }

  async function logEvent({
    patientId = null,
    eventType,
    fromDept = null,
    toDept = null,
    summary,
    actor = 'CareFlow System',
  }) {
    await HandoffEvent.create({
      patient_id: patientId,
      event_type: eventType,
      from_dept: fromDept,
      to_dept: toDept,
      summary,
      actor,
      created_at: new Date().toISOString(),
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'careflow-api',
      predictionModel: predictionService.getModelMetadata(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRouter());

  app.get(
    '/api/audit-logs',
    requireAuth,
    requireRole('HOSPITAL_ADMIN', 'SUPER_ADMIN', 'COORDINATOR'),
    async (req, res) => {
      const logs = await AuditLog.find({ hospitalId: req.user.hospitalId || 'hosp-pilot' })
        .sort({ _id: -1 })
        .limit(50)
        .lean();
      res.json({ logs });
    }
  );

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.get('/api/snapshot', async (req, res) => {
    const hospitalId = typeof req.query.hospitalId === 'string' ? req.query.hospitalId : req.user?.hospitalId || 'hosp-pilot';
    res.json(await buildSnapshot(hospitalId));
  });

  app.get('/api/queue/position/:patientId', async (req, res) => {
    const snap = await buildSnapshot('hosp-pilot');
    const waiting = snap.patients.filter((p) => ['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status));
    const idx = waiting.findIndex((p) => p.id.toUpperCase() === req.params.patientId.toUpperCase());
    if (idx !== -1) {
      const patient = waiting[idx];
      const dept = snap.departments.find((d) => d.id === patient.department_id);
      return res.json({
        patientId: patient.id,
        position: idx + 1,
        totalWaiting: waiting.length,
        estimatedWaitMins: Math.max(4, dept ? dept.estimatedWaitMins : patient.predicted_wait_mins),
        priorityTier: patient.priorityTier,
        departmentId: patient.department_id,
        departmentName: dept?.name || patient.department_id,
        status: patient.status,
      });
    }
    const active = snap.patients.find((p) => p.id.toUpperCase() === req.params.patientId.toUpperCase());
    if (!active) return res.status(404).json({ error: 'Patient not found in active queue.' });
    return res.json({
      patientId: active.id,
      position: 0,
      totalWaiting: waiting.length,
      estimatedWaitMins: 0,
      priorityTier: active.priorityTier,
      departmentId: active.department_id,
      bayId: active.bay_id,
      status: active.status,
    });
  });

  app.post('/api/routing/preview', validateBody(routingPreviewSchema), async (req, res) => {
    const recommendation = await recommendRouting(req.validated);
    res.json(recommendation);
  });

  app.post('/api/patients', validateBody(createPatientSchema), async (req, res) => {
    const {
      name,
      age,
      chief_complaint,
      esi_level,
      vitals,
      autoAssign,
      priority_tier,
      is_pregnant,
      notes,
    } = req.validated;

    const now = new Date().toISOString();
    const id = nextUniqueId('CF');
    const mrn = nextUniqueId('MRN');
    const rec = await recommendRouting({ chief_complaint, age, esi_level });
    const resolvedTier = resolvePriorityTier({ priority_tier, is_pregnant, age, esi_level });

    const canAssignNow = Boolean(autoAssign && rec.recommendedBayId);
    const status = canAssignNow ? 'IN_TREATMENT' : 'WAITING_BAY';
    const bayId = canAssignNow ? rec.recommendedBayId : null;
    const clinicianId = canAssignNow ? rec.recommendedClinicianId : null;

    await Patient.create({
      id,
      hospitalId: req.user?.hospitalId || 'hosp-pilot',
      name: name.trim(),
      age,
      mrn,
      chief_complaint: chief_complaint.trim(),
      esi_level,
      vitals,
      status,
      department_id: rec.recommendedDeptId,
      bay_id: bayId,
      clinician_id: clinicianId,
      arrival_at: now,
      triage_at: now,
      bay_assigned_at: canAssignNow ? now : null,
      discharged_at: null,
      predicted_wait_mins: canAssignNow ? 0 : rec.estimatedWaitMins,
      priority_tier: resolvedTier,
      is_pregnant,
      routing_reason: rec.reason,
      notes,
    });

    if (!canAssignNow) {
      await QueueEntry.create({
        id: `Q-${id.replace('CF-', '')}`,
        hospitalId: req.user?.hospitalId || 'hosp-pilot',
        patient_id: id,
        department_id: rec.recommendedDeptId,
        priority: computePriorityScore({ esi_level, age, is_pregnant, priority_tier: resolvedTier, arrival_at: now }),
        esi_level,
        priority_tier: resolvedTier,
        arrival_at: now,
        predicted_wait_mins: rec.estimatedWaitMins,
        status: 'waiting',
      });
    }

    if (canAssignNow && bayId) {
      await Bay.updateOne({ id: bayId }, { status: 'OCCUPIED', patient_id: id, updated_at: now });
      await logEvent({
        patientId: id,
        eventType: 'BAY_ASSIGNED',
        toDept: rec.recommendedDeptId,
        summary: `${name.trim()} (ESI ${esi_level}) auto-routed to ${rec.recommendedDeptName} (${bayId}).`,
        actor: req.user?.name || 'CareFlow Intake',
      });
    } else {
      await logEvent({
        patientId: id,
        eventType: 'TRIAGED',
        toDept: rec.recommendedDeptId,
        summary: `${name.trim()} (ESI ${esi_level}) queued in ${rec.recommendedDeptName}; est. wait ${rec.estimatedWaitMins}m.`,
        actor: req.user?.name || 'CareFlow Intake',
      });
    }

    await broadcastSnapshot();
    res.status(201).json({ id, recommendation: rec, snapshot: await buildSnapshot() });
  });

  app.post('/api/patients/:id/assign', validateBody(assignPatientSchema), async (req, res) => {
    const { id } = req.params;
    const { departmentId, bayId, clinicianId } = req.validated;

    const patient = await Patient.findOne({ id });
    if (!patient) return res.status(404).json({ error: 'Patient not found.' });

    const now = new Date().toISOString();
    const targetDeptId = departmentId || patient.department_id;

    if (patient.bay_id && patient.bay_id !== bayId) {
      await Bay.updateOne({ id: patient.bay_id }, { status: 'CLEANING', patient_id: null, updated_at: now });
    }

    let chosenBayId = bayId || null;
    if (!chosenBayId) {
      const openBay = await Bay.findOne({ department_id: targetDeptId, status: 'AVAILABLE' })
        .sort({ acuity_capable: -1 })
        .lean();
      chosenBayId = openBay?.id || null;
    }

    if (chosenBayId) {
      const bay = await Bay.findOne({ id: chosenBayId });
      if (!bay) return res.status(404).json({ error: 'Target room not found.' });
      if (bay.status === 'OCCUPIED' && bay.patient_id && bay.patient_id !== id) {
        return res.status(409).json({ error: `Room ${chosenBayId} is currently occupied.` });
      }
      bay.status = 'OCCUPIED';
      bay.patient_id = id;
      bay.updated_at = now;
      await bay.save();
    }

    const prevDept = patient.department_id;
    patient.department_id = targetDeptId;
    patient.bay_id = chosenBayId;
    if (clinicianId !== undefined) patient.clinician_id = clinicianId;
    patient.status = chosenBayId ? 'IN_TREATMENT' : 'WAITING_BAY';
    if (!patient.triage_at) patient.triage_at = now;
    patient.bay_assigned_at = chosenBayId ? patient.bay_assigned_at || now : null;
    if (chosenBayId && patient.actual_wait_mins == null) {
      patient.actual_wait_mins = minutesBetween(patient.arrival_at, now);
    }
    await patient.save();

    await logEvent({
      patientId: id,
      eventType: prevDept !== targetDeptId ? 'TRANSFERRED' : 'BAY_ASSIGNED',
      fromDept: prevDept,
      toDept: targetDeptId,
      summary: chosenBayId
        ? `${patient.name} assigned to ${chosenBayId} (${targetDeptId.toUpperCase()}).`
        : `${patient.name} transferred to ${targetDeptId.toUpperCase()} queue.`,
      actor: req.user?.name || 'Clinic Coordinator',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.patch('/api/patients/:id/status', validateBody(statusUpdateSchema), async (req, res) => {
    const { id } = req.params;
    const { status } = req.validated;

    const patient = await Patient.findOne({ id });
    if (!patient) return res.status(404).json({ error: 'Patient not found.' });

    const now = new Date().toISOString();

    if (status === 'DISCHARGED') {
      const freedBay = patient.bay_id;
      if (freedBay) {
        await Bay.updateOne({ id: freedBay }, { status: 'CLEANING', patient_id: null, updated_at: now });
      }
      patient.status = 'DISCHARGED';
      patient.bay_id = null;
      patient.discharged_at = now;
      await patient.save();

      await logEvent({
        patientId: id,
        eventType: 'DISCHARGED',
        fromDept: patient.department_id,
        summary: `${patient.name} checked out; ${freedBay || 'queue slot'} released for turnover.`,
        actor: req.user?.name || 'Checkout Desk',
      });
    } else {
      patient.status = status;
      await patient.save();
      await logEvent({
        patientId: id,
        eventType: status === 'READY_DISCHARGE' ? 'DISCHARGE_READY' : 'ROUTED',
        fromDept: patient.department_id,
        summary: `${patient.name} status updated to ${status.replaceAll('_', ' ')}.`,
        actor: req.user?.name || 'Clinical Team',
      });
    }

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.post('/api/recommendations/:id/apply', async (req, res) => {
    const { id } = req.params;
    const recommendations = await generateLoadBalanceRecommendations();
    const rec = recommendations.find((r) => r.id === id);
    if (!rec) return res.status(404).json({ error: 'Recommendation is no longer active.' });

    const now = new Date().toISOString();

    if (rec.type === 'COMPLETE_DISCHARGE') {
      if (rec.toBayId) {
        await Bay.updateOne({ id: rec.toBayId }, { status: 'AVAILABLE', patient_id: null, updated_at: now });
      }
      await Patient.updateOne(
        { id: rec.patientId },
        { status: 'DISCHARGED', bay_id: null, discharged_at: now }
      );
      await logEvent({
        patientId: rec.patientId,
        eventType: 'DISCHARGED',
        fromDept: rec.fromDeptId,
        summary: `CareFlow fast-checkout completed for ${rec.patientName}; ${rec.toBayId} is now AVAILABLE.`,
        actor: 'CareFlow Auto-Flow',
      });
    } else if (rec.type === 'REROUTE_PATIENT') {
      const bay = await Bay.findOne({ id: rec.toBayId, status: 'AVAILABLE' }).lean();
      const assignedBay = bay ? bay.id : null;

      if (assignedBay) {
        await Bay.updateOne(
          { id: assignedBay },
          { status: 'OCCUPIED', patient_id: rec.patientId, updated_at: now }
        );
      }
      await Patient.updateOne(
        { id: rec.patientId },
        {
          department_id: rec.toDeptId,
          bay_id: assignedBay,
          ...(rec.toClinicianId ? { clinician_id: rec.toClinicianId } : {}),
          status: assignedBay ? 'IN_TREATMENT' : 'WAITING_BAY',
          bay_assigned_at: assignedBay ? now : null,
          routing_reason: `CareFlow Queue Optimization: ${rec.rationale}`,
        }
      );

      await logEvent({
        patientId: rec.patientId,
        eventType: 'TRANSFERRED',
        fromDept: rec.fromDeptId,
        toDept: rec.toDeptId,
        summary: `${rec.patientName} rerouted ${rec.fromDeptCode} → ${rec.toDeptName} (${assignedBay || 'queue'}), saving ~${rec.waitSavingsMins}m.`,
        actor: 'CareFlow Engine',
      });
    }

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.patch('/api/bays/:id', validateBody(bayStatusSchema), async (req, res) => {
    const { id } = req.params;
    const { status } = req.validated;

    const bay = await Bay.findOne({ id });
    if (!bay) return res.status(404).json({ error: 'Room not found.' });
    if (bay.status === 'OCCUPIED' && bay.patient_id) {
      return res.status(409).json({ error: 'Cannot change status of an occupied room while patient is assigned.' });
    }

    bay.status = status;
    bay.patient_id = null;
    bay.updated_at = new Date().toISOString();
    await bay.save();

    await logEvent({
      eventType: 'ROUTED',
      toDept: bay.department_id,
      summary: `${bay.label} marked ${status} by Clinic Operations.`,
      actor: req.user?.name || 'Room Turnover',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.get('/api/appointments/slots', async (req, res) => {
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : 'ALL';
    const doctorId = typeof req.query.doctorId === 'string' ? req.query.doctorId : 'ALL';
    const slots = await findAvailableAppointmentSlots({ departmentId, doctorId });
    res.json({ slots });
  });

  app.get('/api/doctors/:id/availability', async (req, res) => {
    const data = await getDoctorAvailability(req.params.id);
    if (!data) return res.status(404).json({ error: 'Doctor not found.' });
    res.json(data);
  });

  app.get('/api/reminders', (_req, res) => {
    res.json({ reminders: reminderService.getRecentReminders() });
  });

  app.post('/api/appointments', validateBody(createAppointmentSchema), async (req, res) => {
    const { patient_name, age, phone, reason, department_id, clinician_id, scheduled_for, estimated_wait_mins } =
      req.validated;

    if (clinician_id && (await hasSlotConflict({ clinicianId: clinician_id, scheduledFor: scheduled_for, durationMins: 20 }))) {
      return res.status(409).json({
        error: 'Double-booking prevented: doctor already has an appointment in this time slot.',
      });
    }

    const id = nextUniqueId('APT');
    const now = new Date().toISOString();
    await Appointment.create({
      id,
      hospitalId: req.user?.hospitalId || 'hosp-pilot',
      patient_name: patient_name.trim(),
      age,
      phone: phone ? encryptField(phone) : '',
      reason: reason.trim(),
      department_id,
      clinician_id,
      scheduled_for,
      duration_mins: 20,
      status: 'booked',
      estimated_wait_mins,
      created_at: now,
    });

    const reminders = reminderService.sendBookingConfirmation({
      appointmentId: id,
      patientName: patient_name.trim(),
      phone: phone ? encryptField(phone) : '',
      scheduledFor: scheduled_for,
      departmentName: department_id.toUpperCase(),
    });

    await logEvent({
      eventType: 'ROUTED',
      toDept: department_id,
      summary: `Appointment ${id} scheduled for ${patient_name.trim()} in ${department_id.toUpperCase()} (${new Date(scheduled_for).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}).`,
      actor: req.user?.name || 'CareFlow Scheduling',
    });

    await broadcastSnapshot();
    res.status(201).json({ id, reminders, snapshot: await buildSnapshot() });
  });

  app.post('/api/appointments/:id/checkin', async (req, res) => {
    const { id } = req.params;
    const appt = await Appointment.findOne({ id });
    if (!appt) return res.status(404).json({ error: 'Appointment not found.' });

    const now = new Date().toISOString();
    const patientId = nextUniqueId('CF');
    const mrn = nextUniqueId('MRN');

    const openBay = await Bay.findOne({ department_id: appt.department_id, kind: { $in: ['room', 'bed'] }, status: 'AVAILABLE' })
      .sort({ acuity_capable: -1 })
      .lean();

    const status = openBay ? 'IN_TREATMENT' : 'WAITING_BAY';
    await Patient.create({
      id: patientId,
      hospitalId: appt.hospitalId || 'hosp-pilot',
      name: appt.patient_name,
      age: appt.age,
      mrn,
      chief_complaint: appt.reason,
      esi_level: 4,
      vitals: { hr: 80, bp: '120/78', spo2: 99, temp: 36.8, rr: 16 },
      status,
      department_id: appt.department_id,
      bay_id: openBay?.id || null,
      clinician_id: appt.clinician_id,
      arrival_at: now,
      triage_at: now,
      bay_assigned_at: openBay ? now : null,
      predicted_wait_mins: openBay ? 0 : appt.estimated_wait_mins,
      routing_reason: `Checked in from scheduled appointment ${appt.id}`,
    });

    if (openBay) {
      await Bay.updateOne({ id: openBay.id }, { status: 'OCCUPIED', patient_id: patientId, updated_at: now });
    } else {
      await QueueEntry.create({
        id: `Q-${patientId.replace('CF-', '')}`,
        hospitalId: appt.hospitalId || 'hosp-pilot',
        patient_id: patientId,
        department_id: appt.department_id,
        priority: 90,
        esi_level: 4,
        arrival_at: now,
        predicted_wait_mins: appt.estimated_wait_mins,
        status: 'waiting',
      });
    }

    appt.status = 'checked-in';
    await appt.save();

    await logEvent({
      patientId,
      eventType: openBay ? 'BAY_ASSIGNED' : 'TRIAGED',
      toDept: appt.department_id,
      summary: `Appointment ${appt.id} (${appt.patient_name}) checked in → ${openBay ? openBay.id : 'priority queue'}.`,
      actor: req.user?.name || 'Front Desk Check-In',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.patch('/api/patients/:id/priority', validateBody(priorityReorderSchema), async (req, res) => {
    const { id } = req.params;
    const patient = await Patient.findOne({ id });
    if (!patient) return res.status(404).json({ error: 'Patient not found.' });

    patient.manual_priority_boost = (patient.manual_priority_boost || 0) + req.validated.delta;
    await patient.save();

    await logEvent({
      patientId: id,
      eventType: 'ROUTED',
      toDept: patient.department_id,
      summary: `Queue order adjusted (${req.validated.delta > 0 ? 'prioritized' : 'deprioritized'}) for ${patient.name}.`,
      actor: req.user?.name || 'Receptionist',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.patch('/api/appointments/:id', validateBody(appointmentUpdateSchema), async (req, res) => {
    const { id } = req.params;
    const appt = await Appointment.findOne({ id });
    if (!appt) return res.status(404).json({ error: 'Appointment not found.' });

    const { status, scheduled_for, clinician_id, department_id } = req.validated;
    const targetClinician = clinician_id !== undefined ? clinician_id : appt.clinician_id;
    const targetTime = scheduled_for || appt.scheduled_for;

    if (
      (scheduled_for || clinician_id !== undefined) &&
      targetClinician &&
      (await hasSlotConflict({
        clinicianId: targetClinician,
        scheduledFor: targetTime,
        durationMins: appt.duration_mins || 20,
        excludeAppointmentId: id,
      }))
    ) {
      return res.status(409).json({
        error: 'Double-booking prevented: target slot conflicts with another appointment.',
      });
    }

    if (status) appt.status = status;
    if (scheduled_for) appt.scheduled_for = scheduled_for;
    if (clinician_id !== undefined) appt.clinician_id = clinician_id;
    if (department_id) appt.department_id = department_id;
    await appt.save();

    if (scheduled_for) {
      reminderService.sendRescheduleNotice({
        appointmentId: appt.id,
        patientName: appt.patient_name,
        phone: appt.phone,
        scheduledFor: scheduled_for,
      });
      await logEvent({
        eventType: 'ROUTED',
        toDept: appt.department_id,
        summary: `Appointment ${appt.id} (${appt.patient_name}) rescheduled to ${new Date(scheduled_for).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`,
        actor: req.user?.name || 'Patient / Scheduling',
      });
    } else if (status === 'cancelled') {
      reminderService.sendCancellationNotice({
        appointmentId: appt.id,
        patientName: appt.patient_name,
        phone: appt.phone,
      });
    } else if (status === 'in-consult' || status === 'completed') {
      await logEvent({
        eventType: 'ROUTED',
        toDept: appt.department_id,
        summary: `Consultation ${status} for ${appt.patient_name} (${appt.id}).`,
        actor: req.user?.name || 'Attending Doctor',
      });
    }

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.patch('/api/departments/:id', validateBody(departmentSettingsSchema), async (req, res) => {
    const { id } = req.params;
    const dept = await Department.findOne({ id });
    if (!dept) return res.status(404).json({ error: 'Department not found.' });

    if (req.validated.avg_turnover_mins !== undefined) {
      dept.avg_turnover_mins = req.validated.avg_turnover_mins;
    }
    if (req.validated.diversion_status) {
      dept.diversion_status = req.validated.diversion_status;
    }
    await dept.save();

    await logEvent({
      eventType: 'ROUTED',
      toDept: id,
      summary: `Admin updated ${dept.name}: turnover ${dept.avg_turnover_mins}m, status ${dept.diversion_status}.`,
      actor: req.user?.name || 'Hospital Admin',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.get('/api/hospitals/discover', async (req, res) => {
    const {
      specialty = 'ALL',
      location = '',
      maxDistanceKm,
      sortBy = 'lowest_wait',
    } = req.query;

    const snap = await buildSnapshot('hosp-pilot');
    let list = [...snap.hospitals];

    if (specialty && specialty !== 'ALL') {
      list = list.filter((h) =>
        h.specialties.some((s) => s.toLowerCase().includes(String(specialty).toLowerCase()))
      );
    }

    if (location && String(location).trim()) {
      const q = String(location).trim().toLowerCase();
      list = list.filter(
        (h) =>
          h.name.toLowerCase().includes(q) ||
          (h.location || '').toLowerCase().includes(q) ||
          (h.address || '').toLowerCase().includes(q)
      );
    }

    if (maxDistanceKm !== undefined && maxDistanceKm !== '') {
      const maxDist = Number(maxDistanceKm);
      if (!Number.isNaN(maxDist)) {
        list = list.filter((h) => h.distance_km <= maxDist);
      }
    }

    list.sort((a, b) => {
      if (sortBy === 'distance') return a.distance_km - b.distance_km;
      if (sortBy === 'earliest_slot') {
        return (
          new Date(a.next_available_slot || Date.now()).getTime() -
          new Date(b.next_available_slot || Date.now()).getTime()
        );
      }
      return a.avg_wait_mins - b.avg_wait_mins;
    });

    res.json({ hospitals: list, count: list.length });
  });

  app.get('/api/billing', async (req, res) => {
    const hospitalId = typeof req.query.hospitalId === 'string' ? req.query.hospitalId : req.user?.hospitalId || 'hosp-pilot';
    res.json(await getHospitalBillingSummary(hospitalId));
  });

  app.patch('/api/billing/plan', async (req, res) => {
    const planTier = req.body?.planTier;
    const hospitalId = req.body?.hospitalId || req.user?.hospitalId || 'hosp-pilot';
    if (!PLAN_CATALOG[planTier]) {
      return res.status(400).json({ error: 'Invalid plan tier. Must be starter, growth, or enterprise.' });
    }
    const hospital = await Hospital.findOne({ id: hospitalId });
    if (!hospital) return res.status(404).json({ error: 'Hospital not found.' });

    hospital.plan_tier = planTier;
    await hospital.save();

    await logEvent({
      eventType: 'ROUTED',
      summary: `SaaS plan updated to ${PLAN_CATALOG[planTier].name} ($${PLAN_CATALOG[planTier].perAppointmentFeeUsd}/appt).`,
      actor: req.user?.name || 'Hospital Admin',
    });

    await broadcastSnapshot();
    res.json(await getHospitalBillingSummary(hospitalId));
  });

  app.post('/api/billing/invoices/:id/pay', async (req, res) => {
    const inv = await Invoice.findOne({ id: req.params.id });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });

    inv.status = 'paid';
    inv.paidAt = new Date().toISOString();
    await inv.save();

    await logEvent({
      eventType: 'ROUTED',
      summary: `Mock payment completed for invoice ${inv.id} ($${inv.totalUsd}).`,
      actor: req.user?.name || 'Billing Desk',
    });

    res.json(await getHospitalBillingSummary(inv.hospitalId));
  });

  app.post('/api/hospitals', validateBody(createHospitalSchema), async (req, res) => {
    const { name, distance_km, avg_wait_mins, open_slots_today, occupancy_pct, specialties, address } =
      req.validated;
    const id = `hosp-${Date.now().toString().slice(-5)}`;
    await Hospital.create({
      id,
      name: name.trim(),
      distance_km,
      is_pilot: false,
      avg_wait_mins,
      open_slots_today,
      occupancy_pct,
      specialties,
      address,
      tenant_status: 'ACTIVE',
    });

    await logEvent({
      eventType: 'ROUTED',
      summary: `Super Admin onboarded multi-tenant facility: ${name.trim()} (${open_slots_today} slots open).`,
      actor: req.user?.name || 'Super Admin',
    });

    await broadcastSnapshot();
    res.status(201).json({ id, snapshot: await buildSnapshot() });
  });

  app.patch('/api/clinicians/:id', validateBody(clinicianUpdateSchema), async (req, res) => {
    const { id } = req.params;
    const clinician = await Clinician.findOne({ id });
    if (!clinician) return res.status(404).json({ error: 'Clinician not found.' });

    const prevDept = clinician.department_id;
    const nextDept = req.validated.department_id || clinician.department_id;
    const nextStatus = req.validated.status || clinician.status;

    clinician.department_id = nextDept;
    clinician.status = nextStatus;
    await clinician.save();

    if (nextDept !== prevDept) {
      await logEvent({
        eventType: 'ROUTED',
        fromDept: prevDept,
        toDept: nextDept,
        summary: `Resource reallocation: ${clinician.name} (${clinician.role}) shifted ${prevDept.toUpperCase()} → ${nextDept.toUpperCase()}.`,
        actor: req.user?.name || 'Resource Coordinator',
      });
    }

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.post('/api/simulate/surge', async (_req, res) => {
    const now = new Date().toISOString();
    const surgePatients = [
      {
        name: 'Victor Alvarez',
        age: 61,
        chief_complaint: 'Acute chest tightness with dizziness',
        esi_level: 2,
        vitals: { hr: 116, bp: '164/96', spo2: 93, temp: 37.0, rr: 23 },
      },
      {
        name: 'Tessa Lindqvist',
        age: 11,
        chief_complaint: 'High fever and earache',
        esi_level: 3,
        vitals: { hr: 124, bp: '102/66', spo2: 98, temp: 39.1, rr: 22 },
      },
      {
        name: 'Owen Gallagher',
        age: 31,
        chief_complaint: 'Minor wrist sprain after fall',
        esi_level: 4,
        vitals: { hr: 76, bp: '120/76', spo2: 99, temp: 36.7, rr: 16 },
      },
    ];

    for (const sp of surgePatients) {
      const id = nextUniqueId('CF');
      const mrn = nextUniqueId('MRN');
      const rec = await recommendRouting(sp);
      await Patient.create({
        id,
        name: sp.name,
        age: sp.age,
        mrn,
        chief_complaint: sp.chief_complaint,
        esi_level: sp.esi_level,
        vitals: sp.vitals,
        status: 'WAITING_BAY',
        department_id: 'ed',
        arrival_at: now,
        triage_at: now,
        predicted_wait_mins: rec.estimatedWaitMins + 18,
        routing_reason: `Walk-in surge — CareFlow suggests ${rec.recommendedDeptName}`,
        notes: 'Walk-in surge wave arrival',
      });
    }

    await logEvent({
      eventType: 'SURGE_ALERT',
      toDept: 'ed',
      summary: 'Walk-In Surge: 3 new arrivals entered General OPD queue. CareFlow optimization updated.',
      actor: 'Clinic Intake',
    });

    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  app.post('/api/reset', async (_req, res) => {
    await seedHospitalData();
    await broadcastSnapshot();
    res.json(await buildSnapshot());
  });

  app.post('/api/queue/optimize', async (req, res) => {
    const hospitalId = req.user?.hospitalId || 'hosp-pilot';
    const result = await optimizeQueueFairness(hospitalId);
    for (const d of result.decisions) {
      await logEvent({
        patientId: d.patientId,
        eventType: 'ROUTED',
        summary: `Queue fairness reorder (${d.patientName}: #${d.previousRank} → #${d.newRank}): ${d.reason}`,
        actor: 'CareFlow Fairness Engine',
      });
    }
    await broadcastSnapshot();
    res.json({ ...result, snapshot: await buildSnapshot(hospitalId) });
  });

  const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
