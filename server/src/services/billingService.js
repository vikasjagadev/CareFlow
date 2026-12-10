import { Appointment, Hospital, Invoice } from '../models/index.js';

export const PLAN_CATALOG = {
  starter: {
    id: 'starter',
    name: 'Starter',
    baseMonthlyUsd: 299,
    perAppointmentFeeUsd: 1.5,
    includedAppointments: 250,
    featureFlags: {
      predictiveWait: true,
      smartScheduling: true,
      demandForecast: false,
      multiHospitalDiscovery: false,
      fairnessOptimizer: false,
      auditLogs: true,
      customMlEndpoint: false,
    },
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    baseMonthlyUsd: 799,
    perAppointmentFeeUsd: 0.95,
    includedAppointments: 1000,
    featureFlags: {
      predictiveWait: true,
      smartScheduling: true,
      demandForecast: true,
      multiHospitalDiscovery: true,
      fairnessOptimizer: true,
      auditLogs: true,
      customMlEndpoint: false,
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    baseMonthlyUsd: 1999,
    perAppointmentFeeUsd: 0.5,
    includedAppointments: 5000,
    featureFlags: {
      predictiveWait: true,
      smartScheduling: true,
      demandForecast: true,
      multiHospitalDiscovery: true,
      fairnessOptimizer: true,
      auditLogs: true,
      customMlEndpoint: true,
    },
  },
};

export async function getHospitalBillingSummary(hospitalId = 'hosp-pilot') {
  const [hospital, appointmentCount, invoices] = await Promise.all([
    Hospital.findOne({ id: hospitalId }).lean(),
    Appointment.countDocuments({ hospitalId, status: { $ne: 'cancelled' } }),
    Invoice.find({ hospitalId }).sort({ createdAt: -1 }).lean(),
  ]);

  const planTier = hospital?.plan_tier || 'growth';
  const plan = PLAN_CATALOG[planTier] || PLAN_CATALOG.growth;
  const usageFeeUsd = Number((appointmentCount * plan.perAppointmentFeeUsd).toFixed(2));
  const totalUsd = Number((plan.baseMonthlyUsd + usageFeeUsd).toFixed(2));

  return {
    hospitalId,
    hospitalName: hospital?.name || 'CareFlow Metro Clinic (Pilot)',
    planTier: plan.id,
    planName: plan.name,
    featureFlags: plan.featureFlags,
    plans: Object.values(PLAN_CATALOG),
    usage: {
      appointmentCount,
      perAppointmentFeeUsd: plan.perAppointmentFeeUsd,
      baseFeeUsd: plan.baseMonthlyUsd,
      usageFeeUsd,
      totalUsd,
      includedAppointments: plan.includedAppointments,
    },
    invoices,
  };
}
