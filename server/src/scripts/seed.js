import { connectDatabase, disconnectDatabase, seedHospitalData } from '../config/db.js';
import { Doctor, Hospital, Patient } from '../models/index.js';

function parseArg(name, fallback) {
  const prefix = `--${name}=`;
  const match = process.argv.find((a) => a.startsWith(prefix));
  return match ? Number(match.slice(prefix.length)) : fallback;
}

async function runSeed() {
  const seed = parseArg('seed', Number(process.env.SYNTHETIC_SEED || 20261210));
  const months = parseArg('months', 6);
  const noShowRate = parseArg('noShowRate', 0.125);

  await connectDatabase();
  const stats = await seedHospitalData({ seed, months, noShowRate });

  const [hospitals, doctors, patients] = await Promise.all([
    Hospital.countDocuments(),
    Doctor.countDocuments(),
    Patient.countDocuments(),
  ]);

  console.log(
    `CareFlow seed complete: ${hospitals} hospitals, ${doctors} doctors, ${patients} patients.`
  );
  console.log(
    `Synthetic 6m history (seed=${stats.seed}): ${stats.arrivalLogCount} arrival logs, ${stats.appointmentCount} historical appointments (${Math.round(stats.actualNoShowRate * 1000) / 10}% no-show rate).`
  );
  await disconnectDatabase();
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
