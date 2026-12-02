"""
Regression Test Suite for Review Finding NL-002 (P1 Required):
Free Fall & Gravity Verification Experiment Controls, Equations, and Simulation Accuracy.

Covers:
1. Case A: Earth g = 9.81 m/s^2, h = 5 m -> t ≈ 1.010 s, v ≈ 9.905 m/s.
2. Case B: Earth g = 9.81 m/s^2, h = 10 m -> t ≈ 1.428 s, v ≈ 14.007 m/s.
3. Case C: Moon g = 1.62 m/s^2, h = 5 m -> t ≈ 2.485 s, v ≈ 4.025 m/s.
4. Free Fall time-series kinematics: y(t) = h - 0.5*g*t^2, v(t) = g*t, PE = m*g*y, KE = 0.5*m*v^2, ground termination y(t_impact) == 0.
5. Free Fall measurement processing (time_of_flight_s) & experimental_series consistency.
6. Cross-experiment audit across metadata & calculation endpoints (pendulum, free_fall, projectile_motion, circular_motion, harmonic_motion, collision_momentum).
"""
import math
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core_backend.core.dependencies import get_current_user

MOCK_USER = {"id": "user_nl002_test", "email": "nl002@neurolab.ai", "role": "authenticated"}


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


class TestNL002FreeFallNumericalAccuracy:
    """Verifies Cases A, B, C and exact Free Fall time-series equations."""

    @pytest.mark.parametrize(
        "height,gravity,mass,expected_t,expected_v",
        [
            (5.0, 9.81, 1.0, 1.010, 9.905),   # Case A
            (10.0, 9.81, 2.0, 1.428, 14.007), # Case B
            (5.0, 1.62, 1.0, 2.485, 4.025),   # Case C (Moon)
        ],
    )
    def test_free_fall_cases_abc(self, client, height, gravity, mass, expected_t, expected_v):
        res = client.post(
            "/api/experiments/calculate/free_fall",
            json={"parameters": {"height": height, "gravity": gravity, "mass": mass}},
        )
        assert res.status_code == 200
        data = res.json()

        assert data["experiment_type"] == "free_fall"
        assert data["primary_metric_name"] == "time_of_flight_s"
        assert data["primary_metric_unit"] == "s"
        assert data["primary_theoretical_value"] == pytest.approx(expected_t, abs=0.002)

        metrics = data["computed_metrics"]
        assert metrics["time_of_flight_s"] == pytest.approx(expected_t, abs=0.002)
        assert metrics["final_velocity_mps"] == pytest.approx(expected_v, abs=0.005)
        expected_pe = mass * gravity * height
        assert metrics["initial_potential_energy_j"] == pytest.approx(expected_pe, rel=1e-3)
        assert metrics["final_kinetic_energy_j"] == pytest.approx(expected_pe, rel=1e-3)

        # Verify series trajectory y(t) = h - 0.5*g*t^2 and v(t) = g*t terminating at ground y = 0
        series = data["theoretical_series"]
        assert len(series) >= 50
        assert series[0]["position"] == pytest.approx(height, abs=1e-3)
        assert series[0]["velocity"] == pytest.approx(0.0, abs=1e-3)
        assert series[-1]["position"] == pytest.approx(0.0, abs=1e-2)
        assert series[-1]["velocity"] == pytest.approx(expected_v, abs=0.02)

        for pt in series:
            t = pt["time"]
            y_expected = max(0.0, height - 0.5 * gravity * (t ** 2))
            v_expected = gravity * t
            assert pt["position"] == pytest.approx(y_expected, abs=0.02)
            assert pt["velocity"] == pytest.approx(v_expected, abs=0.02)
            assert pt["potential_energy"] == pytest.approx(mass * gravity * y_expected, abs=0.2)
            assert pt["kinetic_energy"] == pytest.approx(0.5 * mass * (v_expected ** 2), abs=0.2)
            assert pt["total_energy"] == pytest.approx(expected_pe, abs=0.25)

    def test_free_fall_measurements_preserve_drop_time_and_series(self, client):
        res = client.post(
            "/api/experiments/measure/free_fall",
            json={
                "parameters": {"height": 5.0, "gravity": 9.81, "mass": 1.0},
                "observations": [{"time_of_flight_s": 1.020}, {"time_of_flight_s": 1.000}],
                "provenance": "user_stopwatch",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["primary_metric_name"] == "time_of_flight_s"
        assert data["experimental_value"] == pytest.approx(1.010, abs=1e-3)
        assert len(data["experimental_series"]) == 2
        assert data["metadata"]["theoretical_impact_velocity_mps"] == pytest.approx(9.9045, abs=0.005)


class TestNL002CrossExperimentAudit:
    """Ensures all 6 experiments resolve without Pendulum leakage or broken aliases."""

    @pytest.mark.parametrize(
        "exp_id,expected_primary_metric",
        [
            ("pendulum", "theoretical_period"),
            ("free_fall", "time_of_flight_s"),
            ("projectile_motion", "range_meters"),
            ("circular_motion", "period_s"),
            ("harmonic_motion", "period_s"),
            ("collision_momentum", "total_momentum"),
        ],
    )
    def test_metadata_and_calculate_routes_for_all_catalog_ids(self, client, exp_id, expected_primary_metric):
        meta_res = client.get(f"/api/experiments/metadata/{exp_id}")
        assert meta_res.status_code == 200
        meta = meta_res.json()["metadata"]

        if exp_id != "pendulum":
            joined_eqs = " ".join(meta.get("governing_equations", []))
            assert "string length" not in joined_eqs.lower()
            assert "2π√(l/g)" not in joined_eqs.lower()

        calc_res = client.post(
            f"/api/experiments/calculate/{exp_id}",
            json={"parameters": {"length": 1.0} if exp_id == "pendulum" else {}},
        )
        assert calc_res.status_code == 200
        calc = calc_res.json()
        assert calc["primary_metric_name"] == expected_primary_metric
