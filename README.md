# AquaCompute — Cloud-Based Water Footprint Monitoring and Optimization System

AquaCompute monitors real AWS EC2 compute telemetry via Amazon CloudWatch, persists timestamped snapshots in DynamoDB/S3, and pairs live metrics with **AquaMind**, an Amazon Bedrock Knowledge Base RAG assistant for cloud sustainability and Water Usage Effectiveness (WUE) guidance.

## Repository Structure

```text
AquaCompute/
├── backend/                  # Person 1: FastAPI, Boto3 AWS pipeline, AquaMind RAG, SAM & IAM
│   ├── app/
│   ├── infra/                # IAM policy templates + AWS SAM deployment template
│   ├── rag_docs/             # Guidance for uploading RAG source docs to S3
│   ├── tests/                # Pytest suite (error handling, permissions, contracts, security)
│   ├── .env.example
│   ├── requirements.txt
│   └── README.md
├── frontend/
│   └── README.md             # Person 2 handoff guide for the future React UI
├── .gitignore
└── README.md
```

## Division of Scope (Person 1 vs. Person 2)

| Owner | Scope | Status |
| :--- | :--- | :--- |
| **Person 1 — Cloud, Backend & RAG Engineer** | FastAPI backend, Boto3 CloudWatch EC2 telemetry, DynamoDB & S3 storage, EventBridge + Lambda collector, API Gateway SAM template, IAM policies, CloudWatch logging/alarms, AquaMind Bedrock KB RAG, API contracts | **Implemented** |
| **Person 2 — AI & Application Engineer** | Documented water-footprint estimation engine (`backend/app/analytics/`), advisory optimization & what-if simulator, plain-English resource overview API, validation tests, and classic Emerald Ink (`#064E3B`) & Champagne (`#F8E7C9`) React dashboard (`frontend/`) | **Implemented** |

## Data Provenance Policy (Live vs. Calculated vs. Simulated)

AquaCompute strictly separates real AWS telemetry from downstream calculations and simulations:

1. **`live_aws_data` (`is_live_aws_data: true`)**: Real EC2 metadata (`DescribeInstances`) and CloudWatch metrics (`CPUUtilization`, `NetworkIn`, `NetworkOut`, `DiskReadOps`, `DiskWriteOps`, `DiskReadBytes`, `DiskWriteBytes`, `StatusCheckFailed`). If CloudWatch has no datapoints for a metric, the backend returns `status: "unavailable"` and `value: null`—never synthetic numbers. Note that basic EC2 CloudWatch metrics use a 5-minute (`300s`) aggregation interval and are delayed, not instantaneous.
2. **`calculated_estimate` (`is_calculated_estimate: true`)**: Computed by Person 2's `AquaComputeWaterFootprintCalculator` using documented power/PUE/WUE formulas. If `CPUUtilization` is unavailable, the backend returns HTTP `422 insufficient_data` rather than inventing a CPU value.
3. **`simulated_scenario` / `simulated_test_input`**: Used only by the What-If Simulator (`/api/v1/analytics/what-if`) and the explicit Synthetic Test Mode in Optimization Evaluation (`/api/v1/analytics/recommendations` with `use_live_metrics=false`).
4. **Important limitation**: Amazon CloudWatch **does not directly measure liters of water** consumed by an EC2 instance. AquaMind and all UI/API views explicitly state this limitation.

## Water-Footprint Estimation Methodology (Module A)

Implemented in [backend/app/analytics/water_footprint.py](backend/app/analytics/water_footprint.py) and [backend/app/analytics/instance_profiles.py](backend/app/analytics/instance_profiles.py):

1. **IT Server Power ($P_{\text{IT}}$ in Watts)** — Linear CPU utilization model (Fan et al., ISCA 2007) parameterized by vCPU-normalized EC2 power profiles (Cloud Carbon Footprint / Teads AWS EC2 / SPECpower methodology):
   $$P_{\text{IT}}(u) = P_{\text{idle}} + (P_{\text{max}} - P_{\text{idle}}) \cdot \left(\frac{u}{100}\right)$$
2. **IT Energy ($E_{\text{IT}}$ in kWh)** over `window_hours` ($T$):
   $$E_{\text{IT}} = \frac{P_{\text{IT}}(u) \times T}{1000}$$
3. **Total Facility Energy ($E_{\text{total}}$ in kWh)** using **PUE** (default `1.15`, AWS Sustainability benchmark):
   $$E_{\text{total}} = E_{\text{IT}} \times \text{PUE}$$
4. **Estimated Direct Water Footprint (Liters)** using **The Green Grid WUE** definition ($\text{WUE} = \text{Site Water (L)} / E_{\text{IT}}\text{ (kWh)}$):
   $$\text{Water (L)} = E_{\text{IT}} \times \text{WUE}$$
   - Default AWS direct WUE: **0.15 L/kWh** (AWS 2024 Water Stewardship global average, `sustainability.aboutamazon.com/environment/the-cloud`).
   - Industry comparison benchmark: **1.80 L/kWh** (LBNL / Mytton 2021 *npj Clean Water* legacy + indirect cooling/electricity average).
5. **Uncertainty & Limitations**:
   - Reports a **±40% uncertainty band** (`0.60x` to `1.40x`) to reflect unmeasured multi-tenant host sharing, memory/disk power variance, and regional cooling differences.
   - AWS does not publish per-EC2-instance or per-AZ water meters; CloudWatch CPU is an indirect proxy.

## Advisory Optimization & What-If Simulator (Module B)

- **Advisory Optimization** (`POST /api/v1/analytics/recommendations`): Classifies collected CPU samples into `idle` (<5%), `underutilized` (5–20%), `moderate` (20–70%), `high` (>=70%), or `insufficient_data` (empty), and suggests non-destructive reviews (off-hours scheduling, downsizing, or Graviton migration; warns against downsizing at high CPU). **AquaCompute never starts, stops, resizes, or modifies AWS resources automatically.**
- **What-If Simulator** (`POST /api/v1/analytics/what-if`): Compares baseline vs. candidate EC2 instance types, CPU levels, and runtime hours with projected water/energy deltas.

## AWS Architecture & Services

- **Amazon EC2 & Amazon CloudWatch**: Live instance metadata and standard metrics (plus structured JSON backend logs and recommended alarms).
- **AWS Lambda + Amazon EventBridge Scheduler**: Periodic metric collection (`app.lambda_fn.collector_handler.handler`) and optional serverless API hosting (`app.lambda_fn.api_handler.handler`).
- **Amazon DynamoDB**: `AquaComputeReadings` (partition key `instance_id`, sort key `collected_at`) and `AquaComputeCollectionRuns` (partition key `run_id`).
- **Amazon S3**: Stores archived JSON metric reports (`reports/`) and curated RAG documents (`rag-docs/`).
- **Amazon API Gateway (HTTP API)**: Exposes FastAPI routes when deployed via AWS SAM.
- **Amazon Bedrock + Knowledge Bases (AquaMind)**: Grounded Q&A via `bedrock-agent-runtime:Retrieve` and `bedrock-runtime:Converse` with exact source citations.
- **Amazon Athena *(Optional / Not Provisioned)***: Omitted from the default stack to keep prototype costs minimal; can be added later over S3 `reports/` if large multi-month historical Parquet/JSON queries are needed (\$5/TB scanned).

## Least-Privilege IAM Permissions

Policy templates are located in [backend/infra/iam-policies/](backend/infra/iam-policies/):

- [backend-runtime-policy.json](backend/infra/iam-policies/backend-runtime-policy.json): `ec2:DescribeInstances`, `cloudwatch:GetMetricData`/`GetMetricStatistics`/`ListMetrics`, `dynamodb:PutItem`/`GetItem`/`Query`/`Scan` on AquaCompute tables, scoped `s3:ListBucket`/`GetObject`/`PutObject` on `reports/*` and `rag-docs/*`, `logs:CreateLogGroup`/`CreateLogStream`/`PutLogEvents` on `/aquacompute/*`, and `bedrock:Retrieve`/`InvokeModel`.
- [lambda-collector-policy.json](backend/infra/iam-policies/lambda-collector-policy.json): Scoped read on EC2/CloudWatch + write-only `dynamodb:PutItem`, `s3:PutObject` (`reports/*`), and Lambda CloudWatch Logs.
- [bedrock-kb-service-policy.json](backend/infra/iam-policies/bedrock-kb-service-policy.json): Read-only `s3:GetObject`/`ListBucket` on `rag-docs/*` and `bedrock:InvokeModel` for embeddings.

## Recommended CloudWatch Alarms & Dashboard Metrics

Defined in [backend/infra/template.yaml](backend/infra/template.yaml):

- **Alarms**:
  - `aquacompute-collector-errors-*`: `AWS/Lambda` `Errors >= 1` over 5 minutes.
  - `aquacompute-api-5xx-*`: `AWS/ApiGateway` `5XXError >= 3` over 5 minutes.
  - *(Recommended for target EC2)*: `AWS/EC2` `StatusCheckFailed >= 1` and sustained low/idle `CPUUtilization < 5%` for right-sizing alerts.
- **Dashboard widgets**:
  - Target EC2 `CPUUtilization`, `NetworkIn`/`NetworkOut`, `StatusCheckFailed`
  - Collector Lambda `Invocations`, `Duration`, `Errors`
  - DynamoDB `ConsumedReadCapacityUnits` / `ConsumedWriteCapacityUnits` & `ThrottledRequests`
  - API Gateway `Count`, `4XXError`, `5XXError`, `Latency`

## Cost Considerations (Account `584120133247` / `Inchara-Cloud`)

- **Free / Very Low Cost**: IAM (free), DynamoDB on-demand/free tier, EventBridge Scheduler (14M/month free tier), Lambda (1M requests/month free tier), S3 (5 GB free in first 12 months), basic 5-minute EC2 CloudWatch metrics (free).
- **Watch Out For**:
  - **Detailed EC2 monitoring (1-min)**: Incurs per-metric charges if enabled on EC2. Keep `CLOUDWATCH_METRIC_PERIOD_SECONDS=300` unless 1-minute resolution is needed.
  - **Bedrock Knowledge Base vector store**: Provisioning an **Amazon OpenSearch Serverless** collection carries minimum OCU hourly charges (~$175–$350+/month if left active). Only provision when ready, consider lower-cost vector backends (e.g., S3 Vectors where supported in your region), and tear down after demos.
  - **Bedrock model inference**: Pay-per-token (no AWS free tier).

## Quick Start & Testing Real AWS Data

1. **Backend (`backend/`)**: See [backend/README.md](backend/README.md) to configure `backend/.env` (`AWS_REGION`, `AWS_PROFILE`, `EC2_INSTANCE_ID`), run `pytest`, and start FastAPI on `http://localhost:8000`.
2. **Frontend (`frontend/`)**: See [frontend/README.md](frontend/README.md) to run the functional React verification console on `http://localhost:5173`.
3. **Testing with Real AWS Data (`Inchara-Cloud` / Account `584120133247`)**:
   - Install AWS CLI v2 if not already installed and authenticate locally using a read-only IAM / AWS SSO profile (for example, `aws configure sso` or `aws sso login --profile inchara-readonly`) — never hardcode secret keys in source or `.env.example`.
   - Copy `backend/.env.example` to `backend/.env` (ignored by Git) and set your real `AWS_REGION`, `AWS_PROFILE`, and `EC2_INSTANCE_ID` (`i-...`).
   - Start backend + frontend and click **Refresh Data**; verify `/api/v1/config/status` reports `configured_ready_for_live_ec2: true` and live metrics show **Live AWS Data** with CloudWatch timestamps.
   - If AWS credentials or an EC2 instance are not configured yet, the dashboard displays **AWS is not connected yet** cleanly and still allows verifying the **What-If Simulator** and **Practice Recommendation Check**.
