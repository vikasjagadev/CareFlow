import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WaitingRoomBoard } from '../components/WaitingRoomBoard';
import { BayBoard } from '../components/BayBoard';
import type { Bay, DepartmentMetric, Patient } from '../types';

const mockDepartments: DepartmentMetric[] = [
  {
    id: 'fast-track',
    name: 'Express Primary Care',
    code: 'EPC',
    total_bays: 2,
    avg_turnover_mins: 12,
    diversion_status: 'OPEN',
    specialty_tags: ['minor'],
    occupiedBays: 0,
    cleaningBays: 1,
    availableBays: 1,
    totalBays: 2,
    queuedCount: 1,
    readyDischargeCount: 0,
    activePatientsCount: 1,
    occupancyPct: 0,
    crowdingScore: 15,
    estimatedWaitMins: 9,
    loadState: 'OPTIMAL',
    cliniciansAvailable: 2,
  },
];

const mockPatients: Patient[] = [
  {
    id: 'CF-9001',
    name: 'Alice Johnson',
    age: 32,
    mrn: 'MRN-11111',
    chief_complaint: 'Ankle sprain',
    esi_level: 4,
    vitals: { hr: 78, bp: '120/78', spo2: 99, temp: 36.8, rr: 16 },
    status: 'WAITING_BAY',
    department_id: 'fast-track',
    bay_id: null,
    clinician_id: null,
    arrival_at: new Date().toISOString(),
    triage_at: new Date().toISOString(),
    bay_assigned_at: null,
    discharged_at: null,
    predicted_wait_mins: 9,
    routing_reason: 'Express Primary Care',
    notes: '',
    waitMins: 10,
    priorityScore: 120,
  },
];

const mockBays: Bay[] = [
  {
    id: 'FT-01',
    department_id: 'fast-track',
    label: 'EPC Room 01',
    status: 'AVAILABLE',
    acuity_capable: 4,
    patient_id: null,
    updated_at: new Date().toISOString(),
  },
  {
    id: 'FT-02',
    department_id: 'fast-track',
    label: 'EPC Room 02',
    status: 'CLEANING',
    acuity_capable: 4,
    patient_id: null,
    updated_at: new Date().toISOString(),
  },
];

describe('CareFlow Frontend Components', () => {
  it('WaitingRoomBoard displays anonymized patient ID, position card, and predicted wait time', () => {
    render(<WaitingRoomBoard patients={mockPatients} departments={mockDepartments} />);
    expect(screen.getByText('CF-9001')).toBeInTheDocument();
    expect(screen.getByText('(A. J.)')).toBeInTheDocument();
    expect(screen.getByText('Your Queue Position & Estimated Wait')).toBeInTheDocument();
    expect(screen.getAllByText(/~9 min/).length).toBeGreaterThanOrEqual(1);
  });

  it('BayBoard displays room turnover status', () => {
    render(<BayBoard departments={mockDepartments} bays={mockBays} patients={[]} />);
    expect(screen.getByText('FT-01')).toBeInTheDocument();
    expect(screen.getByText('Mark Clean')).toBeInTheDocument();
  });
});
