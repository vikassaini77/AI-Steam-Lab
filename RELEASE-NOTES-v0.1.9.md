# NeuroLab AI — Release Notes (Target Version v0.1.9)

**Application:** NeuroLab AI (`neurolab-ai`, App ID `744`)  
**Previous Reviewed Version:** `0.1.8`  
**Target Next Version:** `0.1.9` *(confirm version availability via `anna-app apps versions neurolab-ai` before cutting)*

---

## What's New & Fixed in v0.1.9

### 1. Scientific Data Integrity (Resolves NL-001)
- **Zero-Trial Honesty**: Opening any experiment without recorded trials (including Moon Pendulum `L = 1.00 m`, `g = 1.62 m/s²`, `T_theo = 4.936s`) displays `N/A` for Experimental Period, Standard Deviation, Standard Error, and Percentage Error.
- **Accurate Single & Multi-Trial Statistics**: Single-trial sessions compute experimental mean and percentage error while showing `N/A (Requires >= 2 trials)` for Bessel-corrected SD (`n - 1`) and SE (`SD / sqrt(n)`). Multi-trial sessions compute sample SD, SE, 95% CI, and percentage error cleanly.
- **Immediate Stale-State Invalidation**: Clearing trials, editing parameters, or switching experiments immediately clears prior calculated results and discards stale in-flight network responses.

### 2. Dedicated Free Fall & Cross-Experiment Controls (Resolves NL-002)
- **Experiment-Specific Parameters**: Free Fall displays Drop Height `h` (`5 m`, `10 m`, `20 m`, `50 m` presets + slider), Gravitational Acceleration `g` (Earth, Moon, Mars, Jupiter), and Object Mass `m` — with zero Pendulum parameters or equations.
- **Validated Equations & Visualizer**: Implements ideal vacuum kinematics `y(t) = h - ½gt²`, `v(t) = gt`, `t = √(2h/g)`, `v = √(2gh)`, `PE = mgh`, and `KE = ½mv²` (`t = 1.010s`, `v = 9.905 m/s` at `5 m`; `t = 1.428s`, `v = 14.007 m/s` at `10 m`), bound live to the vertical drop SVG simulation.

### 3. Honest Lab Report Provenance & Verification Scope (Resolves NL-003)
- **No Unsupported Claims**: Removed `Server Verified`, `Gravity Verified`, and `Confirmed observations` badges from PDFs, offline HTML exports, and `LabHistory`.
- **Transparent Metadata**: Every exported PDF and archive snapshot explicitly reports input configuration, raw recorded trial values, measurement source (`user_stopwatch`, `webcam_cv`, `preset_demo`, `simulated_telemetry`, or `theoretical_prediction`), calculation method, local vs. cloud sync state, and an explicitly scoped SHA-256 tamper-detection digest (`is_scientifically_verified: false`, `is_physically_authenticated: false`).

### 4. AI Tutor Mathematical Notation Rendering (Addresses P2 Recommendation)
- **Rendered LaTeX Math**: Professor Nova responses in the AI Tutor and Experiment Workspace Tab 5 now render inline (`$...$`, `\(...\)`) and display (`$$...$$`, `\[...\]`) KaTeX typography for fractions, roots, exponents, Greek symbols, multi-line derivations, and Markdown tables.
- **Offline Anna Runtime & Streaming Safety**: KaTeX CSS and font files (`.woff2`/`.woff`/`.ttf`) are bundled locally in `bundle/assets/` with zero external CDN dependencies, safe handling for incomplete streamed tokens, and XSS protection (`rehype-raw` disabled, KaTeX `trust: false`).

---

## Verified Local Check Summary
- **Frontend**: `npm --prefix frontend run typecheck` (`0` errors), `npm --prefix frontend run lint` (`0` errors), `npx --prefix frontend vitest run` (**8 files, 47/47 tests passed**), `npm --prefix frontend run build`, `npm --prefix frontend run build:anna`, `npx anna-app validate --strict` (`passed`).
- **Backend (Local Suite)**: `pytest` across 21 targeted backend suites (**257/257 passed**).
- **Live Render Backend Blocker Identified**: Local NL-001/NL-002/NL-003 backend changes are currently uncommitted/unpushed, so the deployed Render service (`https://neurolab-backend-uxhv.onrender.com`) must be updated and verified before Anna resubmission.
