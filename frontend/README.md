# AquaCompute Frontend (Person 2 Functional Verification UI)

Plain, functional React + TypeScript + Vite interface built to verify Person 1's backend APIs, Person 2's water-footprint/optimization/what-if modules, and live AWS CloudWatch telemetry before final UI styling.

## Setup & Run Locally

```powershell
cd frontend
copy .env.example .env   # Optional; Vite proxies /api to http://localhost:8000 by default
npm install
npm run dev
```

Open `http://localhost:5173`. Ensure the FastAPI backend is running on `http://localhost:8000` (with `http://localhost:5173` in `CORS_ALLOW_ORIGINS`).

## Build & Frontend Tests

```powershell
cd frontend
npm test
npm run build
```

## Implemented Verification Panels & Data Labels

| Panel | Backend Endpoints | Provenance Badge |
| :--- | :--- | :--- |
| Backend & AWS Readiness | `GET /api/v1/health`, `GET /api/v1/config/status` | Shows missing config & 300s CloudWatch delay notice |
| EC2 Metrics | `GET /api/v1/metrics/current` | `LIVE AWS TELEMETRY` (renders `Unavailable` when `null`) |
| Water-Footprint Estimation | `POST /api/v1/footprint/estimate`, `POST /api/v1/analytics/footprint/period` | `CALCULATED ESTIMATE` (shows `insufficient_data` if CPU missing) |
| Historical CloudWatch Trends | `GET /api/v1/metrics/history` | `LIVE AWS HISTORY` |
| Optimization Recommendations | `POST /api/v1/analytics/recommendations` | `ADVISORY ONLY` (plus explicit `SYNTHETIC TEST MODE` toggle) |
| What-If Simulator | `POST /api/v1/analytics/what-if`, `GET /api/v1/analytics/profiles` | `SIMULATED SCENARIO` |
| AquaMind Integration | `GET /api/v1/aquamind/status`, `POST /api/v1/aquamind/ask` | `BEDROCK KB CONFIGURED` or `NOT CONFIGURED` |
