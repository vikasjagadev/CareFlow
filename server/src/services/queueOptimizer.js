import { Bay, Clinician, Department, Patient, Appointment } from '../models/index.js';
import { estimatePredictiveWait } from './predictionService.js';

const ESI_BASE_WEIGHT = { 1: 1000, 2: 450, 3: 200, 4: 90, 5: 40 };

const KEYWORD_RULES = [
  {
    deptId: 'trauma',
    keywords: ['procedure', 'fracture', 'hemorrhage', 'sepsis', 'unresponsive', 'severe'],
    label: 'Urgent Procedure Suite indicator',
  },
  {
    deptId: 'cardiac',
    keywords: ['chest pain', 'chest tightness', 'substernal', 'palpitation', 'syncope', 'afib', 'cardiac', 'ecg', 'arrhythmia'],
    label: 'Cardiology Outpatient indicator',
  },
  {
    deptId: 'fast-track',
    keywords: ['laceration', 'suture', 'sprain', 'ankle', 'sore throat', 'earache', 'rash', 'uti', 'minor', 'cough', 'prescription'],
    label: 'Express Primary Care eligible',
  },
  {
    deptId: 'obs',
    keywords: ['rehydration', 'observation', 'post-op', 'lab review', 'iv fluids'],
    label: 'Diagnostics & Lab Wing eligible',
  },
];

export function minutesBetween(isoStart, isoEnd = new Date().toISOString()) {
  const diffMs = new Date(isoEnd).getTime() - new Date(isoStart).getTime();
  return Math.max(0, Math.round(diffMs / 60_000));
}

const TIER_WEIGHT = {
  emergency: 2000,
  elderly_pregnant: 1000,
  normal: 0,
};

export function resolvePriorityTier(patient) {
  if (patient.priority_tier === 'emergency' || Number(patient.esi_level) <= 2) {
    return 'emergency';
  }
  if (
    patient.priority_tier === 'elderly_pregnant' ||
    patient.is_pregnant ||
    Number(patient.age) >= 65
  ) {
    return 'elderly_pregnant';
  }
  return 'normal';
}

export function computePriorityScore(patient) {
  const tier = resolvePriorityTier(patient);
  const tierWeight = TIER_WEIGHT[tier] ?? 0;
  const base = ESI_BASE_WEIGHT[patient.esi_level] ?? 100;
  const waitMins = minutesBetween(patient.arrival_at);
  return tierWeight + base + waitMins * 3 + (patient.manual_priority_boost || 0);
}

export async function computeDepartmentMetrics(hospitalId = 'hosp-pilot') {
  const [depts, bays, patients, clinicians] = await Promise.all([
    Department.find({ hospitalId }).sort({ id: 1 }).lean(),
    Bay.find({ hospitalId, kind: { $in: ['room', 'bed'] } }).lean(),
    Patient.find({ hospitalId, status: { $ne: 'DISCHARGED' } }).lean(),
    Clinician.find({ hospitalId }).lean(),
  ]);

  return depts.map((dept) => {
    const deptBays = bays.filter((b) => b.department_id === dept.id);
    const deptPatients = patients.filter((p) => p.department_id === dept.id);
    const deptClinicians = clinicians.filter((c) => c.department_id === dept.id);

    const occupiedBays = deptBays.filter((b) => b.status === 'OCCUPIED').length;
    const cleaningBays = deptBays.filter((b) => b.status === 'CLEANING').length;
    const availableBays = deptBays.filter((b) => b.status === 'AVAILABLE').length;
    const queuedPatients = deptPatients.filter((p) =>
      ['WAITING_TRIAGE', 'WAITING_BAY'].includes(p.status)
    );
    const readyDischarge = deptPatients.filter((p) => p.status === 'READY_DISCHARGE').length;

    const totalBays = Math.max(1, deptBays.length);
    const occupancyPct = Math.round((occupiedBays / totalBays) * 100);

    const queuePressure = Math.min(35, queuedPatients.length * 9);
    const cleaningDrag = Math.min(15, cleaningBays * 5);
    const crowdingScore = Math.min(100, Math.round(occupancyPct * 0.65 + queuePressure + cleaningDrag));

    const availableClinicians = deptClinicians.filter((c) => c.status !== 'BREAK').length;
    const avgConsultMins =
      deptClinicians.length > 0
        ? Math.round(
            deptClinicians.reduce((s, c) => s + (c.avg_consult_mins || dept.avg_turnover_mins), 0) /
              deptClinicians.length
          )
        : dept.avg_turnover_mins;

    const currentDelayMins =
      queuedPatients.length > 0
        ? Math.max(
            0,
            Math.round(
              queuedPatients.reduce((s, p) => s + minutesBetween(p.arrival_at), 0) /
                queuedPatients.length -
                15
            )
          )
        : 0;

    const waitPrediction = estimatePredictiveWait({
      queueLength: queuedPatients.length,
      doctorAvgConsultMins: avgConsultMins,
      currentDelayMins,
      historicalNoShowRate: 0.125,
      hourOfDay: new Date().getHours(),
      cliniciansCount: availableClinicians,
      openRooms: availableBays,
    });

    const estimatedWaitMins = waitPrediction.pointMins;

    let loadState = 'OPTIMAL';
    if (crowdingScore >= 75 || occupancyPct >= 85) loadState = 'CRITICAL';
    else if (crowdingScore >= 52 || occupancyPct >= 68) loadState = 'ELEVATED';

    return {
      ...dept,
      occupiedBays,
      cleaningBays,
      availableBays,
      totalBays: deptBays.length,
      queuedCount: queuedPatients.length,
      readyDischargeCount: readyDischarge,
      activePatientsCount: deptPatients.length,
      occupancyPct,
      crowdingScore,
      estimatedWaitMins,
      waitPrediction,
      loadState,
      cliniciansAvailable: availableClinicians,
    };
  });
}

export async function recommendRouting({ chief_complaint = '', age = 35, esi_level = 3, hospitalId = 'hosp-pilot' }) {
  const [metrics, bays, clinicians, activePatients] = await Promise.all([
    computeDepartmentMetrics(hospitalId),
    Bay.find({ hospitalId, kind: { $in: ['room', 'bed'] }, status: 'AVAILABLE' }).lean(),
    Clinician.find({ hospitalId }).lean(),
    Patient.find({ hospitalId, status: { $ne: 'DISCHARGED' }, clinician_id: { $ne: null } }).lean(),
  ]);

  const byId = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const clinicianLoad = {};
  for (const p of activePatients) {
    clinicianLoad[p.clinician_id] = (clinicianLoad[p.clinician_id] || 0) + 1;
  }

  const complaintLower = chief_complaint.toLowerCase();
  let targetDeptId = 'ed';
  let reason = 'Standard General Outpatient routing';

  if (Number(age) < 16 && byId['pediatrics']) {
    targetDeptId = 'pediatrics';
    reason = 'Pediatric age (<16) routed to Pediatrics Outpatient';
  } else if (Number(esi_level) === 1) {
    targetDeptId = 'trauma';
    reason = 'Urgency 1 priority routed directly to Urgent Procedure Suite';
  } else {
    for (const rule of KEYWORD_RULES) {
      if (rule.keywords.some((kw) => complaintLower.includes(kw))) {
        if (rule.deptId === 'fast-track' && Number(esi_level) <= 2) continue;
        targetDeptId = rule.deptId;
        reason = `${rule.label} matched`;
        break;
      }
    }
  }

  const edMetric = byId['ed'];
  if (targetDeptId === 'ed' && edMetric && edMetric.loadState !== 'OPTIMAL' && Number(esi_level) >= 4) {
    if (byId['fast-track']?.availableBays > 0) {
      targetDeptId = 'fast-track';
      reason = 'General OPD congested — low-acuity visit diverted to Express Primary Care';
    }
  }

  const chosenDept = byId[targetDeptId] || edMetric;
  const matchingBays = bays
    .filter((b) => b.department_id === chosenDept.id && b.acuity_capable <= Number(esi_level))
    .sort((a, b) => b.acuity_capable - a.acuity_capable);

  const fallbackBays = bays.filter((b) => b.department_id === chosenDept.id);
  const recommendedBay = matchingBays[0] || fallbackBays[0] || null;

  const deptClinicians = clinicians
    .filter((c) => c.department_id === chosenDept.id && c.status !== 'BREAK')
    .map((c) => ({ ...c, load: clinicianLoad[c.id] || 0 }))
    .sort((a, b) => a.load - b.load);

  const recommendedClinician = deptClinicians[0] || null;
  const edWait = edMetric ? edMetric.estimatedWaitMins : 25;
  const chosenWait = recommendedBay ? 3 : chosenDept.estimatedWaitMins;
  const waitSavingsMins = Math.max(0, edWait - chosenWait);

  return {
    recommendedDeptId: chosenDept.id,
    recommendedDeptName: chosenDept.name,
    recommendedBayId: recommendedBay?.id || null,
    recommendedBayLabel: recommendedBay?.label || null,
    recommendedClinicianId: recommendedClinician?.id || null,
    recommendedClinicianName: recommendedClinician?.name || null,
    estimatedWaitMins: chosenWait,
    waitSavingsMins,
    reason,
  };
}

export async function generateLoadBalanceRecommendations(hospitalId = 'hosp-pilot') {
  const [metrics, waitingPatients, dischargeReady] = await Promise.all([
    computeDepartmentMetrics(hospitalId),
    Patient.find({ hospitalId, status: { $in: ['WAITING_TRIAGE', 'WAITING_BAY'] } })
      .sort({ esi_level: 1, arrival_at: 1 })
      .lean(),
    Patient.find({ hospitalId, status: 'READY_DISCHARGE', bay_id: { $ne: null } }).lean(),
  ]);

  const byId = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const suggestions = [];

  for (const patient of waitingPatients) {
    const currentDept = byId[patient.department_id];
    const rec = await recommendRouting(patient);

    if (rec.recommendedDeptId !== patient.department_id && rec.recommendedBayId) {
      suggestions.push({
        id: `rec-${patient.id}-${rec.recommendedDeptId}`,
        type: 'REROUTE_PATIENT',
        patientId: patient.id,
        patientName: patient.name,
        esiLevel: patient.esi_level,
        fromDeptId: patient.department_id,
        fromDeptCode: currentDept?.code || patient.department_id.toUpperCase(),
        toDeptId: rec.recommendedDeptId,
        toDeptName: rec.recommendedDeptName,
        toBayId: rec.recommendedBayId,
        toClinicianId: rec.recommendedClinicianId,
        waitSavingsMins: Math.max(8, rec.waitSavingsMins || (currentDept?.estimatedWaitMins || 20) - rec.estimatedWaitMins),
        rationale: rec.reason,
      });
    }
  }

  for (const p of dischargeReady) {
    suggestions.push({
      id: `rec-discharge-${p.id}`,
      type: 'COMPLETE_DISCHARGE',
      patientId: p.id,
      patientName: p.name,
      esiLevel: p.esi_level,
      fromDeptId: p.department_id,
      fromDeptCode: byId[p.department_id]?.code || p.department_id.toUpperCase(),
      toDeptId: 'DISCHARGED',
      toDeptName: 'Checkout Complete',
      toBayId: p.bay_id,
      toClinicianId: null,
      waitSavingsMins: 14,
      rationale: `Free ${p.bay_id} immediately — patient cleared for outpatient checkout`,
    });
  }

  return suggestions;
}

export async function hasSlotConflict({
  clinicianId,
  scheduledFor,
  durationMins = 20,
  excludeAppointmentId = null,
}) {
  if (!clinicianId) return false;
  const targetStart = new Date(scheduledFor).getTime();
  const targetEnd = targetStart + durationMins * 60_000;

  const active = await Appointment.find({
    clinician_id: clinicianId,
    status: { $in: ['booked', 'checked-in', 'in-consult'] },
    ...(excludeAppointmentId ? { id: { $ne: excludeAppointmentId } } : {}),
  }).lean();

  return active.some((appt) => {
    const start = new Date(appt.scheduled_for).getTime();
    const end = start + (appt.duration_mins || 20) * 60_000;
    return targetStart < end && targetEnd > start;
  });
}

export async function findAvailableAppointmentSlots({
  departmentId = 'ALL',
  doctorId = 'ALL',
  hospitalId = 'hosp-pilot',
} = {}) {
  const [metrics, clinicians, activeAppts] = await Promise.all([
    computeDepartmentMetrics(hospitalId),
    Clinician.find({ hospitalId, status: { $ne: 'BREAK' } }).lean(),
    Appointment.find({
      hospitalId,
      status: { $in: ['booked', 'checked-in', 'in-consult'] },
    }).lean(),
  ]);

  const deptById = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const now = Date.now();
  const startMs = Math.ceil(now / (30 * 60_000)) * (30 * 60_000);
  const slots = [];

  let targetClinicians =
    departmentId && departmentId !== 'ALL'
      ? clinicians.filter((c) => c.department_id === departmentId)
      : clinicians.filter((c) => c.department_id !== 'trauma');

  if (doctorId && doctorId !== 'ALL') {
    targetClinicians = targetClinicians.filter((c) => c.id === doctorId);
  }

  for (let step = 0; step < 8; step++) {
    const slotMs = startMs + step * 30 * 60_000;
    const slotIso = new Date(slotMs).toISOString();

    for (const cl of targetClinicians) {
      const duration = cl.avg_consult_mins || 20;
      const slotEndMs = slotMs + duration * 60_000;
      const conflict = activeAppts.some((b) => {
        if (b.clinician_id !== cl.id) return false;
        const bStart = new Date(b.scheduled_for).getTime();
        const bEnd = bStart + (b.duration_mins || 20) * 60_000;
        return slotMs < bEnd && slotEndMs > bStart;
      });
      if (conflict) continue;

      const dept = deptById[cl.department_id];
      if (!dept) continue;

      slots.push({
        slotId: `${cl.id}-${step}`,
        departmentId: dept.id,
        departmentName: dept.name,
        departmentCode: dept.code,
        clinicianId: cl.id,
        clinicianName: cl.name,
        clinicianRole: cl.role,
        specialty: cl.specialty || dept.name,
        workingHours: cl.working_hours || '08:00-17:00',
        durationMins: duration,
        scheduledFor: slotIso,
        estimatedWaitMins: Math.max(3, Math.round(dept.estimatedWaitMins * 0.4)),
        availableBays: dept.availableBays,
      });
    }
  }

  const ranked = slots
    .sort((a, b) => {
      const wDiff = a.estimatedWaitMins - b.estimatedWaitMins;
      if (wDiff !== 0) return wDiff;
      return new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime();
    })
    .slice(0, 16);

  if (ranked.length > 0) {
    ranked[0].isRecommendedLowestWait = true;
    ranked[0].recommendationReason = `Lowest expected wait (~${ranked[0].estimatedWaitMins}m) with ${ranked[0].availableBays} open room(s)`;
  }

  return ranked;
}

/**
 * Queue Reordering: Priority + Fairness Balancing
 * ----------------------------------------------
 * Prevents starvation of lower-priority patients waiting >= 25 minutes by
 * applying a bounded fairness boost, while strictly preserving Emergency
 * tier precedence. Returns an explicit explanation for every reorder decision.
 */
export async function optimizeQueueFairness(hospitalId = 'hosp-pilot') {
  const waiting = await Patient.find({
    hospitalId,
    status: { $in: ['WAITING_TRIAGE', 'WAITING_BAY'] },
  });

  if (waiting.length === 0) {
    return { reorderedCount: 0, decisions: [] };
  }

  const beforeOrder = [...waiting]
    .map((p) => ({ doc: p, score: computePriorityScore(p) }))
    .sort((a, b) => b.score - a.score);

  const beforeRankMap = Object.fromEntries(beforeOrder.map((item, idx) => [item.doc.id, idx + 1]));
  const decisions = [];

  for (const item of beforeOrder) {
    const p = item.doc;
    const tier = resolvePriorityTier(p);
    const waitMins = minutesBetween(p.arrival_at);

    // Fairness guard: boost non-emergency patients waiting >= 25m who haven't been boosted yet
    if (tier !== 'emergency' && waitMins >= 25 && (p.manual_priority_boost || 0) < 120) {
      p.manual_priority_boost = (p.manual_priority_boost || 0) + 120;
      await p.save();
      decisions.push({
        patientId: p.id,
        patientName: p.name,
        priorityTier: tier,
        waitMins,
        previousRank: beforeRankMap[p.id],
        boostApplied: 120,
        reason: `Fairness anti-starvation boost (+120 pts): waited ${waitMins}m (≥25m threshold) while keeping Emergency patients ahead.`,
      });
    }
  }

  const afterOrder = [...waiting]
    .map((p) => ({ doc: p, score: computePriorityScore(p) }))
    .sort((a, b) => b.score - a.score);

  const afterRankMap = Object.fromEntries(afterOrder.map((item, idx) => [item.doc.id, idx + 1]));
  for (const d of decisions) {
    d.newRank = afterRankMap[d.patientId];
  }

  return {
    reorderedCount: decisions.length,
    decisions,
  };
}

export async function getDoctorAvailability(doctorId) {
  const doctor = await Clinician.findOne({ id: doctorId }).lean();
  if (!doctor) return null;
  const [bookedAppointments, openSlots] = await Promise.all([
    Appointment.find({
      clinician_id: doctorId,
      status: { $in: ['booked', 'checked-in', 'in-consult'] },
    })
      .sort({ scheduled_for: 1 })
      .lean(),
    findAvailableAppointmentSlots({ doctorId, hospitalId: doctor.hospitalId || 'hosp-pilot' }),
  ]);

  return {
    doctor,
    bookedAppointments,
    openSlots,
  };
}
