const ESI_BASE_WEIGHT = { 1: 1000, 2: 450, 3: 200, 4: 90, 5: 40 };

const KEYWORD_RULES = [
  {
    deptId: 'trauma',
    keywords: ['trauma', 'mva', 'crash', 'hemorrhage', 'bleeding heavily', 'stroke', 'sepsis', 'unresponsive', 'gunshot', 'stab'],
    label: 'Trauma / Resuscitation indicator',
  },
  {
    deptId: 'cardiac',
    keywords: ['chest pain', 'substernal', 'palpitation', 'syncope', 'afib', 'cardiac', 'angina', 'arrhythmia', 'bradycardia', 'tachycardia'],
    label: 'Cardiac telemetry indicator',
  },
  {
    deptId: 'fast-track',
    keywords: ['laceration', 'suture', 'sprain', 'ankle', 'sore throat', 'earache', 'rash', 'uti', 'minor', 'cough', 'prescription', 'abrasion'],
    label: 'Low-acuity Fast-Track eligible',
  },
  {
    deptId: 'obs',
    keywords: ['rehydration', 'observation', 'post-op', 'gastroenteritis', 'iv fluids'],
    label: 'Observation & short-stay eligible',
  },
];

export function minutesBetween(isoStart, isoEnd = new Date().toISOString()) {
  const diffMs = new Date(isoEnd).getTime() - new Date(isoStart).getTime();
  return Math.max(0, Math.round(diffMs / 60_000));
}

export function computePriorityScore(patient) {
  const base = ESI_BASE_WEIGHT[patient.esi_level] ?? 100;
  const waitMins = minutesBetween(patient.arrival_at);
  // Escalate +3 points per minute waited so prolonged waits surface clearly
  return base + waitMins * 3;
}

export function computeDepartmentMetrics(db) {
  const depts = db.prepare('SELECT * FROM departments ORDER BY id').all();
  const bays = db.prepare('SELECT * FROM bays').all();
  const patients = db.prepare("SELECT * FROM patients WHERE status != 'DISCHARGED'").all();
  const clinicians = db.prepare('SELECT * FROM clinicians').all();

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

    // Crowding index (0-100): combines bay occupancy, queue depth, and cleaning backlog
    const queuePressure = Math.min(35, queuedPatients.length * 9);
    const cleaningDrag = Math.min(15, cleaningBays * 5);
    const crowdingScore = Math.min(100, Math.round(occupancyPct * 0.65 + queuePressure + cleaningDrag));

    const estimatedWaitMins =
      availableBays > 0 && queuedPatients.length === 0
        ? 4
        : Math.max(
            6,
            Math.round(
              (queuedPatients.length + (availableBays === 0 ? 1 : 0)) *
                (dept.avg_turnover_mins / Math.max(1, deptClinicians.length))
            )
          );

    let loadState = 'OPTIMAL';
    if (crowdingScore >= 75 || occupancyPct >= 85) loadState = 'CRITICAL';
    else if (crowdingScore >= 52 || occupancyPct >= 68) loadState = 'ELEVATED';

    return {
      ...dept,
      specialty_tags: JSON.parse(dept.specialty_tags || '[]'),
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
      loadState,
      cliniciansAvailable: deptClinicians.filter((c) => c.status !== 'BREAK').length,
    };
  });
}

export function recommendRouting(db, { chief_complaint = '', age = 35, esi_level = 3 }) {
  const metrics = computeDepartmentMetrics(db);
  const byId = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const bays = db.prepare("SELECT * FROM bays WHERE status = 'AVAILABLE'").all();
  const clinicians = db.prepare('SELECT * FROM clinicians').all();
  const activePatients = db.prepare("SELECT clinician_id FROM patients WHERE status != 'DISCHARGED' AND clinician_id IS NOT NULL").all();

  const clinicianLoad = {};
  for (const p of activePatients) {
    clinicianLoad[p.clinician_id] = (clinicianLoad[p.clinician_id] || 0) + 1;
  }

  const complaintLower = chief_complaint.toLowerCase();
  let targetDeptId = 'ed';
  let reason = 'Standard Emergency Department routing';

  if (Number(age) < 16 && byId['pediatrics']) {
    targetDeptId = 'pediatrics';
    reason = 'Pediatric age (<16) routed to Pediatrics ED';
  } else if (Number(esi_level) === 1) {
    targetDeptId = 'trauma';
    reason = 'ESI 1 critical acuity routed directly to Trauma & Resuscitation';
  } else {
    for (const rule of KEYWORD_RULES) {
      if (rule.keywords.some((kw) => complaintLower.includes(kw))) {
        if (rule.deptId === 'fast-track' && Number(esi_level) <= 2) {
          continue; // Never send ESI 1-2 to Fast-Track
        }
        targetDeptId = rule.deptId;
        reason = `${rule.label} matched`;
        break;
      }
    }
  }

  // Overcrowding diversion: if target is 'ed' and overloaded, divert ESI 4-5 to fast-track or obs
  const edMetric = byId['ed'];
  if (targetDeptId === 'ed' && edMetric && edMetric.loadState !== 'OPTIMAL' && Number(esi_level) >= 4) {
    if (byId['fast-track']?.availableBays > 0) {
      targetDeptId = 'fast-track';
      reason = 'Main ED congested — low-acuity ESI 4/5 auto-diverted to Fast-Track';
    }
  }

  const chosenDept = byId[targetDeptId] || edMetric;
  const matchingBays = bays
    .filter((b) => b.department_id === chosenDept.id && b.acuity_capable <= Number(esi_level))
    .sort((a, b) => b.acuity_capable - a.acuity_capable); // preserve highest-acuity bays when possible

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

export function generateLoadBalanceRecommendations(db) {
  const metrics = computeDepartmentMetrics(db);
  const byId = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const waitingPatients = db
    .prepare("SELECT * FROM patients WHERE status IN ('WAITING_TRIAGE', 'WAITING_BAY') ORDER BY esi_level ASC, arrival_at ASC")
    .all();

  const suggestions = [];

  for (const patient of waitingPatients) {
    const currentDept = byId[patient.department_id];
    const rec = recommendRouting(db, patient);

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

  // Also suggest discharging READY_DISCHARGE patients who are still holding a bay
  const dischargeReady = db
    .prepare("SELECT * FROM patients WHERE status = 'READY_DISCHARGE' AND bay_id IS NOT NULL")
    .all();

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
      toDeptName: 'Discharge Complete',
      toBayId: p.bay_id,
      toClinicianId: null,
      waitSavingsMins: 14,
      rationale: `Free ${p.bay_id} immediately — patient cleared for discharge`,
    });
  }

  return suggestions;
}

// Diurnal hospital arrival multipliers (0..23h)
const HOURLY_ARRIVAL_CURVE = [
  0.45, 0.38, 0.32, 0.30, 0.35, 0.45,
  0.65, 0.85, 1.05, 1.22, 1.35, 1.40,
  1.32, 1.28, 1.34, 1.42, 1.48, 1.45,
  1.35, 1.22, 1.08, 0.90, 0.72, 0.56,
];

export function predictArrivalsAndResourceNeeds(db, horizonHours = 8) {
  const metrics = computeDepartmentMetrics(db);
  const appointments = db
    .prepare("SELECT * FROM appointments WHERE status = 'SCHEDULED'")
    .all();

  const totalOpenBays = metrics.reduce((s, d) => s + d.availableBays + d.cleaningBays, 0);
  const totalClinicians = metrics.reduce((s, d) => s + d.cliniciansAvailable, 0);
  const baselineHourlyCapacity = Math.max(4, Math.round(totalOpenBays * 0.45 + totalClinicians * 0.85));

  const now = new Date();
  const hourlyForecast = [];

  for (let i = 0; i < horizonHours; i++) {
    const slotStart = new Date(now.getTime() + i * 3_600_000);
    const slotEnd = new Date(slotStart.getTime() + 3_600_000);
    const hourOfDay = slotStart.getHours();
    const curveFactor = HOURLY_ARRIVAL_CURVE[hourOfDay] ?? 1.0;

    const scheduledArrivals = appointments.filter((a) => {
      const t = new Date(a.scheduled_for).getTime();
      return t >= slotStart.getTime() && t < slotEnd.getTime();
    }).length;

    const predictedWalkIns = Math.max(2, Math.round(5.5 * curveFactor));
    const totalPredicted = predictedWalkIns + scheduledArrivals;
    const capacity = baselineHourlyCapacity;
    const utilizationPct = Math.round((totalPredicted / capacity) * 100);

    let surgeRisk = 'LOW';
    if (utilizationPct >= 95) surgeRisk = 'HIGH';
    else if (utilizationPct >= 75) surgeRisk = 'MODERATE';

    hourlyForecast.push({
      hourOffset: i,
      label: i === 0 ? 'Now' : `+${i}h (${slotStart.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
      hourLabel: slotStart.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      predictedWalkIns,
      scheduledArrivals,
      totalPredicted,
      capacity,
      utilizationPct,
      surgeRisk,
    });
  }

  const peakHour = [...hourlyForecast].sort((a, b) => b.totalPredicted - a.totalPredicted)[0];
  const overloadedDepts = metrics.filter((d) => d.loadState !== 'OPTIMAL');
  const underutilizedDepts = metrics.filter((d) => d.loadState === 'OPTIMAL' && d.availableBays >= 2);

  const resourceActions = [];
  if (overloadedDepts.length > 0 && underutilizedDepts.length > 0) {
    resourceActions.push({
      id: 'res-shift-1',
      title: `Rebalance clinician coverage to ${overloadedDepts[0].name}`,
      detail: `${overloadedDepts[0].code} is at ${overloadedDepts[0].occupancyPct}% occupancy (${overloadedDepts[0].queuedCount} queued). ${underutilizedDepts[0].code} has ${underutilizedDepts[0].availableBays} open bays.`,
      fromDeptId: underutilizedDepts[0].id,
      toDeptId: overloadedDepts[0].id,
    });
  }
  if (peakHour && peakHour.surgeRisk !== 'LOW') {
    resourceActions.push({
      id: 'res-peak-1',
      title: `Pre-stage cleaning & intake for ${peakHour.hourLabel} surge window`,
      detail: `Forecasting ${peakHour.totalPredicted} arrivals (${peakHour.predictedWalkIns} walk-ins + ${peakHour.scheduledArrivals} scheduled) vs ${peakHour.capacity} hourly capacity.`,
      fromDeptId: null,
      toDeptId: 'ed',
    });
  }

  return {
    generatedAt: now.toISOString(),
    peakHour,
    hourlyForecast,
    resourceActions,
  };
}

export function findAvailableAppointmentSlots(db, { departmentId = 'ALL' } = {}) {
  const metrics = computeDepartmentMetrics(db);
  const deptById = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const clinicians = db.prepare("SELECT * FROM clinicians WHERE status != 'BREAK'").all();
  const booked = db
    .prepare("SELECT clinician_id, scheduled_for FROM appointments WHERE status = 'SCHEDULED'")
    .all();

  const bookedKeys = new Set(
    booked.map((b) => `${b.clinician_id}|${new Date(b.scheduled_for).toISOString().slice(0, 16)}`)
  );

  const now = Date.now();
  // Round up to next 30-minute mark
  const startMs = Math.ceil(now / (30 * 60_000)) * (30 * 60_000);
  const slots = [];

  const targetClinicians =
    departmentId && departmentId !== 'ALL'
      ? clinicians.filter((c) => c.department_id === departmentId)
      : clinicians.filter((c) => c.department_id !== 'trauma');

  for (let step = 0; step < 6; step++) {
    const slotIso = new Date(startMs + step * 30 * 60_000).toISOString();
    const slotKeyPrefix = slotIso.slice(0, 16);

    for (const cl of targetClinicians) {
      if (bookedKeys.has(`${cl.id}|${slotKeyPrefix}`)) continue;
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
        scheduledFor: slotIso,
        estimatedWaitMins: Math.max(3, Math.round(dept.estimatedWaitMins * 0.4)),
        availableBays: dept.availableBays,
      });
    }
  }

  // Sort by earliest time, then lowest wait time
  return slots
    .sort((a, b) => {
      const tDiff = new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime();
      if (tDiff !== 0) return tDiff;
      return a.estimatedWaitMins - b.estimatedWaitMins;
    })
    .slice(0, 12);
}
