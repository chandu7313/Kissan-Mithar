# CI/CD Pipeline Guide (GitHub Actions + AWS Lambda)

Automated path-filtered Continuous Integration and Continuous Deployment is defined in [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml).

## Pipeline Behavior (Change-Based & Fast)

1. **Change Detection (`detect-changes`)**
   - Inspects touched paths on every PR or push to `main` (`dorny/paths-filter@v3`).
   - Only tests and deploys the specific microservices/apps whose files changed. Documentation-only edits skip all builds and deployments.

2. **Selective Continuous Integration**
   - `test-domain-services`: Runs only for the changed service(s) under `services/*`.
   - `test-api-gateway`: Runs when any folder under `services/*` changes.
   - `test-km360-ml`: Runs when `KM_360/**` changes.
   - `test-web`: Runs when `web/**` changes.
   - `test-flutter`: Runs when `kissan_mithar_app/**` changes.
   - `validate-infra`: Runs when `template.yaml`, `docker-compose.platform.yml`, or `.github/workflows/ci-cd.yml` changes.

3. **Two-Mode Continuous Deployment (AWS `ap-southeast-2`)**
   - **Fast Selective CD (`deploy-changed-services`):** For normal code pushes (`services/*`, `KM_360/`, `web/`), builds ONLY the changed service container(s) with GitHub Actions layer caching (`type=gha`), pushes to their existing ECR repo, runs `aws lambda update-function-code`, and probes `/health` (~1–2 minutes instead of rebuilding all 10 containers).
   - **Full SAM Stack Deploy (`deploy-full-stack`):** Runs only when `template.yaml`, `docker-compose.platform.yml`, or `.github/workflows/ci-cd.yml` changes, or when triggered manually with `deploy_mode=full-sam` to provision/update CloudFormation infrastructure (`kissan-mithar-backend`).

## Required GitHub Repository Secrets
Configure these under **GitHub Repository -> Settings -> Secrets and variables -> Actions**:

| Secret | Description |
| :--- | :--- |
| `AWS_ACCESS_KEY_ID` | IAM access key with ECR/SAM/Lambda/CloudFormation deploy access |
| `AWS_SECRET_ACCESS_KEY` | IAM secret access key |
| `DATABASE_URL` | Supabase PostgreSQL PgBouncer URL (`:6543`) |
| `DIRECT_URL` | Direct PostgreSQL connection string |
| `JWT_SECRET` | `>= 32` character JWT signing secret |
| `INTERNAL_SERVICE_SECRET` | Shared HMAC-SHA256 internal microservice secret |
| `GEMINI_API_KEY` | Google Gemini API key (Agricultural AI Service) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name (`MediaService`) |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `FIREBASE_PROJECT_ID` | Firebase project ID (`Identity` & `Notification` services) |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account email |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin private key |
| `WEATHER_API_KEY` | OpenWeatherMap API key |
| `SMS_API_KEY` | SMS OTP provider API key |
