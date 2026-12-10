import { connectDatabase, disconnectDatabase, seedHospitalData } from '../config/db.js';
import { createApp } from '../app.js';

async function runDemo() {
  await connectDatabase();
  await seedHospitalData({ seed: 20261210, months: 6 });

  const app = createApp();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    console.log('\n=== CareFlow Pilot End-to-End Demo ===\n');

    // 1. Login as Hospital Admin
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@careflow.org', password: 'careflow123' }),
    }).then((r) => r.json());
    console.log(`1. Signed in as ${adminLogin.user.name} (${adminLogin.user.role})`);

    // 2. Inspect Snapshot & Prediction Accuracy (MAE)
    const snap = await fetch(`${baseUrl}/api/snapshot`).then((r) => r.json());
    console.log(
      `2. Pilot Snapshot: ${snap.summary.waitingCount} waiting, avg wait ${snap.summary.avgWaitMins}m, crowding ${snap.summary.hospitalCrowdingIndex}/100`
    );
    console.log(
      `   Prediction MAE: ${snap.predictionAccuracy.maeMins} min across ${snap.predictionAccuracy.sampleCount} encounters (${snap.predictionAccuracy.withinRangePct}% within ±5m)`
    );

    // 3. Multi-Hospital Discovery
    const disc = await fetch(`${baseUrl}/api/hospitals/discover?specialty=Cardiology&sortBy=lowest_wait`).then((r) =>
      r.json()
    );
    console.log(`3. Multi-Hospital Discovery (Cardiology, lowest wait):`);
    for (const h of disc.hospitals) {
      console.log(`   - ${h.name}: ~${h.avg_wait_mins}m wait, ${h.open_slots_today} slots (${h.distance_km} km)`);
    }

    // 4. Smart Appointment Slot & Booking
    const { slots } = await fetch(`${baseUrl}/api/appointments/slots`).then((r) => r.json());
    const best = slots[0];
    const booked = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminLogin.token}` },
      body: JSON.stringify({
        patient_name: 'Demo Patient',
        age: 42,
        phone: '555-0199',
        reason: 'Follow-up consult',
        department_id: best.departmentId,
        clinician_id: best.clinicianId,
        scheduled_for: best.scheduledFor,
        estimated_wait_mins: best.estimatedWaitMins,
      }),
    }).then((r) => r.json());
    console.log(`4. Booked lowest-wait slot ${booked.id} with ${best.clinicianName} (~${best.estimatedWaitMins}m est. wait)`);

    // 5. Fairness Queue Reordering
    const opt = await fetch(`${baseUrl}/api/queue/optimize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    }).then((r) => r.json());
    console.log(`5. Queue Fairness Optimizer: ${opt.reorderedCount} patient(s) reordered`);
    for (const d of opt.decisions) {
      console.log(`   - ${d.patientName} (#${d.previousRank} -> #${d.newRank}): ${d.reason}`);
    }

    // 6. Audit Log Verification
    const audit = await fetch(`${baseUrl}/api/audit-logs`, {
      headers: { Authorization: `Bearer ${adminLogin.token}` },
    }).then((r) => r.json());
    console.log(`6. Audit Log entries recorded: ${audit.logs.length}`);
    console.log('\n=== Demo Complete ===\n');
  } finally {
    server.close();
    await disconnectDatabase();
  }
}

runDemo().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
