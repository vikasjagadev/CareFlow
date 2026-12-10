/**
 * Reproducible Synthetic Outpatient History Generator
 * ---------------------------------------------------
 * Uses a deterministic Mulberry32 PRNG so any given `seed` produces identical
 * 6-month appointment & arrival history across runs.
 */

export function createSeededRng(seed = 20261210) {
  let state = (Number(seed) >>> 0) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Outpatient clinic operating hours 07:00 .. 20:00 with morning (09-11) & afternoon (14-16) peaks
const HOUR_WEIGHTS = {
  7: 0.45,
  8: 0.78,
  9: 1.25,
  10: 1.42,
  11: 1.30,
  12: 0.95,
  13: 1.05,
  14: 1.38,
  15: 1.45,
  16: 1.32,
  17: 1.08,
  18: 0.75,
  19: 0.50,
};

// Sunday = 0 .. Saturday = 6
const WEEKDAY_FACTORS = [0.60, 1.22, 1.16, 1.08, 1.04, 1.00, 0.70];

// Flu season months (0-indexed: Nov=10, Dec=11, Jan=0, Feb=1)
const DEFAULT_FLU_MONTHS = [10, 11, 0, 1];

const DEPARTMENTS = [
  { id: 'ed', baseConsult: 22, weight: 0.28 },
  { id: 'fast-track', baseConsult: 14, weight: 0.26 },
  { id: 'cardiac', baseConsult: 26, weight: 0.14 },
  { id: 'pediatrics', baseConsult: 17, weight: 0.14 },
  { id: 'obs', baseConsult: 15, weight: 0.12 },
  { id: 'trauma', baseConsult: 30, weight: 0.06 },
];

const REASONS_REGULAR = [
  'Blood pressure follow-up',
  'Routine primary care consult',
  'Ankle sprain evaluation',
  'Annual ECG screening',
  'Lab result review',
  'Medication refill & check',
];

const REASONS_FLU = [
  'Fever, cough & body aches (ILI)',
  'Acute upper respiratory symptoms',
  'Pediatric earache & fever',
  'Persistent sore throat & chills',
];

function pickWeightedDept(rng) {
  const r = rng();
  let acc = 0;
  for (const d of DEPARTMENTS) {
    acc += d.weight;
    if (r <= acc) return d;
  }
  return DEPARTMENTS[0];
}

export function generateSyntheticHistory(options = {}) {
  const {
    seed = 20261210,
    months = 6,
    hospitalIds = ['hosp-pilot', 'hosp-stjude', 'hosp-riverside'],
    noShowRate = 0.125,
    cancelRate = 0.06,
    baseDailyArrivals = 18,
    fluSpikeMonths = DEFAULT_FLU_MONTHS,
    anchorDate = new Date('2026-12-10T10:00:00.000Z'),
  } = options;

  const rng = createSeededRng(seed);
  const totalDays = Math.max(1, Math.round(months * 30));
  const anchorMs = new Date(anchorDate).getTime();

  const arrivalLogs = [];
  const historicalAppointments = [];

  let totalNoShows = 0;
  let totalCompleted = 0;
  let weekdayArrivals = 0;
  let weekdayCount = 0;
  let weekendArrivals = 0;
  let weekendCount = 0;
  let fluSeasonArrivals = 0;
  let regularSeasonArrivals = 0;

  let apptCounter = 1;

  for (let dayOffset = totalDays; dayOffset >= 1; dayOffset--) {
    const dayDate = new Date(anchorMs - dayOffset * 86_400_000);
    const dayOfWeek = dayDate.getDay();
    const month = dayDate.getMonth();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isFluSeason = fluSpikeMonths.includes(month);

    const dayMult = WEEKDAY_FACTORS[dayOfWeek] ?? 1.0;
    const fluMult = isFluSeason ? 1.32 : 1.0;

    if (isWeekend) weekendCount++;
    else weekdayCount++;

    for (const hospitalId of hospitalIds) {
      // Sample 4 representative operating hours per day per hospital for compact, realistic ArrivalLogs
      const hours = [9, 11, 15, 18];
      for (const hour of hours) {
        const hourMult = HOUR_WEIGHTS[hour] ?? 1.0;
        const jitter = 0.8 + rng() * 0.4;
        const arrivalCount = Math.max(
          1,
          Math.round((baseDailyArrivals / hours.length) * dayMult * hourMult * fluMult * jitter)
        );

        const ts = new Date(dayDate);
        ts.setHours(hour, Math.floor(rng() * 60), 0, 0);

        const dept = pickWeightedDept(rng);
        const source = rng() < 0.58 ? 'appointment' : 'walk-in';

        arrivalLogs.push({
          hospitalId,
          department_id: dept.id,
          timestamp: ts.toISOString(),
          hour_of_day: hour,
          day_of_week: dayOfWeek,
          arrival_count: arrivalCount,
          source,
        });

        if (isWeekend) weekendArrivals += arrivalCount;
        else weekdayArrivals += arrivalCount;
        if (isFluSeason) fluSeasonArrivals += arrivalCount;
        else regularSeasonArrivals += arrivalCount;

        // Generate 1 historical appointment record per arrival bucket (keeps DB fast & representative)
        const roll = rng();
        let status = 'completed';
        if (roll < noShowRate) {
          status = 'no-show';
          totalNoShows++;
        } else if (roll < noShowRate + cancelRate) {
          status = 'cancelled';
        } else {
          totalCompleted++;
        }

        const durationJitter = Math.round((rng() - 0.5) * 14); // +/- 7 mins
        const durationMins = Math.max(8, dept.baseConsult + durationJitter);

        const useFluReason = isFluSeason && rng() < 0.45;
        const reasonPool = useFluReason ? REASONS_FLU : REASONS_REGULAR;
        const reason = reasonPool[Math.floor(rng() * reasonPool.length)];

        historicalAppointments.push({
          id: `HIST-${String(apptCounter++).padStart(5, '0')}`,
          hospitalId,
          patient_name: `Synthetic Patient ${apptCounter}`,
          age: 12 + Math.floor(rng() * 70),
          phone: '555-0100',
          reason,
          department_id: dept.id,
          clinician_id: null,
          scheduled_for: ts.toISOString(),
          duration_mins: durationMins,
          status,
          estimated_wait_mins: status === 'completed' ? 4 + Math.floor(rng() * 20) : 0,
          created_at: new Date(ts.getTime() - 86_400_000).toISOString(),
        });
      }
    }
  }

  const totalAppts = historicalAppointments.length;
  const actualNoShowRate = Number((totalNoShows / Math.max(1, totalAppts)).toFixed(4));

  return {
    arrivalLogs,
    historicalAppointments,
    stats: {
      seed: Number(seed),
      months,
      totalDays,
      arrivalLogCount: arrivalLogs.length,
      appointmentCount: totalAppts,
      noShowCount: totalNoShows,
      completedCount: totalCompleted,
      actualNoShowRate,
      avgWeekdayArrivalsPerDay: Number((weekdayArrivals / Math.max(1, weekdayCount)).toFixed(2)),
      avgWeekendArrivalsPerDay: Number((weekendArrivals / Math.max(1, weekendCount)).toFixed(2)),
      fluSeasonArrivals,
      regularSeasonArrivals,
    },
  };
}
