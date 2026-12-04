# AquaCompute Frontend — Classic Emerald Ink & Champagne Dashboard

Simple, beginner-friendly React + TypeScript + Vite dashboard styled consistently in **Emerald Ink (`#064E3B`)** and **Champagne (`#F8E7C9`)**.

## Setup & Run Locally

```powershell
cd frontend
copy .env.example .env   # Optional; Vite proxies /api to http://localhost:8000 by default
npm install
npm run dev
```

Open `http://localhost:5173`. Ensure the FastAPI backend is running on `http://localhost:8000`.

## Tests & Production Build

```powershell
cd frontend
npm test
npm run build
```

## Dashboard Layout

- **Main 5-Question Summary**: Shows at a glance (1) which AWS server is monitored, (2) estimated water footprint in liters (or *"Not enough data to estimate"*), (3) selected time period, (4) plain-English reason, and (5) top advisory action.
- **Resource Breakdown & Trend**: Multi-resource comparison table, fleet **Total Estimated Water Footprint** across monitored servers, and simple bar trend chart (`TrendChart.tsx`) over `Last 1 hour`, `Last 6 hours`, `Last 24 hours`, or `Last 7 days`.
- **Solutions Tabs**:
  - **Recommendations (`Advisory Only`)**: Plain-English sizing and scheduling suggestions (never modifies AWS resources automatically).
  - **What-If Simulator (`Simulated Scenario`)**: Compare server types, CPU levels, and runtime hours with potential water savings.
  - **AquaMind Guide (`RAG Assistant`)**: Simple-English server brief + Q&A powered by Person 1's Amazon Bedrock Knowledge Base endpoint, with starter prompts and expandable citations.
- **Expandable Technical Details**: Keeps raw CloudWatch metrics, formula assumptions, backend readiness checks, and synthetic workload testing tucked cleanly out of the way for non-technical users.
