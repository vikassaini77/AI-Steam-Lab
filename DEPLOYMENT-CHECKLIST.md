# NeuroLab AI — Pre-Submission Deployment & Release Checklist (v0.1.9)

**App Identity:** `NeuroLab AI` | **App ID:** `744` | **Slug:** `neurolab-ai` | **Target Version:** `0.1.9`  
**Deployed Backend Target:** `https://neurolab-backend-uxhv.onrender.com` (via `render.yaml` `branch: main`)

---

## 1. Mandatory Pre-Release Gates (Current Audit Status)

- [x] **Frontend TypeScript Check**: `npm --prefix frontend run typecheck` (`0` errors)
- [x] **Frontend Lint Check**: `npm --prefix frontend run lint` (`0` errors, `0` warnings)
- [x] **Frontend Unit & Regression Tests**: `npx --prefix frontend vitest run` (**8 files, 47/47 tests passed**)
- [x] **Anna Production UI Bundle**: `npm --prefix frontend run build:anna` (`89` files, `5.782 MB` / `6,062,886` bytes in `bundle/`, zero `.map`/`.env`/secrets, zero `localhost` references, `0` external CDN URLs)
- [x] **Anna Schema & ACL Strict Check**: `npx anna-app validate --strict` (`passed` via `@anna-ai/app-schema`)
- [x] **Backend Automated Suite (Local)**: `257/257` passed across NL-001, NL-002, NL-003, physics numerical validation, API contracts, CORS, security & CI determinism
- [ ] **BLOCKER — Deploy Updated Backend to Render (`https://neurolab-backend-uxhv.onrender.com`)**: Local NL-001/NL-002/NL-003 backend fixes are **uncommitted**; live probe to `/api/experiments/measure/pendulum` with `observations: []` on Render currently still returns legacy `experimental_value: 0.0` until `main` is pushed and deployed.
- [ ] **Authenticate Anna CLI & Confirm Version `0.1.9` Availability**: `npx anna-app whoami` currently shows no logged-in account; must run `anna-app login --host https://anna.partners` and check `anna-app apps versions neurolab-ai`.

---

## 2. Production Configuration Verification Snapshot

| Component | Verified Value / Location | Status |
| --- | --- | --- |
| Anna Identity Cache | `.anna/app.json` (`app_id: 744`, `slug: "neurolab-ai"`, `handle: "vikas-saini"`) | Preserved (untouched) |
| App Store Metadata | `app.json` (`slug: "neurolab-ai"`, `logo_file: "bundle/logo.png"`, updated description) | Clean (`version` currently `"0.1.8"`) |
| Anna Manifest | `manifest.json` (`schema: 2`, `ui.bundle.format: "static-spa"`, `entry: "index.html"`, `host_capabilities: ["llm.agent.auto"]`) | Validated (`--strict`) |
| External Origins | `manifest.json` (`https://neurolab-backend-uxhv.onrender.com`, `https://tmxlvvypzbrtwvpukvfx.supabase.co`) | Matches bundle JS calls |
| Frontend Secrets Check | `Select-String` across `bundle/index.html`, `bundle/assets/*.js` | Zero private secrets or localhost URLs |
| Embedded Routing | `App.tsx` (`HashRouter` when `MODE === 'anna'`) + `vite.config.ts` (`base: './'`) | Verified in Chromium preview |

---

## 3. Exact Step-by-Step Release & Resubmission Commands (DO NOT RUN WITHOUT APPROVAL)

> **CLI Verified:** `@anna-ai/cli` (`anna-app`) version `0.1.61`.

### Step 1: Commit Backend + Frontend Fixes & Deploy Backend to Render
Render (`render.yaml`) builds `./backend/Dockerfile` from `branch: main` (`repo: https://github.com/vikassaini77/AI-Steam-Lab`).
1. Review `git status` and commit all audited backend, frontend, `app.json`, `CHANGELOG.md`, release docs, and `review-evidence/` artifacts cleanly.
2. Push to `main`:
   ```bash
   git push origin main
   ```
3. Monitor the Render Dashboard (`stemlab-backend` service) until the new Docker deploy becomes `Live` and passes `/ready`.

### Step 2: Verify the Live Deployed Render Backend
Wait for cold-start wake-up (~30–60s on free tier), then verify that NL-001/NL-002/NL-003 fixes are live on `https://neurolab-backend-uxhv.onrender.com`:
```powershell
# 1. Health & readiness
curl.exe -sS -m 60 https://neurolab-backend-uxhv.onrender.com/live
curl.exe -sS -m 30 https://neurolab-backend-uxhv.onrender.com/ready

# 2. NL-001: Zero trials MUST return experimental_value: null (not 0.0)
curl.exe -sS -X POST https://neurolab-backend-uxhv.onrender.com/api/experiments/measure/pendulum `
  -H "Content-Type: application/json" `
  -d '{"parameters":{"length":1.0,"gravity":1.62,"angle_deg":10.0},"observations":[]}'

# 3. NL-002: Free Fall 5m calculation (~1.0096s)
curl.exe -sS -X POST https://neurolab-backend-uxhv.onrender.com/api/experiments/calculate/free_fall `
  -H "Content-Type: application/json" `
  -d '{"parameters":{"height":5.0,"gravity":9.81,"mass":1.0}}'
```
Confirm `experimental_value` is `null` (not `0.0`) before proceeding!

### Step 3: Build & Validate the Anna Frontend UI Bundle
```powershell
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npx --prefix frontend vitest run
npm --prefix frontend run build:anna
npx anna-app validate --strict --manifest manifest.json --bundle ./bundle
```

### Step 4: Authenticate Anna CLI & Inspect App State (Version Check)
```powershell
npx anna-app login --host https://anna.partners
npx anna-app whoami
npx anna-app apps status neurolab-ai
npx anna-app apps versions neurolab-ai
```
Confirm `0.1.9` is **not** already in `versions`.

### Step 5: Preview Locally with Anna Harness (Optional Recommended Check)
```powershell
npx anna-app doctor
npx anna-app dev
```
Verify interactive physics workspace, PDF generation, and AI Tutor KaTeX math inside the local harness iframe.

### Step 6: Push Draft, Sync Store Metadata, Cut `v0.1.9`, and Submit for Review
Run dry-runs first; proceed only after explicit developer sign-off:
```powershell
# 1. Preview manifest + bundle diff without mutating server draft
npx anna-app apps push --dry-run

# 2. Push working draft (uploads manifest.json + ./bundle; use --bump patch if bumping from 0.1.8 -> 0.1.9)
npx anna-app apps push --bump patch

# 3. Preview & sync updated store description from app.json (no duplicate app created; uses .anna/app.json ID 744)
npx anna-app apps sync-meta --dry-run
npx anna-app apps sync-meta

# 4. Preview & cut immutable version 0.1.9
npx anna-app apps cut 0.1.9 --dry-run
npx anna-app apps cut 0.1.9 --changelog "Resolve NL-001 (no fabricated stats without trials), NL-002 (experiment-specific Free Fall controls & equations), NL-003 (honest report provenance/verification scope), and P2 (offline KaTeX math rendering in AI Tutor)."

# 5. Re-submit neurolab-ai for Anna App Store review (DRAFT/REJECTED -> PENDING_REVIEW)
npx anna-app apps submit-review neurolab-ai
```

### Step 7: Share Review Evidence & Monitor Status
- Share [ANNA-REVIEW-RESPONSE.md](./ANNA-REVIEW-RESPONSE.md) alongside `review-evidence/` screenshots (`screenshots/01`–`08`) and inspected sample PDFs (`sample-reports/*.pdf`) in the Anna Developer Console submission notes or review feedback channel.
- Check review state with:
  ```powershell
  npx anna-app apps status neurolab-ai
  ```
