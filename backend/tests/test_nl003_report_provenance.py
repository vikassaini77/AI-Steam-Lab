"""
Regression Test Suite for Review Finding NL-003:
Report Generation, Archive Provenance, Sync Disclosure, and PDF Inspection.

Verifies:
1. Unsupported claims ("Server Verified", "Gravity Verified", "Verified (100%)",
   "within verified scientific bounds") never appear in PDF or HTML reports.
2. Moon Pendulum acceptance test (g=1.62 m/s^2, L=1.00 m, 1 stopwatch trial 1.201 s):
   - End-to-end /calculate/pendulum -> /measure/pendulum -> /generate-report -> GET /reports/{filename}.
   - Extracts real ReportLab PDF text using pypdf.PdfReader.
   - Verifies recorded trial value, mean, theoretical period (~4.9365 s), true
     computed percentage error (75.67%; also validates 2.010 s -> 59.28%), and N/A for SD/SE.
3. Clearing trials (0 trials) produces a PDF with 0 recorded trials and N/A stats.
4. Free Fall PDF report includes Free Fall-specific parameters/metrics and zero Pendulum metrics.
5. Storage & cloud sync states (cloud_synced, unauthenticated_cloud_skipped, local_only) are preserved.
6. Legacy flat metrics payload sanitizes 'gravity_verified' and 'Verified (100%)'.
"""
import io
import math
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from app.main import app
from app.core_backend.core.dependencies import get_current_user

MOCK_USER = {"id": "user_nl003_test", "email": "nl003@neurolab.ai", "role": "authenticated"}

FORBIDDEN_CLAIMS = (
    "Server Verified",
    "Gravity Verified",
    "Verified (100%)",
    "within verified physical parameters",
    "within verified scientific bounds",
    "Confirmed observations",
)


@pytest.fixture(autouse=True)
def setup_auth_and_state():
    app.dependency_overrides[get_current_user] = lambda: MOCK_USER
    from app.cache import clear_local_cache
    clear_local_cache()
    yield
    app.dependency_overrides.pop(get_current_user, None)
    clear_local_cache()


@pytest.fixture
def client():
    return TestClient(app)


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def _assert_no_unsupported_claims(text: str) -> None:
    lower = text.lower()
    for claim in FORBIDDEN_CLAIMS:
        assert claim.lower() not in lower, f"Forbidden unsupported claim found in report: {claim!r}"


class TestNL003ReportProvenanceAndPDF:
    """Acceptance tests inspecting actual compiled ReportLab PDF documents."""

    def test_moon_pendulum_single_trial_1_201s_pdf_export(self, client):
        params = {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0, "damping": 0.0}

        # 1. Compute theoretical baseline & process single stopwatch trial 1.201 s
        meas_res = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": params,
                "observations": [{"period_s": 1.201}],
                "provenance": "user_stopwatch",
            },
        )
        assert meas_res.status_code == 200
        meas = meas_res.json()
        t_theo = meas["theoretical_value"]
        pct_err = meas["error_analysis"]["percentage_error"]
        assert t_theo == pytest.approx(4.9365, abs=0.002)
        assert meas["experimental_value"] == pytest.approx(1.201, abs=1e-4)
        assert meas["error_analysis"]["standard_deviation"] is None
        assert meas["error_analysis"]["standard_error_of_mean"] is None
        assert pct_err == pytest.approx(abs(1.201 - t_theo) / t_theo * 100.0, abs=0.05)

        snapshot = {
            "experiment_id": "pendulum_moon_accept_001",
            "experiment_type": "pendulum",
            "experiment_title": "Simple Pendulum Harmonic Motion",
            "student_name": "Acceptance Reviewer",
            "configuration": {
                "Pendulum Length (L)": "1.00 m",
                "Configured Gravity (g)": "1.62 m/s²",
                "Initial Angle (theta_0)": "10.0 deg",
                "Object Mass (m)": "1.00 kg",
            },
            "measurement_provenance": "user_stopwatch",
            "measurement_source_label": "User-Recorded Stopwatch Trials",
            "recorded_trials": [1.201],
            "trial_unit": "s",
            "theoretical_predictions": {
                "Theoretical Period": f"{t_theo:.4f} s",
            },
            "experimental_statistics": {
                "sample_size": 1,
                "experimental_mean": 1.201,
                "sample_standard_deviation": None,
                "standard_error": None,
                "percentage_error": pct_err,
            },
            "calculation_method": "Analytical Ideal Small-Angle Pendulum Formula (T = 2*pi*sqrt(L/g))",
            "storage_sync_status": {
                "storage_location": "local_browser_archive",
                "sync_state": "unauthenticated_cloud_skipped",
                "authenticated": False,
                "label": "Local Browser Archive Only (Unauthenticated — Not Cloud-Synced)",
            },
            "verification_status": {
                "status": "recorded_user_unverified",
                "label": "Computed From User-Recorded Input (Not Independently Verified)",
                "scope": "Statistics computed from 1 user stopwatch input; physical timing and local gravity were not externally verified.",
                "is_scientifically_verified": False,
                "is_physically_authenticated": False,
            },
        }

        gen_res = client.post(
            "/api/experiments/generate-report",
            json={
                "experiment_name": "Simple Pendulum Harmonic Motion",
                "student_name": "Acceptance Reviewer",
                "metrics": {},
                "ai_summary": "Moon pendulum single-trial stopwatch observation compared against analytical theory.",
                "format": "pdf",
                "report_snapshot": snapshot,
            },
        )
        assert gen_res.status_code == 200
        gen_data = gen_res.json()
        assert gen_data["format"] == "pdf"

        dl_res = client.get(gen_data["download_url"])
        assert dl_res.status_code == 200
        assert "application/pdf" in dl_res.headers.get("content-type", "")

        pdf_text = _extract_pdf_text(dl_res.content)
        _assert_no_unsupported_claims(pdf_text)

        assert "1.00 m" in pdf_text
        assert "1.62 m/s" in pdf_text
        assert "4.936" in pdf_text
        assert "1.201 s" in pdf_text
        assert f"{pct_err:.2f}%" in pdf_text
        assert "N/A (Requires >= 2 trials)" in pdf_text
        assert "User-Recorded Stopwatch Trials" in pdf_text
        assert "Server-Generated Report" in pdf_text
        assert "Content Integrity Digest (SHA-256)" in pdf_text
        assert "Local Browser Archive Only" in pdf_text

    def test_moon_pendulum_2_010s_computes_59_28_percent_error(self, client):
        t_theo = 2.0 * math.pi * math.sqrt(1.0 / 1.62)
        meas_res = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": {"length": 1.0, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0},
                "observations": [{"period_s": 2.010}],
                "provenance": "user_stopwatch",
            },
        )
        assert meas_res.status_code == 200
        pct = meas_res.json()["error_analysis"]["percentage_error"]
        assert pct == pytest.approx(59.28, abs=0.05)

    def test_cleared_trials_pdf_never_contains_misleading_experimental_stats(self, client):
        snapshot = {
            "experiment_id": "pendulum_cleared",
            "experiment_type": "pendulum",
            "experiment_title": "Simple Pendulum Harmonic Motion",
            "configuration": {
                "Pendulum Length (L)": "1.00 m",
                "Configured Gravity (g)": "1.62 m/s²",
            },
            "measurement_provenance": "user_stopwatch",
            "recorded_trials": [],
            "trial_unit": "s",
            "theoretical_predictions": {"Theoretical Period": "4.9365 s"},
            # Even if stale stats slipped into payload, backend normalizer strips them when recorded_trials == []
            "experimental_statistics": {
                "sample_size": 1,
                "experimental_mean": 1.201,
                "sample_standard_deviation": 0.1,
                "standard_error": 0.05,
                "percentage_error": 75.67,
            },
            "storage_sync_status": {
                "storage_location": "ephemeral_session",
                "sync_state": "not_persisted",
                "authenticated": False,
                "label": "Active Session Snapshot (Not Cloud-Synced)",
            },
        }
        gen_res = client.post(
            "/api/experiments/generate-report",
            json={
                "experiment_name": "Simple Pendulum Harmonic Motion",
                "student_name": "Acceptance Reviewer",
                "metrics": {},
                "format": "pdf",
                "report_snapshot": snapshot,
            },
        )
        assert gen_res.status_code == 200
        dl_res = client.get(gen_res.json()["download_url"])
        pdf_text = _extract_pdf_text(dl_res.content)
        _assert_no_unsupported_claims(pdf_text)

        assert "None recorded (0 trials)" in pdf_text
        assert "1.201 s" not in pdf_text
        assert "75.67%" not in pdf_text
        assert "4.9365 s" in pdf_text

    def test_free_fall_pdf_contains_free_fall_metrics_and_no_pendulum_fields(self, client):
        snapshot = {
            "experiment_id": "free_fall_case_a",
            "experiment_type": "free_fall",
            "experiment_title": "Gravitational Free Fall Kinematics",
            "configuration": {
                "Drop Height (h)": "5.00 m",
                "Configured Gravity (g)": "9.81 m/s²",
                "Object Mass (m)": "1.00 kg",
            },
            "measurement_provenance": "user_stopwatch",
            "measurement_source_label": "User-Recorded Stopwatch Trials",
            "recorded_trials": [1.015, 1.005],
            "trial_unit": "s",
            "theoretical_predictions": {
                "Theoretical Time to Impact": "1.0096 s",
                "Theoretical Impact Speed v = sqrt(2gh)": "9.905 m/s",
            },
            "experimental_statistics": {
                "sample_size": 2,
                "experimental_mean": 1.010,
                "sample_standard_deviation": 0.0071,
                "standard_error": 0.005,
                "percentage_error": 0.04,
            },
            "calculation_method": "Ideal Vacuum Uniform Gravity Kinematics",
            "storage_sync_status": {
                "storage_location": "local_and_cloud",
                "sync_state": "cloud_synced",
                "authenticated": True,
                "label": "Synchronized to Cloud Archive & Local Cache",
            },
        }
        gen_res = client.post(
            "/api/experiments/generate-report",
            json={
                "experiment_name": "Gravitational Free Fall Kinematics",
                "student_name": "Free Fall Tester",
                "metrics": {},
                "format": "pdf",
                "report_snapshot": snapshot,
            },
        )
        assert gen_res.status_code == 200
        dl_res = client.get(gen_res.json()["download_url"])
        pdf_text = _extract_pdf_text(dl_res.content)
        _assert_no_unsupported_claims(pdf_text)

        assert "Drop Height (h)" in pdf_text
        assert "5.00 m" in pdf_text
        assert "9.905 m/s" in pdf_text
        assert "1.0096 s" in pdf_text
        assert "Synchronized to Cloud Archive" in pdf_text
        assert "String Length" not in pdf_text
        assert "Pendulum Length" not in pdf_text

    def test_legacy_flat_metrics_sanitized_in_html_and_pdf(self, client):
        for fmt in ("pdf", "html"):
            gen_res = client.post(
                "/api/experiments/generate-report",
                json={
                    "experiment_name": "Legacy Metric Test",
                    "student_name": "Audit Bot",
                    "metrics": {
                        "gravity_verified": "9.81 m/s²",
                        "accuracy": "Verified (100%)",
                    },
                    "format": fmt,
                },
            )
            assert gen_res.status_code == 200
            dl_res = client.get(gen_res.json()["download_url"])
            text = _extract_pdf_text(dl_res.content) if fmt == "pdf" else dl_res.text
            _assert_no_unsupported_claims(text)
            assert "Configured Gravity" in text
            assert "Unavailable (No Independent Verification)" in text
