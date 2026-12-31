# SpeakSphere AI — GitHub Actions CI/CD Setup Guide (Google Cloud Run + WIF)

This guide documents the complete CI/CD pipeline for **SpeakSphere AI** using **GitHub Actions**, **Google Cloud Run**, and keyless **Workload Identity Federation (WIF / OIDC)**—with **zero permanent service-account JSON keys**.

---

## 1. Existing Project Findings

| Component | Detected Configuration |
| --- | --- |
| Frontend | React 19 + Vite 8 (`npm run build` → `dist/`) |
| Backend | Express 4 + WebSocket (`ws`) started via `node server.js` (`0.0.0.0:$PORT`) |
| Health Endpoint | `GET /api/health` (returns HTTP `200` with `{"ok":true,...}`) |
| Lockfile | `bun.lock` (frozen installs via `bun install --frozen-lockfile`) |
| Firebase / GCP Project ID | `independent-bus-7cf5x` (from `firebase-applet-config.json`) |
| Firebase Project Number | `619536112561` (from `messagingSenderId` in `firebase-applet-config.json`) |
| Firestore Database ID | `ai-studio-095ecbe6-4c9a-466a-b8ce-47893bdf0f4a` |
| Container Build | `Dockerfile` + `.dockerignore` (Node 22 + Bun frozen install, non-root user) |

> **Note:** Your workspace also contains `render.yaml` and `vercel.json` from earlier split-deploy scaffolding. The GitHub Actions CD workflow deploys exclusively to your **existing Google Cloud Run service** via WIF/OIDC without modifying those files.

---

## 2. CI/CD Architecture

```
feature/* or bugfix/*
        │  push / pull_request
        ▼
  ┌────────────────────────────────────────────┐
  │ .github/workflows/ci.yml                   │
  │ Job: "Lint, Test, Security & Build"        │
  │  1. Frozen Bun install + cache             │
  │  2. Secret & VITE_ env safety checks       │
  │  3. Syntax lint (server.js & server/*.js)  │
  │  4. Unit & integration tests (node:test)   │
  │  5. Production Vite build & artifact check │
  │  6. Backend startup smoke test (/api/health)│
  │  7. Advisory dependency audit (bun audit)  │
  └────────────────────────────────────────────┘
        │  Approved PR merged into `main` + CI = success
        ▼
  ┌────────────────────────────────────────────┐
  │ .github/workflows/cd.yml                   │
  │ Trigger: workflow_run (main, push, success)│
  │  1. Checkout exact verified commit SHA     │
  │  2. Verify 5 required GitHub Variables     │
  │  3. Authenticate via WIF / OIDC (keyless)  │
  │  4. Deploy source → existing Cloud Run svc │
  │     (preserves all existing env vars)      │
  │  5. Poll <SERVICE_URL>/api/health (HTTP 200)│
  └────────────────────────────────────────────┘
```

### Workflow Safeguards
- **Pull requests never deploy** and never receive production WIF tokens.
- **Failed CI blocks CD**: `workflow_run` only triggers deployment when `conclusion == 'success'` and `head_branch == 'main'` and `event == 'push'`.
- **No concurrent production deploys**: `concurrency: { group: speaksphere-cloudrun-production, cancel-in-progress: false }`.
- **Exact commit promotion**: checks out `github.event.workflow_run.head_sha`.
- **Existing production env vars preserved**: `deploy-cloudrun@v2` does **not** pass `clear_env_vars` or overwrite your Cloud Run Firebase/Gemini environment variables.
- **No permanent JSON keys**: uses `permissions: { contents: read, id-token: write }` with `google-github-actions/auth@v2`.

---

## 3. GitHub Actions Repository Variables

Navigate to:
**GitHub → Repository → Settings → Secrets and variables → Actions → Variables**

Add all five **Repository Variables**:

| Variable Name | Value | Status |
| --- | --- | --- |
| `GCP_PROJECT_ID` | `independent-bus-7cf5x` *(confirm this is the GCP project hosting your Cloud Run service)* | Detected from `firebase-applet-config.json` — **verify before deploying** |
| `GCP_REGION` | `<YOUR_CLOUD_RUN_REGION>` *(e.g., `asia-east1` — confirm in Cloud Run Console)* | **Requires manual configuration** |
| `GCP_SERVICE` | `<YOUR_CLOUD_RUN_SERVICE_NAME>` *(exact existing Cloud Run service name)* | **Requires manual configuration** |
| `WIF_PROVIDER` | `projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL_ID>/providers/<PROVIDER_ID>` | **Requires manual configuration** (created in Section 5) |
| `WIF_SERVICE_ACCOUNT` | `<DEPLOY_SA_NAME>@<GCP_PROJECT_ID>.iam.gserviceaccount.com` | **Requires manual configuration** (created in Section 5) |

Optional frontend build variable (only if your frontend calls a separate backend origin):

| Variable Name | Description |
| --- | --- |
| `VITE_API_BASE_URL` | Leave empty for single-service Cloud Run same-origin deployments. |

---

## 4. GitHub Actions Secrets

**No permanent deployment secrets or service-account JSON keys are required** when using Workload Identity Federation (WIF).

Keep all runtime application secrets configured directly on the **Google Cloud Run service** (not in GitHub, not in source code, and never prefixed with `VITE_`):
- `LSRW_GEMINI_API_KEY`
- `VOICE_GEMINI_API_KEY`
- `GUEST_SESSION_SECRET`
- `STORY_IMAGE_GEMINI_API_KEY` (optional)
- `FIREBASE_WEB_API_KEY` (optional; falls back to `firebase-applet-config.json`)
- `APP_URL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS` (as needed)

If you ever need to store a truly external credential that cannot use WIF, add it under:
**GitHub → Repository → Settings → Secrets and variables → Actions → Secrets**

---

## 5. Google Cloud Workload Identity Federation (WIF) Setup

Run these commands in **Google Cloud Shell** or an authenticated terminal after replacing `<GITHUB_OWNER>`, `<GITHUB_REPO>`, `<PROJECT_ID>`, `<PROJECT_NUMBER>`, `<REGION>`, and `<SERVICE_NAME>` with your real values.

```bash
# 1. Set your real values (DO NOT leave placeholders)
export PROJECT_ID="independent-bus-7cf5x"
export PROJECT_NUMBER="619536112561"
export REGION="<YOUR_CLOUD_RUN_REGION>"           # e.g., asia-east1
export SERVICE_NAME="<YOUR_CLOUD_RUN_SERVICE>"    # exact existing Cloud Run service name
export GITHUB_REPO="<GITHUB_OWNER>/<GITHUB_REPO>" # e.g., myorg/speaksphere-ai

export POOL_ID="github-actions-pool"
export PROVIDER_ID="github-oidc-provider"
export DEPLOY_SA="github-cloudrun-deployer"

gcloud config set project "${PROJECT_ID}"

# 2. Enable required Google Cloud APIs
gcloud services enable \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com

# 3. Create Workload Identity Pool
gcloud iam workload-identity-pools create "${POOL_ID}" \
  --location="global" \
  --display-name="GitHub Actions OIDC Pool"

# 4. Create OIDC Provider restricted strictly to your repository AND main branch
gcloud iam workload-identity-pools providers create-oidc "${PROVIDER_ID}" \
  --location="global" \
  --workload-identity-pool="${POOL_ID}" \
  --display-name="GitHub Actions OIDC Provider" \
  --issuer-uri="https://token.actions.githubusercontent.com/" \
  --attribute-mapping="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository == '${GITHUB_REPO}' && assertion.ref == 'refs/heads/main'"

# 5. Create dedicated deployment service account (no JSON keys!)
gcloud iam service-accounts create "${DEPLOY_SA}" \
  --display-name="SpeakSphere AI GitHub Cloud Run Deployer"

export DEPLOY_SA_EMAIL="${DEPLOY_SA}@${PROJECT_ID}.iam.gserviceaccount.com"

# 6. Grant minimum required IAM roles for deploying source to Cloud Run
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA_EMAIL}" \
  --role="roles/run.admin"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA_EMAIL}" \
  --role="roles/cloudbuild.builds.editor"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA_EMAIL}" \
  --role="roles/artifactregistry.writer"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA_EMAIL}" \
  --role="roles/storage.objectAdmin"

# Allow deployer SA to attach the Cloud Run runtime service account
# (Default Compute SA unless your service uses a custom runtime SA)
export RUNTIME_SA="$(gcloud run services describe "${SERVICE_NAME}" --region="${REGION}" --format='value(spec.template.spec.serviceAccountName)')"
if [ -z "${RUNTIME_SA}" ]; then
  export RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
fi

gcloud iam service-accounts add-iam-policy-binding "${RUNTIME_SA}" \
  --member="serviceAccount:${DEPLOY_SA_EMAIL}" \
  --role="roles/iam.serviceAccountUser"

# 7. Allow ONLY your GitHub repo on refs/heads/main to impersonate the deployer SA
gcloud iam service-accounts add-iam-policy-binding "${DEPLOY_SA_EMAIL}" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.repository/${GITHUB_REPO}"

# 8. Print the exact values to paste into GitHub Repository Variables
echo "GCP_PROJECT_ID      = ${PROJECT_ID}"
echo "GCP_REGION          = ${REGION}"
echo "GCP_SERVICE         = ${SERVICE_NAME}"
echo "WIF_PROVIDER        = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/providers/${PROVIDER_ID}"
echo "WIF_SERVICE_ACCOUNT = ${DEPLOY_SA_EMAIL}"
```

---

## 6. Main Branch Protection Settings

GitHub branch protection cannot be modified automatically from this container. Apply these settings manually under:
**GitHub → Repository → Settings → Branches → Add branch protection rule → `main`**

- [x] **Require a pull request before merging** (require at least 1 approval)
- [x] **Require status checks to pass before merging**
  - Select exact status check name: **`Lint, Test, Security & Build`**
- [x] **Require branches to be up to date before merging**
- [x] **Require conversation resolution before merging**
- [x] **Do not allow bypassing the above settings**
- [x] Keep **Allow force pushes** **disabled**
- [x] Keep **Allow deletions** **disabled**

Also configure GitHub Environment protection under **Settings → Environments → `production`**:
- Restrict deployment branches to **`main` only**.
- Optionally enable **Required reviewers** for an extra manual approval gate before Cloud Run rollout.

---

## 7. Deployment & Verification Procedure

1. Push a change to a `feature/*` or `bugfix/*` branch and open a Pull Request into `development` or `main`.
2. Confirm **`SpeakSphere AI — CI Validation`** runs and passes **`Lint, Test, Security & Build`**.
3. Confirm **`SpeakSphere AI — Cloud Run CD`** does **not** run on the PR.
4. Merge the approved PR into `main`.
5. Watch the **Actions** tab:
   - First, `SpeakSphere AI — CI Validation` runs on `main`.
   - Upon success, `SpeakSphere AI — Cloud Run CD` automatically triggers, authenticates via WIF, deploys the new revision to your existing Cloud Run service, and verifies `GET <SERVICE_URL>/api/health` returns HTTP `200` with `"ok":true`.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Missing required GitHub Actions repository variable(s)` | One of the 5 variables is empty | Add missing variable(s) under **Settings → Secrets and variables → Actions → Variables** |
| `Unable to generate Google Cloud access token` / `attribute_condition` error | Mismatched `GITHUB_REPO`, branch != `main`, or wrong `WIF_PROVIDER` | Verify `attribute-condition` matches `owner/repo` exactly and `ref == 'refs/heads/main'` |
| `Permission denied on iam.serviceAccounts.actAs` | Deployer SA lacks `roles/iam.serviceAccountUser` on the Cloud Run runtime SA | Re-run step 6 above for the exact runtime service account |
| `Cloud Run health check failed` | Container failed to start or `/api/health` did not return `200` | Check Cloud Run revision logs (`gcloud run services logs read`); previous healthy revision remains active if startup failed |
| `bun install --frozen-lockfile` fails | `package.json` updated without updating `bun.lock` | Run `bun install` locally and commit the updated `bun.lock` |

---

## 9. Rollback Procedure

Cloud Run keeps previous revisions immutable. If a deployment introduces an issue:

```bash
# 1. List recent revisions for your service
gcloud run revisions list \
  --service="<YOUR_CLOUD_RUN_SERVICE>" \
  --region="<YOUR_CLOUD_RUN_REGION>" \
  --project="independent-bus-7cf5x"

# 2. Shift 100% traffic back to the last known healthy revision
gcloud run services update-traffic "<YOUR_CLOUD_RUN_SERVICE>" \
  --region="<YOUR_CLOUD_RUN_REGION>" \
  --project="independent-bus-7cf5x" \
  --to-revisions="<LAST_HEALTHY_REVISION>=100"

# 3. Verify health endpoint
curl -i "https://<YOUR_CLOUD_RUN_URL>/api/health"
```

After rolling back traffic, open a `bugfix/revert-<commit>` PR against `main` using `git revert <bad-commit-sha>` so Git history stays consistent with production.
