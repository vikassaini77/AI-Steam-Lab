from fastapi.testclient import TestClient
from pypdf import PdfReader
import io

from app.main import app


client = TestClient(app)


def test_pendulum_preserves_user_manual_provenance_for_4800_and_5200():
    resp = client.post(
        "/api/experiments/measure/pendulum",
        json={
            "parameters": {"length": 1.0, "gravity": 1.62, "mass": 1.0, "angle_deg": 15.0},
            "observations": [{"period_s": 4.8}, {"period_s": 5.2}],
            "measurement_mode": "manual",
            "provenance": "user_manual",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["provenance"] == "user_manual"
    assert abs(data["experimental_value"] - 5.0) < 1e-4
    assert data["error_analysis"]["sample_size"] == 2
    assert data["error_analysis"]["standard_deviation"] is not None
    assert data["error_analysis"]["standard_error_of_mean"] is not None


def test_report_generator_preserves_manual_entry_trial_sources():
    snapshot = {
        "experiment_id": "pend_manual_1",
        "experiment_type": "pendulum",
        "experiment_title": "Simple Pendulum Harmonic Motion",
        "student_name": "Review Tester",
        "configuration": {"Pendulum Length (L)": "1.00 m", "Configured Gravity (g)": "1.62 m/s²"},
        "measurement_provenance": "user_manual",
        "measurement_source_label": "User-Entered Manual Trials",
        "recorded_trials": [4.8, 5.2],
        "recorded_trial_sources": ["user_manual", "user_manual"],
        "trial_unit": "s",
        "theoretical_predictions": {"Theoretical Period": "4.9365 s"},
        "experimental_statistics": {
            "sample_size": 2,
            "experimental_mean": 5.0,
            "sample_standard_deviation": 0.2828,
            "standard_error": 0.2,
            "percentage_error": 1.29,
        },
        "summary": "Manual entry verification test.",
    }
    gen = client.post(
        "/api/experiments/generate-report",
        json={
            "experiment_name": "Simple Pendulum Harmonic Motion",
            "student_name": "Review Tester",
            "metrics": {},
            "format": "pdf",
            "report_snapshot": snapshot,
        },
    )
    assert gen.status_code == 200
    meta = gen.json()
    assert meta["format"] == "pdf"
    assert meta["filename"].endswith(".pdf")

    pdf_resp = client.get(meta["download_url"])
    assert pdf_resp.status_code == 200
    assert pdf_resp.content[:5] == b"%PDF-"

    reader = PdfReader(io.BytesIO(pdf_resp.content))
    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "User-Entered Manual Trials" in text
    assert "Manual Entry" in text
    assert "4.800 s" in text
    assert "5.200 s" in text
    assert "User-Recorded Stopwatch Trials" not in text
