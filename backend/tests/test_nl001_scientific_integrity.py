"""
Regression Test Suite for Review Finding NL-001 (P1 Required):
Experimental Results Without Trials & Scientific Data Integrity.

Covers:
1. Moon Simple Pendulum theoretical period (~4.936 s at L=1.00 m, g=1.62 m/s^2).
2. Zero recorded trials: experimental mean, SD, SE, percentage error must be None/null (never fabricated or substituted with theoretical values).
3. One valid trial (e.g., 0.501 s): calculates experimental mean and percentage error (~89.85%), while leaving SD, SE, and 95% CI as None.
4. Multiple valid trials (n >= 2): calculates sample SD using n-1 (ddof=1) and SE = SD / sqrt(n).
5. Invalid inputs: rejects negative, zero-duration, NaN, and Infinity values without silently filtering or substituting them.
6. All 6 experiments (pendulum, free_fall, projectile, harmonic, circular, collision): zero trials never fabricate stats.
7. Provenance preservation on POST /api/experiments/measure/{exp_id}.
"""
import math
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core_backend.core.dependencies import get_current_user
from app.experiments.base import (
    MeasurementProvenance,
    compute_sample_statistics,
    extract_numeric_measurements,
)
from app.experiments.registry import experiment_registry

MOCK_USER = {"id": "user_nl001_test", "email": "nl001@neurolab.ai", "role": "authenticated"}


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


class TestSampleStatisticsCore:
    """Verifies shared scientific computation rules across n=0, n=1, n>=2 and invalid inputs."""

    def test_zero_trials_returns_all_none(self):
        stats = compute_sample_statistics([], theoretical_value=4.9365)
        assert stats["sample_size"] == 0
        assert stats["experimental_value"] is None
        assert stats["standard_deviation"] is None
        assert stats["standard_error_of_mean"] is None
        assert stats["confidence_interval_95"] is None
        assert stats["absolute_error"] is None
        assert stats["percentage_error"] is None

    def test_one_trial_computes_mean_and_pct_error_only(self):
        t_theo = 2.0 * math.pi * math.sqrt(1.00 / 1.62)  # ~4.936496 s (Moon)
        stats = compute_sample_statistics([0.501], theoretical_value=t_theo)
        assert stats["sample_size"] == 1
        assert stats["experimental_value"] == pytest.approx(0.501, abs=1e-4)
        assert stats["standard_deviation"] is None
        assert stats["standard_error_of_mean"] is None
        assert stats["confidence_interval_95"] is None
        expected_pct = abs(0.501 - t_theo) / abs(t_theo) * 100.0
        assert expected_pct == pytest.approx(89.85, abs=0.05)
        assert stats["percentage_error"] == pytest.approx(expected_pct, abs=0.01)

    def test_multiple_trials_uses_sample_sd_n_minus_1_and_se(self):
        trials = [2.00, 2.10, 1.90]  # mean=2.00, sample var = (0 + 0.01 + 0.01)/2 = 0.01, SD = 0.1, SE = 0.1/sqrt(3)
        stats = compute_sample_statistics(trials, theoretical_value=2.0)
        assert stats["sample_size"] == 3
        assert stats["experimental_value"] == pytest.approx(2.0, abs=1e-4)
        assert stats["standard_deviation"] == pytest.approx(0.1, abs=1e-4)
        assert stats["standard_error_of_mean"] == pytest.approx(0.1 / math.sqrt(3), abs=1e-4)
        assert stats["confidence_interval_95"] is not None
        assert len(stats["confidence_interval_95"]) == 2
        assert stats["percentage_error"] == pytest.approx(0.0, abs=1e-4)

    @pytest.mark.parametrize("bad_val", [-1.0, 0.0, float("nan"), float("inf"), float("-inf"), "bad"])
    def test_extract_numeric_measurements_rejects_invalid_values(self, bad_val):
        with pytest.raises(ValueError):
            extract_numeric_measurements([{"period": bad_val}], ("period",))


class TestNL001ScenariosAPI:
    """Reproduces Scenarios A & B through the real FastAPI /api/experiments endpoints."""

    def test_scenario_a_moon_pendulum_zero_trials(self, client):
        # Step 1: Verify theoretical Moon pendulum period (L=1.00 m, g=1.62 m/s^2)
        calc_res = client.post(
            "/api/experiments/calculate/pendulum",
            json={"parameters": {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0}},
        )
        assert calc_res.status_code == 200
        calc_data = calc_res.json()
        assert calc_data["primary_theoretical_value"] == pytest.approx(4.936, abs=0.002)

        # Step 2: Submit zero trials to /measure/pendulum
        meas_res = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0},
                "observations": [],
                "provenance": "user_stopwatch",
            },
        )
        assert meas_res.status_code == 200
        result = meas_res.json()
        assert result["theoretical_value"] == pytest.approx(4.936, abs=0.002)
        assert result["experimental_value"] is None
        assert result["provenance"] == MeasurementProvenance.THEORETICAL_PREDICTION.value

        err = result["error_analysis"]
        assert err["sample_size"] == 0
        assert err["absolute_error"] is None
        assert err["percentage_error"] is None
        assert err["standard_deviation"] is None
        assert err["standard_error_of_mean"] is None
        assert err["confidence_interval_95"] is None

    def test_scenario_b_moon_pendulum_single_trial_then_cleared(self, client):
        params = {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0}

        # Single stopwatch trial: 0.501 s
        res_one = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": params,
                "observations": [{"period": 0.501}],
                "provenance": "user_stopwatch",
            },
        )
        assert res_one.status_code == 200
        data_one = res_one.json()
        assert data_one["experimental_value"] == pytest.approx(0.501, abs=1e-4)
        assert data_one["provenance"] == "user_stopwatch"
        err_one = data_one["error_analysis"]
        assert err_one["sample_size"] == 1
        assert err_one["percentage_error"] == pytest.approx(89.85, abs=0.05)
        assert err_one["standard_deviation"] is None
        assert err_one["standard_error_of_mean"] is None
        assert err_one["confidence_interval_95"] is None

        # Cleared measurements (empty list) must return null stats, not cached/previous numbers
        res_cleared = client.post(
            "/api/experiments/measure/pendulum",
            json={"parameters": params, "observations": []},
        )
        assert res_cleared.status_code == 200
        data_cleared = res_cleared.json()
        assert data_cleared["experimental_value"] is None
        assert data_cleared["error_analysis"]["sample_size"] == 0
        assert data_cleared["error_analysis"]["percentage_error"] is None

    def test_incomplete_cv_frames_with_no_cycles_returns_null_experimental_value(self, client):
        # Two CV samples with no zero-crossing cycle
        res = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0},
                "observations": [
                    {"time_seconds": 0.1, "angle_deg": 8.0},
                    {"time_seconds": 0.2, "angle_deg": 6.0},
                ],
                "provenance": "webcam_cv",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["experimental_value"] is None
        assert data["error_analysis"]["sample_size"] == 0
        assert data["error_analysis"]["percentage_error"] is None

    @pytest.mark.parametrize("bad_period", [-0.5, 0, 0.0])
    def test_invalid_measurement_rejected_by_api(self, client, bad_period):
        res = client.post(
            "/api/experiments/measure/pendulum",
            json={
                "parameters": {"length": 1.00, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0},
                "observations": [{"period": bad_period}],
            },
        )
        assert res.status_code == 422

    @pytest.mark.parametrize(
        "exp_id,params",
        [
            ("pendulum", {"length": 1.0, "gravity": 9.81, "angle_deg": 10.0, "mass": 1.0}),
            ("free_fall", {"height": 10.0, "gravity": 9.81, "mass": 1.0}),
            ("projectile", {"initial_velocity": 15.0, "launch_angle_deg": 45.0, "gravity": 9.81, "initial_height": 0.0}),
            ("harmonic", {"mass": 1.0, "spring_constant": 20.0, "amplitude": 0.1}),
            ("circular", {"radius": 1.0, "angular_velocity": 2.0, "mass": 1.0}),
            ("collision", {"mass1": 1.0, "mass2": 2.0, "v1_initial": 3.0, "v2_initial": 0.0, "restitution": 1.0}),
        ],
    )
    def test_all_experiments_zero_trials_never_fabricate_results(self, client, exp_id, params):
        res = client.post(
            f"/api/experiments/measure/{exp_id}",
            json={"parameters": params, "observations": []},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["experimental_value"] is None
        assert data["error_analysis"]["sample_size"] == 0
        assert data["error_analysis"]["percentage_error"] is None
        assert data["error_analysis"]["standard_deviation"] is None
        assert data["error_analysis"]["standard_error_of_mean"] is None

    def test_pendulum_explain_with_zero_trials_states_no_measurements(self):
        exp = experiment_registry.get("pendulum")
        assert exp is not None
        params = {"length": 1.0, "gravity": 1.62, "angle_deg": 10.0, "mass": 1.0}
        result = exp.process_measurements(params, [])
        explanation = exp.explain_results(params, result.model_dump())
        assert "no experimental measurements" in explanation["why_observed_differs_from_theory"].lower()
        assert "0.00%" not in explanation["why_observed_differs_from_theory"]
        assert "0.00%" not in explanation["conclusion"]
