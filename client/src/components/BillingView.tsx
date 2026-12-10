import { useEffect, useState } from 'react';
import { Check, CreditCard, Receipt, Shield, Sparkles, X } from 'lucide-react';
import { api } from '../api';
import type { BillingSummary } from '../types';

interface Props {
  onNotify: (msg: string) => void;
}

export function BillingView({ onNotify }: Props) {
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  function loadBilling() {
    setError(null);
    api
      .getBilling()
      .then(setBilling)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load billing data.'));
  }

  useEffect(() => {
    loadBilling();
  }, []);

  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-6 text-xs text-rose-200">
        <p className="font-semibold">Unable to load SaaS billing</p>
        <p className="mt-1 text-slate-300">{error}</p>
        <button
          type="button"
          onClick={loadBilling}
          className="mt-3 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!billing) {
    return (
      <div role="status" className="rounded-xl border border-slate-800 bg-slate-900/70 p-6 text-xs text-slate-300">
        Loading SaaS billing &amp; usage metrics...
      </div>
    );
  }

  async function handleSelectPlan(planTier: 'starter' | 'growth' | 'enterprise') {
    setBusy(planTier);
    try {
      const next = await api.updateBillingPlan(planTier, billing?.hospitalId);
      setBilling(next);
      onNotify(`Switched to ${next.planName} plan ($${next.usage.perAppointmentFeeUsd}/appt).`);
    } finally {
      setBusy(null);
    }
  }

  async function handlePayInvoice(invoiceId: string) {
    setBusy(invoiceId);
    try {
      const next = await api.payInvoice(invoiceId);
      setBilling(next);
      onNotify(`Mock payment processed for ${invoiceId}.`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Live Usage & Per-Appointment Fee Summary */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-4">
          <div className="text-xs text-cyan-300">Active SaaS Plan</div>
          <div className="mt-1 text-xl font-bold text-white">{billing.planName}</div>
          <div className="mt-1 font-mono text-xs text-cyan-300">
            ${billing.usage.baseFeeUsd}/mo + ${billing.usage.perAppointmentFeeUsd}/appt
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Tracked Appointments</div>
          <div className="mt-1 font-mono text-xl font-bold text-white">
            {billing.usage.appointmentCount}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            of {billing.usage.includedAppointments} included
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Per-Appointment Usage Fee</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
            ${billing.usage.usageFeeUsd.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-400">Live metered rate</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs text-slate-400">Current Period Estimate</div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-300">
            ${billing.usage.totalUsd.toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-400">{billing.hospitalName}</div>
        </div>
      </section>

      {/* Plan Tiers & Feature Flags */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            SaaS Plan Tiers &amp; Feature Flags
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {billing.plans.map((plan) => {
            const isCurrent = plan.id === billing.planTier;
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-xl border p-4 ${
                  isCurrent
                    ? 'border-cyan-400 bg-cyan-950/25'
                    : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">{plan.name}</h3>
                    {isCurrent && (
                      <span className="rounded-full bg-cyan-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="mt-2 font-mono text-lg font-bold text-cyan-300">
                    ${plan.baseMonthlyUsd}
                    <span className="text-xs font-normal text-slate-400">/mo</span>
                    <span className="ml-2 text-xs font-normal text-emerald-300">
                      + ${plan.perAppointmentFeeUsd}/appt
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-3 text-xs">
                    {Object.entries(plan.featureFlags).map(([flag, enabled]) => (
                      <div key={flag} className="flex items-center justify-between">
                        <span className="text-slate-300">{flag}</span>
                        {enabled ? (
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <Check className="h-3.5 w-3.5" /> On
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <X className="h-3.5 w-3.5" /> Off
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || busy === plan.id}
                  onClick={() => handleSelectPlan(plan.id)}
                  className={`mt-4 w-full rounded-lg py-2 text-xs font-semibold transition ${
                    isCurrent
                      ? 'bg-slate-800 text-slate-400 cursor-default'
                      : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                  }`}
                >
                  {isCurrent ? 'Current Plan' : busy === plan.id ? 'Updating...' : `Switch to ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Invoices & Mock Payments */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Invoices &amp; Mock Payments</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
            <Shield className="h-3.5 w-3.5" /> Sandbox Billing Mode
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="pb-2 pr-3">Invoice</th>
                <th className="pb-2 pr-3">Period</th>
                <th className="pb-2 pr-3">Plan</th>
                <th className="pb-2 pr-3">Appointments</th>
                <th className="pb-2 pr-3">Total</th>
                <th className="pb-2 pr-3">Status</th>
                <th className="pb-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {billing.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-cyan-300">{inv.id}</td>
                  <td className="py-2.5 pr-3 text-slate-200">{inv.periodLabel}</td>
                  <td className="py-2.5 pr-3 capitalize text-slate-300">{inv.planTier}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-300">
                    {inv.appointmentCount} × ${inv.perAppointmentFeeUsd}
                  </td>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-white">
                    ${inv.totalUsd.toFixed(2)}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        inv.status === 'paid'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    {inv.status === 'open' ? (
                      <button
                        type="button"
                        disabled={busy === inv.id}
                        onClick={() => handlePayInvoice(inv.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {busy === inv.id ? 'Paying...' : 'Pay Invoice (Mock)'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">Paid</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
