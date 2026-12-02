# NeuroLab AI — Acceptance Test Matrix & Verdict

**Audit Date:** 2026-12-01  
**Target Version:** v0.1.8+ (Pre-Release Audit)

| ID | Acceptance Criterion | Method(s) Used | Evidence | Verdict |
| --- | --- | --- | --- | --- |
| **SC-01** | NL-001 Scenario A: Moon Pendulum (`L=1.00 m`, `g=1.62 m/s²`), `0` trials shows `~4.936s` theory and `N/A` for experimental mean, SE, % error | Vitest (`ExperimentWorkspace.nl001.test.tsx`), Pytest (`test_nl001_scientific_integrity.py`), Live Chromium + FastAPI, PDF inspection | `screenshots/01-pendulum-moon-zero-trials.png`, `sample-reports/01_pendulum_moon_zero_trials.pdf` | **PASS** |
| **SC-02** | NL-001 Scenario B part 1: Single stopwatch trial `0.501 s` shows `0.501s` mean, `~89.85%` error, SD/SE `N/A` | Vitest, Pytest, Live Chromium + FastAPI, PDF inspection | `screenshots/02-pendulum-moon-single-trial.png`, `sample-reports/02_pendulum_moon_single_trial_0.501s.pdf` | **PASS** |
| **SC-03** | NL-001 Scenario B part 2: Clearing all trials removes stale `0.501s` / `89.85%` results immediately | Vitest, Pytest, Live Chromium + FastAPI | `screenshots/03-pendulum-moon-cleared-trials.png` | **PASS** |
| **SC-04** | Multi-trial sample SD (`n-1`), SE (`SD/√n`), percentage error, and recomputation on added trials | Vitest (`nl001ExperimentIntegrity.test.ts`, `PreReleaseAudit.regression.test.tsx`), Pytest, Live Chromium (`[4.910, 4.960, 4.940]` -> `4.937s ±0.015s`, `SD ±0.025s`, `0.00%`) | `screenshots/04-pendulum-recomputed-multitrial.png` | **PASS** |
| **SC-05** | Config changes & experiment switching invalidate old trials/results; invalid measurements rejected | Vitest (`PreReleaseAudit.regression.test.tsx`), Pytest (`test_nl001_scientific_integrity.py`), Live API `POST /measure/pendulum` with `-1.5s` -> `422` | `TEST-RESULTS.md` | **PASS** |
| **EX-01** | NL-002 Free Fall displays Drop Height `h (m)`, Gravity `g (m/s²)` presets, Mass `m (kg)` (zero effect note), ideal equations & SI units; zero Pendulum leakage | Vitest (`ExperimentWorkspace.nl002.test.tsx`), Pytest (`test_nl002_free_fall_integrity.py`), Live Chromium | `screenshots/05-free-fall-5m.png` | **PASS** |
| **EX-02** | Free Fall predictions & visualizer update accurately for `h=5 m` (`t=1.010s`, `v=9.905 m/s`) and `h=10 m` (`t=1.428s`, `v=14.007 m/s`) | Vitest, Pytest, Live Chromium + FastAPI | `screenshots/05-free-fall-5m.png`, `screenshots/06-free-fall-10m.png` | **PASS** |
| **EX-03** | Cross-experiment smoke check across all 6 experiments (`pendulum`, `free_fall`, `projectile_motion`, `circular_motion`, `harmonic_motion`, `collision_momentum`) | Vitest (`PreReleaseAudit.regression.test.tsx`), Pytest (`test_nl002_free_fall_integrity.py`) | `TEST-RESULTS.md` | **PASS** |
| **RP-01** | Report generation (`POST /api/experiments/generate-report`), independent PDF download & `pypdf` inspection (0-trial, 1-trial, Free Fall 5m multi-trial) | Live FastAPI + `pypdf`, Pytest (`test_nl003_report_provenance.py`), Vitest (`ExperimentWorkspace.nl003.test.tsx`) | `sample-reports/*.pdf` | **PASS** |
| **RP-02** | Provenance accuracy & removal of fake verification claims (`Server Verified`, `Gravity Verified`, `Confirmed observations`) | Code inspection, `pypdf` automated negative assertions across generated PDFs | `sample-reports/*.pdf` | **PASS** |
| **AI-01** | AI Tutor KaTeX math rendering (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`), physics equations, tables, code/currency preservation, streaming safety & XSS blocking | Vitest (`MathMarkdown.tutor.test.tsx`), Live Chromium SSE route test | `screenshots/08-ai-tutor-latex-rendered.png` | **PASS** |
| **AI-02** | Live FastAPI backend Gemini SSE streaming (`/api/tutor/chat/stream`) with real `GEMINI_API_KEY` | Live Uvicorn backend invocation (`POST /api/tutor/chat/stream`) | `google-genai==2.7.0` + `aiohttp==3.13.2` throws `TypeError: StreamReader.readline() got an unexpected keyword argument 'max_line_length'` | **FAIL (P1 Backend Defect)** |
| **RN-01** | Anna UI Runtime compliance: offline KaTeX CSS/fonts (`0` external CDN links), `manifest.json` origin check, `build:anna`, `npx anna-app validate` | Vite production + Anna builds, `anna-app validate`, bundle asset CSS grep | `TEST-RESULTS.md` | **PASS** |
| **PR-01** | Frontend static quality (`tsc --noEmit`, `eslint .`), responsive mobile layout (`390x844`), CORS allowlist (`anna.partners` allowed, `evil.example` rejected), offline calculation fallback | CLI checks + Live Chromium (`390x844` scrollWidth check, `OPTIONS` preflights, `route.abort()` fallback) | `screenshots/07-free-fall-mobile-responsive.png` | **PASS** |
| **PR-02** | Hardware Webcam capture & Microphone permissions | Static inspection only (no physical camera/microphone device in headless Chromium) | `WebcamSection.tsx`, `WebcamPanel.tsx` | **NOT TESTED** |
| **PR-03** | Live authenticated Supabase cloud sync & remote Render backend integration | Unauthenticated `401` and local fallback tested locally; no live Supabase user credentials / remote Render write executed | `KNOWN-LIMITATIONS.md` | **NOT TESTED** |
| **PR-04** | Python dependency CVE audit (`pip-audit`) & full Docker/PostgreSQL/Redis compose tests | `pip-audit` not installed in environment; Docker/Redis stack not launched | `KNOWN-LIMITATIONS.md` | **NOT TESTED** |

---

## Final Release Verdict

**CONDITIONALLY BLOCKED / NOT RELEASE-READY AS A STANDALONE WEB RELEASE WITHOUT FIXING `AI-02` (AND CHECKING `npm audit` / LINT NOTES):**

- **Anna Embedded UI Runtime (`bundle/` + `anna.agent`)**: Findings **NL-001**, **NL-002**, **NL-003**, and **AI Tutor LaTeX rendering** all **PASS** their acceptance criteria, including local KaTeX font bundling (`0` external CDN dependencies), `npx anna-app validate`, `tsc --noEmit`, `eslint .`, all 47 Vitest tests, live browser verification across desktop (`1440x900`) & mobile (`390x844`), and independent `pypdf` inspection of 3 generated PDF reports. Note that live Anna host runtime (`window.anna.agent`) itself was **NOT TESTED** outside unit/structural checks.
- **Standalone FastAPI Backend / Fallback AI Tutor Path**: **FAIL (P1 Blocker — `AUDIT-001`)**. Live invocation of `POST /api/tutor/chat/stream` against the configured backend environment failed inside `google-genai==2.7.0` with `TypeError: StreamReader.readline() got an unexpected keyword argument 'max_line_length'` when paired with `aiohttp==3.13.2`. Until `aiohttp` / `google-genai` compatibility is pinned/fixed in `backend/requirements.txt` and verified against the live backend stream, non-Anna or fallback `/api/tutor/chat/stream` streaming is broken at runtime.
