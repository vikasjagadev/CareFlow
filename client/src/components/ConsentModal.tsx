import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

const CONSENT_KEY = 'careflow_consent_v1';

export function ConsentModal() {
  const [accepted, setAccepted] = useState(() => localStorage.getItem(CONSENT_KEY) === 'true');

  if (accepted) return null;

  function handleAccept() {
    localStorage.setItem(CONSENT_KEY, 'true');
    setAccepted(true);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              CareFlow Pilot Privacy &amp; Data Consent
            </h2>
            <p className="text-xs text-slate-400">Outpatient Flow Coordination Platform</p>
          </div>
        </div>

        <div className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-300">
          <p>
            Welcome to the <strong>CareFlow Metro Clinic Pilot</strong>. To protect patient privacy:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 text-slate-400">
            <li>
              <strong>Synthetic Data Only:</strong> All pre-loaded hospitals, clinicians, and patient
              encounters in this environment are 100% synthetic. Do not enter real PHI.
            </li>
            <li>
              <strong>Data Minimization &amp; Encryption:</strong> Sensitive contact fields are
              encrypted at rest (AES-256-GCM) and masked on public waiting-room displays.
            </li>
            <li>
              <strong>Auditability:</strong> All clinical queue and scheduling actions are recorded
              in the hospital audit log.
            </li>
          </ul>
        </div>

        <button
          type="button"
          onClick={handleAccept}
          className="mt-5 w-full rounded-lg bg-emerald-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
        >
          I Understand &amp; Consent to Continue
        </button>
      </div>
    </div>
  );
}
