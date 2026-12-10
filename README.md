# CareFlow — Outpatient Flow & Appointment Coordination Platform

CareFlow is a pilot-ready full-stack healthcare coordination platform designed to reduce outpatient waiting times, prevent clinic overcrowding, and help patients discover available appointments across a multi-hospital network using **100% synthetic data**.

## Core Features
1. **Predictive Waiting-Time Estimates**: `wait = f(queue length, doctor avg consult time, current delay, historical no-show rate, time-of-day factor)` returning a min–max range + confidence (`high` / `medium` / `low`), recomputed on every queue event, with **MAE accuracy tracking** on `/admin`.
2. **Smart Appointment Scheduling**: Doctor availability & slot generation, double-booking prevention (`409 Conflict`), lowest-expected-wait slot recommendation, no-show risk prediction with controlled overbooking suggestions, Staff Calendar view, and stubbed Email/SMS reminder hooks.
3. **Hospital Resource Demand Forecasting**: 8-hour arrival demand vs. capacity forecast (moving average + day/hour seasonality) with Recharts visualization and real-time clinician reallocation.
4. **Live Queue Optimization**: Priority-tier ordering (`emergency > elderly/pregnant > normal`), Receptionist queue reordering, fairness anti-starvation optimization with per-decision explanations, Socket.IO real-time updates, and a patient-facing *"Your Position & Estimated Wait"* screen (`/waiting`).
5. **Multi-Hospital Availability Discovery**: Search by specialty, location, date, and distance slider, sorted by lowest wait or earliest slot, with Hospital Cards and an interactive **Leaflet** Map view (`/discover`).
6. **Hardening & Privacy**: `helmet`, `express-rate-limit`, CORS, Zod validation, `AuditLog` tracking, `AES-256-GCM` field-level encryption for sensitive phone numbers, phone masking on public views, and a Privacy & Synthetic Data Consent screen.

## Tech Stack
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS, React Router, Recharts, Leaflet, Socket.IO Client, Vitest
- **Backend**: Node.js, Express, MongoDB + Mongoose (with automatic `mongodb-memory-server` fallback), Socket.IO, JWT + refresh tokens, `bcryptjs`, Zod, `helmet`, `express-rate-limit`, Jest + Supertest

## Seeded Demo Accounts (Synthetic Pilot)
| Role | Email | Password |
| :--- | :--- | :--- |
| **Patient** | `patient@careflow.org` | `patient123` |
| **Receptionist / Staff** | `reception@careflow.org` | `careflow123` |
| **Doctor (Cardiology)** | `doctor@careflow.org` | `careflow123` |
| **Hospital Admin** | `admin@careflow.org` | `careflow123` |
| **Super Admin** | `superadmin@careflow.org` | `careflow123` |

## Quick Start

```powershell
# 1. Copy environment template (optional — works zero-config with in-memory MongoDB)
Copy-Item .env.example .env

# 2. Seed 3 hospitals, 20 doctors, 500 patients, and 6 months of synthetic history
npm.cmd run seed

# 3. Run the scripted end-to-end demo
npm.cmd run demo

# 4. Build frontend & start the full-stack server on http://localhost:3001
npm.cmd run build
npm.cmd start
```

## Testing & Linting

```powershell
# ESLint
npm.cmd run lint

# Backend tests (Jest + Supertest)
npm.cmd --prefix server test

# Frontend tests (Vitest + Testing Library)
npm.cmd --prefix client test
```
