# Changelog

All notable changes to **NeuroLab AI** (`neurolab-ai`, Anna App ID `744`) are documented in this file.

## [0.1.9] - Unreleased (Pending Backend Deploy & Anna Review Submission)

### Fixed
- **NL-001 (Scientific Data Integrity)**:
  - Removed fabricated default experimental statistics (`experimental_value`, `standard_deviation`, `standard_error`, `percentage_error`) when zero measurements exist; empty measurement sessions display `N/A` alongside clearly labeled theoretical predictions.
  - Added single-trial handling so mean and percentage error compute accurately while sample standard deviation (`n - 1`) and standard error (`SD / sqrt(n)`) display `N/A (Requires >= 2 trials)`.
  - Implemented monotonic `configRevision` / `analysisRevision` tracking in `useExperimentSessionStore` so clearing trials, editing trials, changing parameters, switching measurement modes, or switching experiments invalidates prior results and ignores stale in-flight API responses.
  - Enforced strict numeric validation across frontend and backend (`NaN`, `Infinity`, `<= 0` durations rejected with `422 Unprocessable Content`).
- **NL-002 (Experiment-Specific Configuration & Free Fall Bindings)**:
  - Replaced shared Pendulum setup controls across non-pendulum experiments with a typed experiment registry (`frontend/src/lib/experimentDefinitions.ts`) covering all 6 modules (`pendulum`, `free_fall`, `projectile_motion`, `circular_motion`, `harmonic_motion`, `collision_momentum`).
  - Free Fall now displays **Drop Height `h` (m)**, **Gravitational Acceleration `g` (m/s²)** presets, **Object Mass `m` (kg)** (with zero vacuum fall-time effect note), ideal vacuum kinematics (`y(t) = h - ½gt²`, `v(t) = gt`, `t = √(2h/g)`, `v = √(2gh)`, `PE = mgh`, `KE = ½mv²`), and a dedicated vertical drop SVG visualizer.
- **NL-003 (Report Provenance & Honest Verification Terminology)**:
  - Removed unsupported claims (`Server Verified`, `Gravity Verified`, `Confirmed observations`, `Verified (100%)`) from ReportLab PDF reports, offline HTML exports, and `LabHistory` archive records.
  - Added structured `ExperimentReportSnapshot` provenance (`theoretical_prediction`, `user_stopwatch`, `webcam_cv`, `simulated_telemetry`, `preset_demo`), explicit `storage_sync_status`, explicit `verification_status.scope`, and payload tamper-only SHA-256 Content Integrity Digests.
- **AI Tutor Mathematical Rendering & Streaming (P2)**:
  - Upgraded AI Tutor chat bubbles (`AITutorPanel.tsx`) and Experiment Workspace Tab 5 (`ExperimentWorkspace.tsx`) with `MathMarkdown` (`react-markdown`, `remark-math`, `remark-gfm`, `rehype-katex`, locally bundled `katex` CSS and fonts).
  - Normalized `$...$`, `$$...$$`, `\(...\)`, and `\[...\]`, protected inline/fenced code blocks and currency amounts, handled `|` inside GFM table math (`\vert `), stabilized incomplete streaming expressions, and blocked raw HTML / script execution (`rehype-raw` disabled, KaTeX `trust: false`).
  - Fixed `streamingMessageId` reset in `AITutorPanel.tsx`, replaced `any` types in `annaAgentService.ts` (`eslint .` passing with `0` errors), and exact-pinned math dependencies in `frontend/package.json`.

### Verified Baseline History
- **0.1.8**: Reviewed on Anna App Store; identified findings NL-001, NL-002, NL-003, and raw LaTeX rendering recommendation.
- **0.1.7** (`32aa4c1`, `f7effee`): Added click-to-enlarge theater mode, Anna session reuse (`app_session_uuid` attach/refresh), and conversational continuity directives.
- **0.1.6** (`ba162c7`): Optimized Sample Lab bob tracking.
- **0.1.5** (`360924e`): Removed unused buttons and dummy handlers.
- **0.1.4** (`06f96a1`): Removed 2FA blocker for Anna review.
