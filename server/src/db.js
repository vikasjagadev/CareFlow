import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.join(__dirname, '..', 'careflow.db');

export function createDatabase(dbPath = process.env.CAREFLOW_DB_PATH || DEFAULT_DB_PATH) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      total_bays INTEGER NOT NULL,
      avg_turnover_mins INTEGER NOT NULL,
      diversion_status TEXT NOT NULL DEFAULT 'OPEN',
      specialty_tags TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS clinicians (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      department_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'AVAILABLE',
      max_load INTEGER NOT NULL DEFAULT 4,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      mrn TEXT NOT NULL,
      chief_complaint TEXT NOT NULL,
      esi_level INTEGER NOT NULL CHECK (esi_level BETWEEN 1 AND 5),
      vitals_json TEXT NOT NULL,
      status TEXT NOT NULL,
      department_id TEXT NOT NULL,
      bay_id TEXT,
      clinician_id TEXT,
      arrival_at TEXT NOT NULL,
      triage_at TEXT,
      bay_assigned_at TEXT,
      discharged_at TEXT,
      predicted_wait_mins INTEGER NOT NULL DEFAULT 0,
      routing_reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS bays (
      id TEXT PRIMARY KEY,
      department_id TEXT NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'AVAILABLE',
      acuity_capable INTEGER NOT NULL DEFAULT 3,
      patient_id TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS handoff_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT,
      event_type TEXT NOT NULL,
      from_dept TEXT,
      to_dept TEXT,
      summary TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      distance_km REAL NOT NULL,
      is_pilot INTEGER NOT NULL DEFAULT 0,
      avg_wait_mins INTEGER NOT NULL,
      open_slots_today INTEGER NOT NULL,
      occupancy_pct INTEGER NOT NULL,
      specialties_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      patient_name TEXT NOT NULL,
      age INTEGER NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      department_id TEXT NOT NULL,
      clinician_id TEXT,
      scheduled_for TEXT NOT NULL,
      duration_mins INTEGER NOT NULL DEFAULT 20,
      status TEXT NOT NULL DEFAULT 'SCHEDULED',
      estimated_wait_mins INTEGER NOT NULL DEFAULT 5,
      created_at TEXT NOT NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );
  `);

  const count = db.prepare('SELECT COUNT(*) AS cnt FROM departments').get();
  if (count.cnt === 0) {
    seedHospitalData(db);
  }

  return db;
}

function minsAgo(mins) {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

export function seedHospitalData(db) {
  db.exec(`
    DELETE FROM hospitals;
    DELETE FROM appointments;
    DELETE FROM handoff_events;
    DELETE FROM bays;
    DELETE FROM patients;
    DELETE FROM clinicians;
    DELETE FROM departments;
  `);

  const insertHospital = db.prepare(`
    INSERT INTO hospitals (id, name, distance_km, is_pilot, avg_wait_mins, open_slots_today, occupancy_pct, specialties_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const hospitals = [
    ['hosp-pilot', 'CareFlow Metro Clinic (Pilot)', 0.0, 1, 16, 14, 72, JSON.stringify(['Primary Care', 'Cardiology', 'Pediatrics', 'Diagnostics', 'Urgent Walk-In'])],
    ['hosp-stjude', 'St. Jude Outpatient Center', 3.4, 0, 9, 22, 48, JSON.stringify(['Primary Care', 'Cardiology', 'Orthopedics', 'Diagnostics'])],
    ['hosp-riverside', 'Riverside Medical Pavilion', 5.8, 0, 12, 18, 56, JSON.stringify(['Pediatrics', 'Primary Care', 'Urgent Walk-In', 'Lab'])],
    ['hosp-westside', 'Westside Specialty Clinic', 7.2, 0, 7, 26, 41, JSON.stringify(['Cardiology', 'Diagnostics', 'Primary Care', 'Pediatrics'])],
  ];
  for (const h of hospitals) insertHospital.run(...h);

  const insertDept = db.prepare(`
    INSERT INTO departments (id, name, code, total_bays, avg_turnover_mins, diversion_status, specialty_tags)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const departments = [
    ['ed', 'General Outpatient & Walk-In', 'OPD', 8, 22, 'CAUTION', JSON.stringify(['general', 'abdominal', 'fever', 'respiratory', 'neuro'])],
    ['fast-track', 'Express Primary Care', 'EPC', 6, 12, 'OPEN', JSON.stringify(['minor', 'laceration', 'sprain', 'uri', 'uti', 'rash', 'prescription'])],
    ['cardiac', 'Cardiology Outpatient', 'CAR', 5, 28, 'OPEN', JSON.stringify(['chest-pain', 'cardiac', 'palpitations', 'syncope', 'hypertension'])],
    ['trauma', 'Urgent Procedure Suite', 'UPS', 4, 35, 'OPEN', JSON.stringify(['procedure', 'suture', 'fracture', 'sepsis', 'urgent'])],
    ['pediatrics', 'Pediatrics Outpatient', 'PED', 5, 16, 'OPEN', JSON.stringify(['pediatric', 'infant', 'earache', 'croup', 'fever-peds'])],
    ['obs', 'Diagnostics & Lab Wing', 'LAB', 6, 14, 'OPEN', JSON.stringify(['observation', 'rehydration', 'lab-review', 'post-op'])],
  ];
  for (const d of departments) insertDept.run(...d);

  const insertClinician = db.prepare(`
    INSERT INTO clinicians (id, name, role, department_id, status, max_load)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const clinicians = [
    ['cl-1', 'Dr. Elena Rostova', 'Attending MD', 'ed', 'BUSY', 4],
    ['cl-2', 'Dr. Marcus Vance', 'Attending MD', 'ed', 'AVAILABLE', 4],
    ['cl-3', 'Sarah Chen, NP', 'NP / PA', 'fast-track', 'AVAILABLE', 5],
    ['cl-4', 'Liam O\'Connor, PA', 'NP / PA', 'fast-track', 'AVAILABLE', 5],
    ['cl-5', 'Dr. Priya Nair', 'Cardiologist', 'cardiac', 'BUSY', 3],
    ['cl-6', 'Dr. Devon Brooks', 'Trauma Surgeon', 'trauma', 'AVAILABLE', 3],
    ['cl-7', 'Dr. Hannah Kim', 'Pediatrician', 'pediatrics', 'AVAILABLE', 4],
    ['cl-8', 'Nurse Maya Patel', 'Charge RN', 'obs', 'AVAILABLE', 6],
  ];
  for (const c of clinicians) insertClinician.run(...c);

  const insertPatient = db.prepare(`
    INSERT INTO patients (
      id, name, age, mrn, chief_complaint, esi_level, vitals_json, status,
      department_id, bay_id, clinician_id, arrival_at, triage_at, bay_assigned_at,
      discharged_at, predicted_wait_mins, routing_reason, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const patients = [
    [
      'CF-4801', 'Arthur Pendelton', 67, 'MRN-88412',
      'Substernal chest pain radiating to left arm', 2,
      JSON.stringify({ hr: 108, bp: '158/94', spo2: 94, temp: 37.1, rr: 22 }),
      'IN_TREATMENT', 'cardiac', 'CCU-01', 'cl-5',
      minsAgo(42), minsAgo(39), minsAgo(35), null, 0,
      'Auto-routed to CCU based on cardiac chief complaint + ESI 2',
      'Troponin I pending; ECG shows mild ST depression.'
    ],
    [
      'CF-4802', 'Maria Gonzalez', 34, 'MRN-73109',
      'Severe right lower quadrant abdominal pain', 2,
      JSON.stringify({ hr: 112, bp: '118/74', spo2: 98, temp: 38.4, rr: 20 }),
      'AWAITING_LABS', 'ed', 'ED-01', 'cl-1',
      minsAgo(55), minsAgo(51), minsAgo(41), null, 0,
      'Assigned to Main ED Bay 01 for surgical/CT workup',
      'CT abdomen ordered; IV analgesia administered.'
    ],
    [
      'CF-4803', 'Jaden Miller', 24, 'MRN-51204',
      'Ankle inversion injury after basketball', 4,
      JSON.stringify({ hr: 78, bp: '122/78', spo2: 99, temp: 36.7, rr: 16 }),
      'IN_TREATMENT', 'fast-track', 'FT-01', 'cl-3',
      minsAgo(26), minsAgo(23), minsAgo(18), null, 0,
      'Fast-Track routed to offload Main ED (low acuity ESI 4)',
      'Ottawa ankle rules positive; X-ray in progress.'
    ],
    [
      'CF-4804', 'Evelyn Mercer', 79, 'MRN-20981',
      'Shortness of breath, COPD exacerbation', 2,
      JSON.stringify({ hr: 104, bp: '144/86', spo2: 89, temp: 37.6, rr: 26 }),
      'IN_TREATMENT', 'ed', 'ED-02', 'cl-1',
      minsAgo(48), minsAgo(46), minsAgo(40), null, 0,
      'Priority ESI 2 respiratory bay assignment',
      'On 4L NC O2; nebulized albuterol + steroids started.'
    ],
    [
      'CF-4805', 'Lucas Thompson', 6, 'MRN-91023',
      'Barking cough and mild stridor (croup)', 3,
      JSON.stringify({ hr: 122, bp: '98/62', spo2: 96, temp: 38.1, rr: 26 }),
      'IN_TREATMENT', 'pediatrics', 'PED-01', 'cl-7',
      minsAgo(31), minsAgo(28), minsAgo(22), null, 0,
      'Routed to Pediatrics ED specialist bay',
      'Single dose oral dexamethasone given; observing.'
    ],
    [
      'CF-4806', 'Nadia Al-Mansoor', 52, 'MRN-66320',
      'Mild dehydration post-gastroenteritis, stable', 4,
      JSON.stringify({ hr: 84, bp: '116/72', spo2: 99, temp: 36.9, rr: 16 }),
      'READY_DISCHARGE', 'obs', 'OBS-01', 'cl-8',
      minsAgo(95), minsAgo(90), minsAgo(80), null, 0,
      'Transferred to Observation Lounge to free Main ED bay',
      'Tolerating PO fluids; discharge instructions printed.'
    ],
    [
      'CF-4807', 'Robert Chen', 45, 'MRN-44910',
      'High-grade fever & rigors, suspected sepsis', 1,
      JSON.stringify({ hr: 132, bp: '86/54', spo2: 92, temp: 39.6, rr: 28 }),
      'IN_TREATMENT', 'trauma', 'TR-01', 'cl-6',
      minsAgo(19), minsAgo(18), minsAgo(17), null, 0,
      'ESI 1 immediate Resus bay allocation',
      'Sepsis bundle active: 30mL/kg crystalloid + broad-spec abx.'
    ],
    // Waiting patients (creates realistic queue pressure to demonstrate CareFlow)
    [
      'CF-4808', 'Chloe Bennett', 29, 'MRN-33018',
      '3cm forearm laceration, bleeding controlled', 4,
      JSON.stringify({ hr: 82, bp: '120/76', spo2: 99, temp: 36.8, rr: 16 }),
      'WAITING_BAY', 'ed', null, null,
      minsAgo(34), minsAgo(29), null, null, 24,
      'Currently queued in Main ED — Fast-Track transfer recommended',
      'Needs 4-5 interrupted sutures.'
    ],
    [
      'CF-4809', 'Samuel Okafor', 58, 'MRN-77541',
      'Intermittent palpitations & lightheadedness', 2,
      JSON.stringify({ hr: 118, bp: '136/84', spo2: 97, temp: 36.9, rr: 19 }),
      'WAITING_BAY', 'ed', null, null,
      minsAgo(18), minsAgo(14), null, null, 11,
      'Queued in Main ED — Cardiac Care Unit has open bay',
      'History of paroxysmal AFib.'
    ],
    [
      'CF-4810', 'Hannah Abbott', 41, 'MRN-11982',
      'Persistent migraine with photophobia', 3,
      JSON.stringify({ hr: 88, bp: '128/80', spo2: 99, temp: 36.6, rr: 17 }),
      'WAITING_BAY', 'ed', null, null,
      minsAgo(41), minsAgo(36), null, null, 29,
      'Queued in Main ED; awaiting next available bay',
      'No focal neuro deficits.'
    ],
    [
      'CF-4811', 'Derek Morales', 19, 'MRN-55821',
      'Sore throat and earache x2 days', 5,
      JSON.stringify({ hr: 74, bp: '114/70', spo2: 99, temp: 37.3, rr: 15 }),
      'WAITING_TRIAGE', 'ed', null, null,
      minsAgo(12), null, null, null, 38,
      'Awaiting initial triage — candidate for Fast-Track',
      'Walk-in arrival.'
    ],
    [
      'CF-4812', 'Grace Holloway', 63, 'MRN-60492',
      'Dizziness and near-syncope on standing', 3,
      JSON.stringify({ hr: 94, bp: '104/66', spo2: 97, temp: 36.8, rr: 18 }),
      'WAITING_BAY', 'ed', null, null,
      minsAgo(27), minsAgo(21), null, null, 19,
      'Queued in Main ED; orthostatics positive at triage',
      'Awaiting telemetry bay.'
    ],
  ];
  for (const p of patients) insertPatient.run(...p);

  const insertBay = db.prepare(`
    INSERT INTO bays (id, department_id, label, status, acuity_capable, patient_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const now = new Date().toISOString();
  const bays = [
    // Main ED (8 bays) - heavily loaded to show overcrowding mitigation
    ['ED-01', 'ed', 'ED Bay 01', 'OCCUPIED', 1, 'CF-4802', now],
    ['ED-02', 'ed', 'ED Bay 02', 'OCCUPIED', 1, 'CF-4804', now],
    ['ED-03', 'ed', 'ED Bay 03', 'CLEANING', 2, null, now],
    ['ED-04', 'ed', 'ED Bay 04', 'OCCUPIED', 2, null, now],
    ['ED-05', 'ed', 'ED Bay 05', 'OCCUPIED', 3, null, now],
    ['ED-06', 'ed', 'ED Bay 06', 'OCCUPIED', 3, null, now],
    ['ED-07', 'ed', 'ED Bay 07', 'AVAILABLE', 3, null, now],
    ['ED-08', 'ed', 'ED Bay 08', 'CLEANING', 4, null, now],

    // Fast-Track (6 bays) - plenty of capacity!
    ['FT-01', 'fast-track', 'FT Room 01', 'OCCUPIED', 4, 'CF-4803', now],
    ['FT-02', 'fast-track', 'FT Room 02', 'AVAILABLE', 4, null, now],
    ['FT-03', 'fast-track', 'FT Room 03', 'AVAILABLE', 4, null, now],
    ['FT-04', 'fast-track', 'FT Room 04', 'AVAILABLE', 5, null, now],
    ['FT-05', 'fast-track', 'FT Room 05', 'AVAILABLE', 5, null, now],
    ['FT-06', 'fast-track', 'FT Room 06', 'CLEANING', 5, null, now],

    // Cardiac Care Unit (5 bays)
    ['CCU-01', 'cardiac', 'CCU Bay 01', 'OCCUPIED', 1, 'CF-4801', now],
    ['CCU-02', 'cardiac', 'CCU Bay 02', 'AVAILABLE', 1, null, now],
    ['CCU-03', 'cardiac', 'CCU Bay 03', 'AVAILABLE', 2, null, now],
    ['CCU-04', 'cardiac', 'CCU Bay 04', 'OCCUPIED', 2, null, now],
    ['CCU-05', 'cardiac', 'CCU Bay 05', 'AVAILABLE', 2, null, now],

    // Trauma & Resus (4 bays)
    ['TR-01', 'trauma', 'Resus Bay 01', 'OCCUPIED', 1, 'CF-4807', now],
    ['TR-02', 'trauma', 'Resus Bay 02', 'AVAILABLE', 1, null, now],
    ['TR-03', 'trauma', 'Trauma Bay 03', 'AVAILABLE', 1, null, now],
    ['TR-04', 'trauma', 'Trauma Bay 04', 'CLEANING', 2, null, now],

    // Pediatrics (5 bays)
    ['PED-01', 'pediatrics', 'Peds Bay 01', 'OCCUPIED', 2, 'CF-4805', now],
    ['PED-02', 'pediatrics', 'Peds Bay 02', 'AVAILABLE', 2, null, now],
    ['PED-03', 'pediatrics', 'Peds Bay 03', 'AVAILABLE', 3, null, now],
    ['PED-04', 'pediatrics', 'Peds Bay 04', 'AVAILABLE', 3, null, now],
    ['PED-05', 'pediatrics', 'Peds Bay 05', 'AVAILABLE', 4, null, now],

    // Observation & Discharge Lounge (6 bays)
    ['OBS-01', 'obs', 'Obs Pod 01', 'OCCUPIED', 4, 'CF-4806', now],
    ['OBS-02', 'obs', 'Obs Pod 02', 'AVAILABLE', 4, null, now],
    ['OBS-03', 'obs', 'Obs Pod 03', 'AVAILABLE', 4, null, now],
    ['OBS-04', 'obs', 'Obs Pod 04', 'AVAILABLE', 5, null, now],
    ['OBS-05', 'obs', 'Obs Pod 05', 'AVAILABLE', 5, null, now],
    ['OBS-06', 'obs', 'Obs Pod 06', 'AVAILABLE', 5, null, now],
  ];
  for (const b of bays) insertBay.run(...b);

  const insertEvent = db.prepare(`
    INSERT INTO handoff_events (patient_id, event_type, from_dept, to_dept, summary, actor, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const events = [
    ['CF-4801', 'ROUTED', 'ed', 'cardiac', 'Arthur Pendelton (ESI 2) auto-routed to CCU-01; saved ~28m ED wait.', 'CareFlow Engine', minsAgo(39)],
    ['CF-4807', 'BAY_ASSIGNED', null, 'trauma', 'Robert Chen (ESI 1) assigned immediately to Resus Bay 01.', 'Triage RN', minsAgo(17)],
    ['CF-4806', 'DISCHARGE_READY', 'ed', 'obs', 'Nadia Al-Mansoor moved to Observation Lounge; ready for discharge.', 'Nurse Maya Patel', minsAgo(15)],
    ['CF-4808', 'TRANSFER_SUGGESTED', 'ed', 'fast-track', 'CareFlow recommends moving Chloe Bennett (ESI 4) to Fast-Track (4 rooms open).', 'CareFlow Engine', minsAgo(8)],
    ['CF-4809', 'TRANSFER_SUGGESTED', 'ed', 'cardiac', 'CareFlow recommends routing Samuel Okafor (ESI 2, palpitations) to CCU-02.', 'CareFlow Engine', minsAgo(5)],
  ];
  for (const e of events) insertEvent.run(...e);

  const insertAppt = db.prepare(`
    INSERT INTO appointments (
      id, patient_name, age, phone, reason, department_id, clinician_id,
      scheduled_for, duration_mins, status, estimated_wait_mins, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const minsAhead = (m) => new Date(Date.now() + m * 60_000).toISOString();
  const appts = [
    ['APT-201', 'Clara Jenkins', 44, '555-0142', 'Follow-up ECG & blood pressure check', 'cardiac', 'cl-5', minsAhead(25), 20, 'SCHEDULED', 6, now],
    ['APT-202', 'Noah Ramirez', 9, '555-0198', 'Persistent earache & fever follow-up', 'pediatrics', 'cl-7', minsAhead(40), 20, 'SCHEDULED', 4, now],
    ['APT-203', 'Priya Deshmukh', 29, '555-0117', 'Suture removal & wound check', 'fast-track', 'cl-3', minsAhead(55), 15, 'SCHEDULED', 3, now],
    ['APT-204', 'Benjamin Cole', 53, '555-0163', 'Post-discharge hydration & lab review', 'obs', 'cl-8', minsAhead(75), 25, 'SCHEDULED', 5, now],
    ['APT-205', 'Sienna Brooks', 36, '555-0185', 'Acute ankle sprain evaluation', 'fast-track', 'cl-4', minsAhead(95), 20, 'SCHEDULED', 4, now],
  ];
  for (const a of appts) insertAppt.run(...a);
}
