# NeuroLab AI — Known Limitations & Pre-Release Audit Findings

## 1. Remaining Blockers / Defects Discovered

### `[P1 - Backend AI Streaming Defect]` `google-genai==2.7.0` + `aiohttp==3.13.2` Async Stream Crash (`AUDIT-001`)
- **Observed Error**: During live FastAPI execution of `POST /api/tutor/chat/stream` (when `GEMINI_API_KEY` is configured), `backend/app/ai_agent/ai_client.py` (`self._genai_client.aio.models.generate_content_stream(...)`) raised:
  ```
  TypeError: StreamReader.readline() got an unexpected keyword argument 'max_line_length'
  ```
  at `google/genai/_api_client.py:450` inside `aiohttp==3.13.2`.
- **Impact**:
  - Does **not** break Anna Host Runtime chat when `window.anna.agent` is provided (`AITutorPanel` routes through `runAnnaTurn()`).
  - **Breaks** live Gemini streaming on the standalone FastAPI `/api/tutor/chat/stream` endpoint unless `aiohttp` / `google-genai` versions are aligned (or `google-genai` switches transport / upgrades) in `backend/requirements.txt`.

### `[P2 / Tooling]` Frontend Runtime Dependency Vulnerabilities (`npm audit --omit=dev`)
- 18 vulnerabilities remain in production dependencies (including `cross-spawn` critical, `lodash.pick` via `@react-three/drei`, `postcss`, `dompurify <=3.4.16` via `html2pdf.js`, and `katex 0.16.47` advisory `GHSA-238p-pmpm-9mq7` — note KaTeX prototype-pollution bypass for `trust` is mitigated in `MathMarkdown.tsx` by keeping `trust: false`, blocking `<script>`/`<iframe>`/`<object>`/`<embed>`/`<style>`, and disabling `rehype-raw`).

### `[P3 / Tech Debt]` Backend Style Lint, Legacy Files & Deprecations
- `ruff check` reports 93 pre-existing formatting/import warnings across core backend files (`I001`, `F401`, `E402`, `W293`).
- Duplicate test filenames (`backend/test_api_endpoints.py` & `backend/test_physics_engine.py` at root vs `backend/tests/`) cause default `pytest backend` collection conflicts unless `--import-mode=importlib` or scoped paths are used.
- `backend/app/core_backend/report_generator.py` (3-line stub) and `backend/reports/report_*.pdf` are unused legacy artifacts left in the repo (nothing imports them).
- `google.generativeai` emits a `FutureWarning` on import; `HTTP_422_UNPROCESSABLE_ENTITY` / `HTTP_413_REQUEST_ENTITY_TOO_LARGE` emit Starlette deprecation warnings.

---

## 2. Scientific Model Boundaries

- **Ideal Vacuum Kinematics**: Free Fall (`y = h - ½gt²`, `t = √(2h/g)`, `v = √(2gh)`) and Projectile Motion assume negligible air drag. Experimental stopwatch/webcam measurements showing real-world drag will legitimately produce non-zero percentage error relative to the vacuum baseline.
- **Simple Pendulum Approximation**: Uses small-angle `T₀ = 2π√(L/g)` for `θ₀ ≤ 15°` and finite-amplitude Borda series correction (`1 + θ²/16 + 11θ⁴/3072`) for `θ₀ > 15°` without numerically solving elliptic integrals for extreme angles.
- **No Physical Verification of Reality**: All verification badges and report metadata reflect arithmetic calculations and SHA-256 payload integrity digests (`is_scientifically_verified: false`, `is_physically_authenticated: false`); client timing hardware and local gravitational field are not independently certified.

---

## 3. Features Marked `NOT TESTED` in This Audit

1. **Physical Webcam Video Capture & Hardware Microphone Voice Input**: Headless Chromium lacks physical camera/microphone hardware streams; `WebcamSection` / `WebcamPanel` permission-denied paths and backend CV endpoints were verified via unit tests and code inspection only.
2. **Live Authenticated Cloud Synchronization & Remote Hosts**: Tests ran against a local `127.0.0.1:8000` FastAPI instance without `frontend/.env` or authenticated Supabase credentials against `https://tmxlvvypzbrtwvpukvfx.supabase.co` or `https://neurolab-backend-uxhv.onrender.com`. Unauthenticated `401` handling and `local_only` / `unauthenticated_cloud_skipped` archival states were verified.
3. **Live Anna Host Container (`window.anna.agent`)**: Verified via TypeScript interfaces, `anna-app validate`, and Anna-mode bundle checks; actual Anna desktop/partner iframe runtime was not launched in this standalone audit.
4. **Python CVE Vulnerability Scan (`pip-audit`) & Docker Compose Full Stack Tests**: `pip-audit` is not installed in the Python environment, and full Docker/Postgres/Redis services were not spun up.
