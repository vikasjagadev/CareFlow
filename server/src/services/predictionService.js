/**
 * Modular Prediction Service
 * --------------------------
 * Currently uses explainable in-Node models:
 *  1. Moving average of recent arrivals
 *  2. Day-of-week & hour-of-day seasonality multipliers
 *  3. M/M/c queueing-theory waiting-time approximation
 *
 * Structured behind an async provider interface so a Python/ML microservice
 * (e.g., via `process.env.PREDICTION_SERVICE_URL`) can replace it without
 * changing callers.
 */

const HOURLY_SEASONALITY = [
  0.40, 0.35, 0.30, 0.30, 0.35, 0.45,
  0.65, 0.85, 1.08, 1.24, 1.38, 1.42,
  1.32, 1.28, 1.35, 1.44, 1.48, 1.40,
  1.25, 1.10, 0.95, 0.80, 0.62, 0.48,
];

// Sunday = 0 .. Saturday = 6 (Monday/Tuesday outpatient clinics peak higher)
const DAY_OF_WEEK_SEASONALITY = [0.65, 1.18, 1.15, 1.08, 1.05, 1.02, 0.78];

export function estimateQueueingWaitMins({
  queueLength,
  cliniciansCount,
  avgServiceMins,
  openRooms,
}) {
  if (openRooms > 0 && queueLength === 0) return 4;
  const servers = Math.max(1, cliniciansCount);
  const serviceRatePerMin = 1 / Math.max(5, avgServiceMins);
  const effectiveServicePerMin = servers * serviceRatePerMin;
  // M/M/c-inspired queue drain estimate + room turnover buffer when all rooms occupied
  const roomTurnBuffer = openRooms === 0 ? Math.round(avgServiceMins * 0.45) : 0;
  const wait = Math.round((queueLength + 0.5) / effectiveServicePerMin) + roomTurnBuffer;
  return Math.max(4, wait);
}

/**
 * Predictive Waiting-Time Estimator
 * wait = f(queueLength, doctorAvgConsultMins, currentDelayMins, historicalNoShowRate, hourOfDay)
 * Returns a range + confidence (e.g., "20-30 min, medium confidence").
 */
export function estimatePredictiveWait({
  queueLength = 0,
  doctorAvgConsultMins = 18,
  currentDelayMins = 0,
  historicalNoShowRate = 0.125,
  hourOfDay = new Date().getHours(),
  cliniciansCount = 1,
  openRooms = 1,
}) {
  const baseWait = estimateQueueingWaitMins({
    queueLength,
    cliniciansCount,
    avgServiceMins: doctorAvgConsultMins,
    openRooms,
  });

  const timeFactor = HOURLY_SEASONALITY[hourOfDay] ?? 1.0;
  const noShowDiscount = Math.max(0.7, 1 - historicalNoShowRate * 0.65);
  const pointMins = Math.max(
    4,
    Math.round(baseWait * timeFactor * noShowDiscount + Math.max(0, currentDelayMins) * 0.5)
  );

  let confidence = 'high';
  let halfBand = 3;
  if (queueLength > 5 || currentDelayMins > 15) {
    confidence = 'low';
    halfBand = 7;
  } else if (queueLength >= 2 || currentDelayMins > 5 || openRooms === 0) {
    confidence = 'medium';
    halfBand = 5;
  }

  const minMins = Math.max(2, pointMins - halfBand);
  const maxMins = Math.max(minMins + 4, pointMins + halfBand);

  return {
    minMins,
    maxMins,
    pointMins,
    confidence,
    label: `${minMins}-${maxMins} min, ${confidence} confidence`,
  };
}

class LocalExplainablePredictionProvider {
  getModelMetadata() {
    return {
      provider: 'local-explainable-node',
      models: ['moving-average-arrivals', 'day-hour-seasonality', 'mmc-queueing-theory'],
      replaceableBy: 'PREDICTION_SERVICE_URL (Python/FastAPI ML microservice)',
    };
  }

  async forecastDemand({ metrics, appointments, recentArrivalsCount = 6, horizonHours = 8 }) {
    const totalOpenRooms = metrics.reduce((s, d) => s + d.availableBays + d.cleaningBays, 0);
    const totalClinicians = metrics.reduce((s, d) => s + d.cliniciansAvailable, 0);
    const baselineHourlyCapacity = Math.max(4, Math.round(totalOpenRooms * 0.45 + totalClinicians * 0.85));

    // Moving average baseline smoothed with prior clinic rate (5.2 patients/hr)
    const movingAvgBaseline = Number(((recentArrivalsCount * 0.4 + 5.2 * 0.6)).toFixed(2));

    const now = new Date();
    const hourlyForecast = [];

    for (let i = 0; i < horizonHours; i++) {
      const slotStart = new Date(now.getTime() + i * 3_600_000);
      const slotEnd = new Date(slotStart.getTime() + 3_600_000);
      const hourOfDay = slotStart.getHours();
      const dayOfWeek = slotStart.getDay();

      const hourMult = HOURLY_SEASONALITY[hourOfDay] ?? 1.0;
      const dayMult = DAY_OF_WEEK_SEASONALITY[dayOfWeek] ?? 1.0;

      const scheduledArrivals = appointments.filter((a) => {
        const t = new Date(a.scheduled_for).getTime();
        return t >= slotStart.getTime() && t < slotEnd.getTime();
      }).length;

      const predictedWalkIns = Math.max(2, Math.round(movingAvgBaseline * hourMult * dayMult));
      const totalPredicted = predictedWalkIns + scheduledArrivals;
      const capacity = baselineHourlyCapacity;
      const utilizationPct = Math.round((totalPredicted / capacity) * 100);

      let surgeRisk = 'LOW';
      if (utilizationPct >= 95) surgeRisk = 'HIGH';
      else if (utilizationPct >= 75) surgeRisk = 'MODERATE';

      hourlyForecast.push({
        hourOffset: i,
        label: i === 0 ? 'Now' : `+${i}h`,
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
        detail: `${overloadedDepts[0].code} is at ${overloadedDepts[0].occupancyPct}% occupancy (${overloadedDepts[0].queuedCount} queued). ${underutilizedDepts[0].code} has ${underutilizedDepts[0].availableBays} open rooms.`,
        fromDeptId: underutilizedDepts[0].id,
        toDeptId: overloadedDepts[0].id,
      });
    }
    if (peakHour && peakHour.surgeRisk !== 'LOW') {
      resourceActions.push({
        id: 'res-peak-1',
        title: `Pre-stage room turnover for ${peakHour.hourLabel} demand peak`,
        detail: `Forecasting ${peakHour.totalPredicted} arrivals (${peakHour.predictedWalkIns} walk-ins + ${peakHour.scheduledArrivals} scheduled) vs ${peakHour.capacity} hourly capacity.`,
        fromDeptId: null,
        toDeptId: 'ed',
      });
    }

    return {
      generatedAt: now.toISOString(),
      model: this.getModelMetadata(),
      peakHour,
      hourlyForecast,
      resourceActions,
    };
  }
}

class MicroservicePredictionAdapter {
  constructor(baseUrl, fallback) {
    this.baseUrl = baseUrl;
    this.fallback = fallback;
  }

  getModelMetadata() {
    return {
      provider: 'external-ml-microservice',
      endpoint: this.baseUrl,
    };
  }

  async forecastDemand(input) {
    try {
      const res = await fetch(`${this.baseUrl}/forecast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) throw new Error(`ML service HTTP ${res.status}`);
      return await res.json();
    } catch {
      return this.fallback.forecastDemand(input);
    }
  }
}

const localProvider = new LocalExplainablePredictionProvider();
export const predictionService = process.env.PREDICTION_SERVICE_URL
  ? new MicroservicePredictionAdapter(process.env.PREDICTION_SERVICE_URL, localProvider)
  : localProvider;

const DEPT_NOSHOW_BASE = {
  'fast-track': 0.16,
  ed: 0.14,
  pediatrics: 0.13,
  obs: 0.11,
  cardiac: 0.08,
  trauma: 0.05,
};

export function predictAppointmentNoShow(appointment) {
  const base = DEPT_NOSHOW_BASE[appointment.department_id] ?? 0.125;
  const sched = new Date(appointment.scheduled_for);
  const hour = sched.getHours();
  const day = sched.getDay();
  const leadHours = Math.max(0, (sched.getTime() - Date.now()) / 3_600_000);

  let prob = base;
  const factors = [];

  if (hour <= 8 || hour >= 17) {
    prob += 0.05;
    factors.push('Off-peak hour (+5%)');
  }
  if (day === 1 || day === 5) {
    prob += 0.03;
    factors.push('Mon/Fri pattern (+3%)');
  }
  if (leadHours > 24) {
    prob += 0.04;
    factors.push('Longer booking lead time (+4%)');
  } else if (leadHours < 2) {
    prob -= 0.03;
    factors.push('Short-notice confirmation (-3%)');
  }

  const probability = Number(Math.min(0.45, Math.max(0.04, prob)).toFixed(2));
  const riskLevel = probability >= 0.18 ? 'high' : probability >= 0.12 ? 'medium' : 'low';

  return {
    probability,
    probabilityPct: Math.round(probability * 100),
    riskLevel,
    factors: factors.length > 0 ? factors : ['Baseline clinic attendance rate'],
  };
}

export function generateOverbookingSuggestions(appointments, metrics) {
  const byDept = Object.fromEntries(metrics.map((m) => [m.id, m]));
  const grouped = {};

  for (const appt of appointments) {
    if (appt.status !== 'booked') continue;
    grouped[appt.department_id] = grouped[appt.department_id] || [];
    grouped[appt.department_id].push(appt);
  }

  const suggestions = [];
  for (const [deptId, appts] of Object.entries(grouped)) {
    const dept = byDept[deptId];
    if (!dept || dept.loadState === 'CRITICAL') continue;

    const preds = appts.map((a) => predictAppointmentNoShow(a));
    const expectedNoShows = preds.reduce((s, p) => s + p.probability, 0);
    const avgProbPct = Math.round((expectedNoShows / Math.max(1, appts.length)) * 100);

    // Controlled overbooking: only suggest 1 standby slot when expected no-shows >= 0.15 and room capacity allows
    if (expectedNoShows >= 0.15 && dept.availableBays >= 1) {
      suggestions.push({
        id: `ob-${deptId}`,
        departmentId: deptId,
        departmentName: dept.name,
        bookedCount: appts.length,
        avgNoShowPct: avgProbPct,
        recommendedOverbookSlots: 1,
        rationale: `${avgProbPct}% avg no-show risk across ${appts.length} booked slot(s) with ${dept.availableBays} open room(s) — safe to overbook 1 standby slot.`,
      });
    }
  }

  return suggestions;
}
