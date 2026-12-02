# NeuroLab AI — Automated & Live Audit Test Results

**Execution Date:** 2026-12-01  
**Workspace:** `c:\Users\hp\Desktop\NeuroLab-AI-Anna`

---

## 1. Frontend Automated Checks (Post-Final-Edit)

| Check | Command | Outcome | Observed Result |
| --- | --- | --- | --- |
| TypeScript Type Check | `npm --prefix frontend run typecheck` (`tsc --noEmit -p tsconfig.app.json`) | **PASS** (exit `0`) | Zero compiler errors |
| ESLint | `npm --prefix frontend run lint` (`eslint .`) | **PASS** (exit `0`) | Zero errors, zero warnings (after fixing 12 `no-explicit-any` errors in `annaAgentService.ts`) |
| Unit & Integration Suite | `npx --prefix frontend vitest run` | **PASS** (exit `0`) | **8 test files, 47/47 tests passed** (includes `PreReleaseAudit.regression.test.tsx`, `MathMarkdown.tutor.test.tsx`, `ExperimentWorkspace.nl001.test.tsx`, `ExperimentWorkspace.nl002.test.tsx`, `ExperimentWorkspace.nl003.test.tsx`, `nl001ExperimentIntegrity.test.ts`, `usePhysicsStore.test.ts`, `userAndChatStores.test.ts`) |
| Production Build | `npm --prefix frontend run build` | **PASS** (exit `0`) | 3814 modules transformed cleanly into `frontend/dist/` including local `KaTeX_*.woff2`/`.woff`/`.ttf` and `MathMarkdown-*.css` |
| Anna Bundle Build | `npm --prefix frontend run build:anna` | **PASS** (exit `0`) | Built `bundle/` in 24.17s with relative `./assets/` paths and local KaTeX fonts (`0` external CDN links verified via `Select-String`) |
| Anna Manifest Validation | `npx anna-app validate` | **PASS** (exit `0`) | `@anna-ai/app-schema dispatcher_version=0.30.0` validation passed |

---

## 2. Backend Automated Checks

| Check | Command | Outcome | Observed Result |
| --- | --- | --- | --- |
| Consolidated Backend Pytest Suites (21 test files) | `python -m pytest -q backend/tests/test_nl001_*.py ... --import-mode=importlib` | **PASS** (exit `0`) | **257 passed, 46 warnings in 67.90s** covering NL-001, NL-002, NL-003, numerical physics validation, Phase 2 AI tutor contracts/prompts, Phase 4 experiment engine, Phase 5/7 hardening, CORS preflights, API contracts, CI determinism enforcement (`22/22`), auth/JWT/secret management, CV tracker security/physics, and health probes |
| Unfiltered `pytest backend` (default import mode) | `python -m pytest -q backend` | **COLLECTION ERROR** | `test_api_endpoints.py` and `test_physics_engine.py` collide between legacy root copies in `backend/` and `backend/tests/` unless `--import-mode=importlib` or scoped paths are used |
| Backend Lint (`ruff`) | `python -m ruff check backend/app/main.py backend/app/core_backend/core/report_generator.py backend/app/core_backend/routes/experiments.py backend/app/core_backend/routes/tutor.py backend/app/experiments/` | **FAIL (Style)** | Exit `1` — **93 pre-existing style/lint issues** (`I001` unsorted imports, `F401` unused imports, `E402` imports below `load_dotenv()`, `W293` trailing whitespace) |

---

## 3. Dependency Vulnerability Scan (`npm audit`)

- `npm --prefix frontend audit --audit-level=moderate`: **39 vulnerabilities** (5 low, 22 moderate, 11 high, 1 critical).
- `npm --prefix frontend audit --omit=dev --audit-level=moderate` (production runtime tree): **18 vulnerabilities** (4 low, 8 moderate, 5 high, 1 critical):
  - **Critical**: `cross-spawn` `7.0.0 - 7.0.6` (command injection on Windows when spawning batch files).
  - **High**: `lodash.pick` (prototype pollution via `@react-three/drei`), `nanoid <=3.3.17`, `postcss <=8.5.22`, `source-map-js 1.0.0 - 1.2.1`.
  - **Moderate / KaTeX**: `dompurify <=3.4.16` (pulled via `html2pdf.js`), `i18next <26.3.4`, `react-router / react-router-dom 6.x`, `fflate`, `uuid <11.1.1`, `postcss-selector-parser`, and `katex 0.11.0 - 0.18.1` (`GHSA-238p-pmpm-9mq7` — prototype pollution bypassing `trust`, mitigated at render layer via `trust: false` and no `rehype-raw`).
- Python `pip-audit`: **NOT TESTED** (tool not installed in environment).

---

## 4. Live End-to-End Verification (Uvicorn + Anna Preview Bundle + Headless Chromium + `pypdf`)

### Browser & UI Observations (`127.0.0.1:5173` -> `127.0.0.1:8000`)
- `pendulum_zero_trials_has_4_936`: `true` (`01-pendulum-moon-zero-trials.png`)
- `pendulum_zero_trials_has_na`: `true`
- `pendulum_one_trial_0_501`: `true` (`02-pendulum-moon-single-trial.png`)
- `pendulum_one_trial_89_85`: `true`
- `pendulum_cleared_removes_89_85`: `true` (`03-pendulum-moon-cleared-trials.png`)
- Recomputed 3-trial Moon Pendulum `[4.910, 4.960, 4.940]` -> Mean `4.937s`, SE `±0.015s`, SD `±0.025s`, Error `0.00%` (`04-pendulum-recomputed-multitrial.png`)
- `ff_5m_has_1_010`: `true`, `ff_5m_no_string_length`: `true` (`05-free-fall-5m.png`)
- `ff_10m_has_1_428`: `true` (`06-free-fall-10m.png`)
- `mobile_390px_horizontal_overflow`: `false` (`07-free-fall-mobile-responsive.png`)
- `ai_tutor_katex_count`: `5`, `ai_tutor_table_katex_count`: `1` (mocked SSE stream via Playwright route intercept; `08-ai-tutor-latex-rendered.png`)
- `offline_free_fall_5m_fallback_works`: `true` (`route.abort()` blocking `/api/experiments/**` falls back cleanly to local calculation `1.010s`)

### CORS & HTTP Error Contract Verification (Live Uvicorn)
- `OPTIONS /api/experiments/calculate/pendulum` (`Origin: https://anna.partners`) -> **`200 OK`**, `Access-Control-Allow-Origin: https://anna.partners`
- `OPTIONS /api/experiments/calculate/pendulum` (`Origin: http://127.0.0.1:5173`) -> **`200 OK`**, `Access-Control-Allow-Origin: http://127.0.0.1:5173`
- `OPTIONS /api/experiments/calculate/pendulum` (`Origin: https://evil.example`) -> **`400 Bad Request`**, `Access-Control-Allow-Origin: null` (rejected)
- `GET /api/experiments/history` (unauthenticated) -> **`401 Unauthorized`**
- `GET /api/experiments/metadata/nonexistent_exp` -> **`404 Not Found`**
- `POST /api/experiments/measure/pendulum` (`observations: [{period_s: -1.5}]`) -> **`422 Unprocessable Content`** (`Observation #1 (period_s) must be strictly positive (> 0), got -1.5.`)
- `POST /api/tutor/chat/stream` (live unmocked Gemini stream) -> **HTTP 200 header opened, stream failed with server-side `TypeError: StreamReader.readline() got an unexpected keyword argument 'max_line_length'`** (`google-genai==2.7.0` + `aiohttp==3.13.2`).

### Independent PDF Opening & Content Verification (`pypdf.PdfReader`)
| Saved PDF File | Generate / Download | Pages / Bytes | Expected Strings | Forbidden Claims Found |
| --- | --- | --- | --- | --- |
| `sample-reports/01_pendulum_moon_zero_trials.pdf` | `200` / `200` (`application/pdf`) | 2 pages / 4,823 B | All matched (`4.9363 s`, `None recorded (0 trials)`, `N/A`, `Theoretical Prediction Only`) | **0** (`Server Verified`, `Gravity Verified`, `Confirmed observations`, `0.015 s` absent) |
| `sample-reports/02_pendulum_moon_single_trial_0.501s.pdf` | `200` / `200` (`application/pdf`) | 2 pages / 4,624 B | All matched (`0.501 s`, `89.85%`, `Requires >= 2 trials`, `User-Recorded Stopwatch Trials`) | **0** |
| `sample-reports/03_free_fall_5m_earth_multitrial.pdf` | `200` / `200` (`application/pdf`) | 2 pages / 4,838 B | All matched (`5.00 m`, `9.81`, `1.0097 s`, `9.905 m/s`, `0.0100 s`) | **0** (`Pendulum Length`, `Server Verified`, `Gravity Verified` absent) |
