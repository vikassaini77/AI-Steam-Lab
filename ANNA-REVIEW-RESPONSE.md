# Anna App Store Review Response — NeuroLab AI (`App ID: 744`, `neurolab-ai`)

**Reviewed Version:** `0.1.10`  
**Target Resubmission Version:** `0.1.11`  
**Review Evidence Directory:** `review-evidence/`

Thank you to the Anna App Store review team for retesting `v0.1.10` and confirming the Pendulum measurement and manual vs. stopwatch provenance fixes. Both remaining items from the `v0.1.10` review have been resolved and verified against the rebuilt UI bundle in offline mode:

---

## `v0.1.10` -> `v0.1.11` Review Response

### 1. Offline AI Tutor Quiz Mode Returns Multiple-Choice Questions (A–D)
> **Status:** Resolved & Verified (`review-evidence/screenshots/13-ai-tutor-offline-quiz-mcq.png`, `ReviewV019Changes.regression.test.tsx`)

- When both the Anna Host Agent and cloud LLM backend are unavailable and **Quiz** mode is selected (or a learner asks for a quiz/MCQ), `AITutorPanel` now returns topic-matched multiple-choice questions (`OFFLINE_QUIZ_BANK`, including Conservation of Linear Momentum / Collisions `momentum-1` & `momentum-2`, Pendulum, Free Fall, Projectile, Circular, Harmonic, Energy, and Uncertainty) with **A / B / C / D** choices and an explicit **`Offline Quiz Mode`** notice instead of a general formula summary.
- Replying with **A**, **B**, **C**, or **D** grades the choice locally with step-by-step KaTeX derivations.

### 2. Eliminated `Challenges -> Pendulum Period Quest -> Launch Lab` ~15s Delay & Clarified Loading States
> **Status:** Resolved & Verified (`review-evidence/screenshots/12-challenges-launch-lab-instant.png`, `ReviewV019Changes.regression.test.tsx`)

- **Root Cause**: `ExperimentWorkspace` previously initialized `metadata` to `null` and blocked the entire workspace behind `"Loading scientific experiment curriculum..."` until `/api/experiments/metadata/{id}` settled or timed out (~15s in restricted/offline environments).
- **Fix**: Added synchronous default curriculum metadata (`getDefaultExperimentMetadata`) for all 6 experiments, preloaded the workspace chunk on `Dashboard` / `ChallengesPage` mount and button hover, bounded background metadata/baseline/history fetches to `3500 ms`, added an `"Opening Lab..."` spinner state on `Launch Lab`, and added clear non-blocking `"Opening Experiment Workspace..."` / `"Syncing server curriculum..."` indicators. Measured Launch Lab time offline in Chromium: **`410 ms`**.

---

## Prior (`v0.1.9` -> `v0.1.10`) Changes Response
**Previous Reviewed Version:** `0.1.9` -> **`0.1.10`** (`c1fa4dd`)

### 1. Direct-Entry Values Identified as Manual Entries (Not Stopwatch Trials)
> **Status:** Resolved & Verified (`review-evidence/screenshots/09-manual-trials-provenance.png`, `ReviewV019Changes.regression.test.tsx`, `test_nl004_manual_provenance_and_pdf.py`)

- Direct inputs typed through **Add Trial** now record provenance `'user_manual'` (`Manual Entry` on trial chips and `User-Entered Manual Trials` across Graphs & Analysis, History badges, HTML reports, and PDF reports), completely separated from `'user_stopwatch'` (`Stopwatch Trial`).
- Backend `POST /api/experiments/measure/{exp_id}` and `/api/experiments/generate-report` preserve `user_manual` and per-trial `[Manual Entry]` tags cleanly.

### 2. History Displays Experiment-Specific `Mean Period 5.000 s` (Not `Peak Velocity`)
> **Status:** Resolved & Verified (`review-evidence/screenshots/10-history-mean-period.png`, `ReviewV019Changes.regression.test.tsx`)

- Removed the overload where experimental mean period was stored in `metrics.velocity_peak`.
- **History & Records** now displays **`Mean Period`** (`5.000 s`), **`Configured Length`** (`1 m`), **`Recorded Trials`**, **`Theoretical Period`**, and **`User Manual Entry`** badge (`Samples: 2 Trial(s)`). `Peak Velocity` is reserved strictly for records carrying speed values in `m/s`.

### 3. PDF-Labelled Actions Always Deliver Real `.pdf` Binaries (Even Offline)
> **Status:** Resolved & Verified (`review-evidence/sample-reports/04_pendulum_manual_entries_workspace_offline.pdf`, `05_pendulum_manual_entries_history_offline.pdf`)

- **Export Report PDF** and **Download Lab PDF** now use a client-side vector PDF builder (`jsPDF`) whenever the remote backend PDF endpoint is unavailable, guaranteeing genuine `.pdf` (`%PDF-`) downloads containing full provenance (`User-Entered Manual Trials`), trial breakdown (`#1: 4.800 s [Manual Entry], #2: 5.200 s [Manual Entry]`), statistics, and unverified status disclosure.
- Standalone offline HTML remains available via explicit separate **Export HTML** / **HTML** buttons.

### 4. AI Tutor Offline & Host-Runtime Fallback
> **Status:** Hardened & Verified (`review-evidence/screenshots/11-offline-tutor-fallback.png`, `ReviewV019Changes.regression.test.tsx`)

- Hardened `runAnnaTurn` against empty host-agent payloads and added a local physics reference fallback in both Workspace Tab 5 and standalone AI Tutor chat so learners receive KaTeX-rendered formulas and experiment-anchored explanations even in offline/restricted environments.

---

## Prior (`v0.1.8`) Finding-by-Finding History

### 1. NL-001 (P1 Required) — Experimental Results Without Trials
> **Status:** Resolved & Verified (`review-evidence/screenshots/01`–`04`, `review-evidence/sample-reports/01`–`02`)

Experimental statistics now depend strictly on valid recorded measurements, with complete empty-session handling and stale-result invalidation:
- **Zero-Trial Sessions**: Verified on Simple Pendulum with Moon gravity (`1.62 m/s²`, `L = 1.00 m`). When trial count is `0`, Graphs & Analysis displays `Theoretical Period: 4.936s` clearly labeled as a *Theoretical Prediction*, while Experimental Period, Standard Error SE, and Percentage Error all render `N/A` alongside a clear *"No Experimental Measurements Recorded"* banner.
- **Single-Trial Sessions**: Verified with stopwatch trial `0.501 s` (`0.501s` experimental mean, `89.85%` percentage error, Standard Error and Sample SD explicitly `N/A` with `"Requires >= 2 trials"`).
- **Cleared & Recomputed Trials**: Clearing all trials immediately removes previously calculated values (`89.85%`, `0.501s`) and resets experimental metrics to `N/A`. Multi-trial recomputation (`[4.910, 4.960, 4.940]`) yields Mean `4.937s`, Bessel-corrected Sample SD (`n - 1`) `±0.025s`, SE `±0.015s`, and Percentage Error `0.00%`. Configuration changes and experiment switches clear prior measurements/results and cancel stale in-flight requests via `configRevision` / `analysisRevision`.

---

### 2. NL-002 (P1 Required) — Free Fall Displaying Pendulum Setup Controls
> **Status:** Resolved & Verified (`review-evidence/screenshots/05`–`07`, `ExperimentWorkspace.nl002.test.tsx`, `PreReleaseAudit.regression.test.tsx`, `test_nl002_free_fall_integrity.py`)

Free Fall now uses experiment-specific controls, equations, metrics, and validated simulation bindings:
- **Free Fall UI & Equations**: Displays **Drop Height `h` (m)** (`5 m`, `10 m`, `20 m`, `50 m` presets + slider), **Gravitational Acceleration `g` (m/s²)** (`Earth 9.81`, `Moon 1.62`, `Mars 3.72`, `Jupiter 24.79`), and **Object Mass `m` (kg)** (explaining `PE = mgh` / `KE = ½mv²` scaling with zero vacuum fall-time effect). All Pendulum controls (`String Length L`, `Initial Release Angle θ₀`, `Period T₀`, `2π√(L/g)`) are completely absent.
- **Validated Predictions & Live Visualizer**: Evaluated and captured in Chromium at `h = 5.00 m` (`t = 1.010s`, `v = 9.905 m/s`, `PE₀ = 49.05 J`) and `h = 10.00 m` (`t = 1.428s`, `v = 14.007 m/s`, `PE₀ = 98.10 J`), driving a dedicated vertical drop SVG visualizer (`y(t) = h - ½gt²`, `v(t) = gt`).
- **Cross-Experiment Check**: Verified across all 6 catalog modules (`pendulum`, `free_fall`, `projectile_motion`, `circular_motion`, `harmonic_motion`, `collision_momentum`) with zero cross-experiment parameter leakage.

---

### 3. NL-003 (Report Archive, PDF Generation & Verification Provenance)
> **Status:** Resolved & Verified (`review-evidence/sample-reports/*.pdf`, `test_nl003_report_provenance.py`, `ExperimentWorkspace.nl003.test.tsx`)

Report terminology and measurement provenance accurately reflect the implemented verification and storage behavior:
- **Unsupported Claims Removed**: Replaced `"Server Verified"`, `"Gravity Verified"`, `"Confirmed observations"`, and `"Verified (100%)"` across PDF/HTML reports and archive records with explicit origin and provenance labels (`"Server-Generated Report"` / `"Locally Generated Report"`, `"Configured Gravity"`, `"Theoretical Prediction Only"`, `"User-Recorded Stopwatch Trials"`, `"Webcam CV"`, `"Simulated / Demonstration Preset Data"`).
- **Independent PDF Inspection**: Generated PDFs for 0-trial Moon Pendulum, 1-trial (`0.501 s`) Moon Pendulum, and 3-trial `5 m` Free Fall were downloaded via `/api/experiments/reports/{filename}` and parsed with `pypdf`, confirming accurate experiment-specific configuration, raw trial list, non-fabricated statistics, storage/cloud sync disclosure, explicit `Verification Scope` (`is_scientifically_verified: false`, `is_physically_authenticated: false`), and tamper-only SHA-256 Content Integrity Digest.

---

### 4. P2 Recommended — Mathematical Notation Rendering in AI Tutor
> **Status:** Implemented & Verified (`review-evidence/screenshots/08-ai-tutor-latex-rendered.png`, `MathMarkdown.tutor.test.tsx`)

Mathematical notation rendering in AI Tutor has been upgraded:
- **KaTeX Rendering**: Implemented `MathMarkdown` (`react-markdown@10.1.0`, `remark-math@6.0.0`, `remark-gfm@4.0.1`, `rehype-katex@7.0.1`, `katex@0.16.47`) supporting inline (`$...$`, `\(...\)`) and display (`$$...$$`, `\[...\]`) expressions, multi-line `aligned` derivations, and Markdown tables inside AI Tutor chat and Experiment Workspace Tab 5.
- **Streaming, Code & Currency Safety**: Verified against Simple Pendulum (`T = 2π√(L/g)`), Free Fall (`t = √(2h/g)`), Kinetic Energy (`KE = ½mv²`), Sample SD, Standard Error, Percentage Error (including table cells), code blocks, currency values (`$50`, `$10 to $25`), malformed LaTeX fallback, and SSE streaming chunks.
- **Anna Runtime CSP Security**: KaTeX CSS and `.woff2`/`.woff`/`.ttf` font files are bundled offline inside `bundle/assets/` (`0` external CDN links), raw HTML (`rehype-raw`) is disabled, `<script>`/`<iframe>` elements are disallowed, and KaTeX runs with `trust: false`.

---

## Pre-Submission Deployment Requirement Noted
Before final resubmission, the updated backend changes (`backend/app/experiments/*.py`, `backend/app/core_backend/core/report_generator.py`, `backend/app/core_backend/routes/experiments.py`) must be pushed to `main` and deployed to `https://neurolab-backend-uxhv.onrender.com` so the live server enforces NL-001/NL-002/NL-003 identically to our verified local backend tests (`257/257` passing).
