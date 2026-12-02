"""
Free Fall Experiment Implementation.
Solves uniform gravitational acceleration, time of flight, final impact velocity,
and mechanical energy conservation (PE -> KE).
"""
from typing import Dict, Any, List, Optional, Type
import math
import numpy as np
from pydantic import BaseModel, Field, field_validator

from app.experiments.base import (
    BaseExperiment,
    ExperimentMetadata,
    MeasurementProvenance,
    TheoreticalResult,
    ExperimentResult,
    ErrorAnalysis,
    TimeSeriesPoint,
    compute_sample_statistics,
    extract_numeric_measurements,
)
from app.machine_learning.physics_engine import PhysicalUnit


class FreeFallParamsSchema(BaseModel):
    height: float = Field(default=10.0, gt=0.01, le=1000.0, description="Drop height in meters (m)")
    gravity: float = Field(default=9.81, gt=0.1, le=100.0, description="Gravitational acceleration in m/s^2")
    mass: float = Field(default=1.0, gt=0.001, le=1000.0, description="Object mass in kilograms (kg)")
    unit_system: str = Field(default="SI", description="Unit system (SI)")

    @field_validator("height", "gravity", "mass", mode="before")
    @classmethod
    def validate_finite(cls, v, info):
        try:
            val = float(v)
        except (ValueError, TypeError) as e:
            raise ValueError(f"Field '{info.field_name}' must be numeric") from e
        if not math.isfinite(val):
            raise ValueError(f"Field '{info.field_name}' must be finite")
        return val


class FreeFallExperiment(BaseExperiment):
    _metadata = ExperimentMetadata(
        id="free_fall",
        title="Gravitational Free Fall Kinematics",
        category="Classical Mechanics & Kinematics",
        tier="Beginner",
        time_estimate="10 min",
        learning_objectives=[
            "Verify Galileo's law: in a vacuum, all bodies fall with identical gravitational acceleration g regardless of mass.",
            "Calculate drop duration t = √(2h/g) and terminal impact speed v = √(2gh).",
            "Demonstrate total mechanical energy conservation: potential energy transforms into kinetic energy.",
            "Compare observed drop times against theoretical values.",
        ],
        required_materials=[
            "Virtual: Height slider, gravity presets (Earth, Moon, Mars, Jupiter), object mass.",
            "Physical/Webcam: Drop apparatus, ball/mass, ruler or height marker, photogate or webcam.",
        ],
        instructions=[
            "Step 1: Set the drop height h (e.g. 5.0 m) and local gravity g.",
            "Step 2: Drop the object and record the time to impact using a timer or webcam tracking.",
            "Step 3: Compare experimental time of flight and impact velocity against theoretical predictions.",
        ],
        theoretical_model_summary=(
            "Under uniform gravity without drag, vertical acceleration is constant: a(t) = -g. "
            "Position: y(t) = h - ½ g t². "
            "Velocity: v(t) = -g t. "
            "Time to impact: t_impact = √(2h / g). "
            "Impact velocity: v_impact = √(2g h). "
            "Energy: PE = m g y, KE = ½ m v², E = PE + KE = m g h (constant)."
        ),
        governing_equations=[
            "Position: y(t) = h - ½ g t²",
            "Velocity: v(t) = g t",
            "Time to Impact: t = √(2h / g)",
            "Impact Speed: v = √(2gh)",
            "Conservation of Energy: m g h = ½ m v²",
        ],
        assumptions=[
            "Negligible aerodynamic drag (vacuum condition).",
            "Initial velocity v0 = 0 m/s.",
            "Uniform local gravitational acceleration.",
        ],
        limitations=[
            "Real air drops reach terminal velocity if drag force balances weight (F_drag = mg).",
        ],
        measurement_modes=["manual", "cv_derived"],
        units={
            "height": PhysicalUnit.POSITION.value,
            "gravity": PhysicalUnit.ACCELERATION.value,
            "time_of_flight": PhysicalUnit.TIME.value,
            "velocity": PhysicalUnit.VELOCITY.value,
            "energy": PhysicalUnit.ENERGY.value,
        },
    )

    @property
    def metadata(self) -> ExperimentMetadata:
        return self._metadata

    @property
    def input_schema(self) -> Type[BaseModel]:
        return FreeFallParamsSchema

    def calculate_theoretical(self, parameters: Dict[str, Any]) -> TheoreticalResult:
        validated = FreeFallParamsSchema(**parameters)
        h = validated.height
        g = validated.gravity
        mass = validated.mass

        t_flight = math.sqrt(2.0 * h / g) if g > 0 else 0.0
        v_impact = math.sqrt(2.0 * g * h) if g > 0 else 0.0
        initial_pe = mass * g * h

        series = self.generate_theoretical_series(validated.model_dump(), duration=t_flight, steps=100)

        computed = {
            "time_of_flight_s": round(t_flight, 4),
            "final_velocity_mps": round(v_impact, 4),
            "initial_potential_energy_j": round(initial_pe, 4),
            "final_kinetic_energy_j": round(initial_pe, 4),
            "formula_used": "t = √(2h/g), v = √(2gh)",
        }

        return TheoreticalResult(
            experiment_type="free_fall",
            parameters=validated.model_dump(),
            primary_theoretical_value=round(t_flight, 4),
            primary_metric_name="time_of_flight_s",
            primary_metric_unit="s",
            computed_metrics=computed,
            governing_formula=computed["formula_used"],
            assumptions_applied=self.metadata.assumptions,
            theoretical_series=series,
            units={
                "time_of_flight": "s",
                "velocity": "m/s",
                "height": "m",
                "energy": "J",
            },
        )

    def generate_theoretical_series(
        self, parameters: Dict[str, Any], duration: float = 2.0, steps: int = 100
    ) -> List[TimeSeriesPoint]:
        h = float(parameters.get("height", 10.0))
        g = float(parameters.get("gravity", 9.81))
        mass = float(parameters.get("mass", 1.0))

        t_values = np.linspace(0.0, float(duration), int(steps))
        points: List[TimeSeriesPoint] = []

        for t in t_values:
            y_m = max(0.0, h - 0.5 * g * (t ** 2))
            v_mps = g * t
            pe_j = max(0.0, mass * g * y_m)
            ke_j = max(0.0, 0.5 * mass * (v_mps ** 2))

            points.append(
                TimeSeriesPoint(
                    time=round(float(t), 4),
                    position=round(float(y_m), 4),
                    velocity=round(float(v_mps), 4),
                    acceleration=round(float(g), 4),
                    kinetic_energy=round(float(ke_j), 4),
                    potential_energy=round(float(pe_j), 4),
                    total_energy=round(float(pe_j + ke_j), 4),
                )
            )

        return points

    def process_measurements(
        self,
        parameters: Dict[str, Any],
        raw_observations: List[Dict[str, Any]],
        calibration: Optional[Dict[str, Any]] = None,
    ) -> ExperimentResult:
        theo = self.calculate_theoretical(parameters)
        t_theo = theo.primary_theoretical_value

        times = extract_numeric_measurements(
            raw_observations,
            ("time_of_flight_s", "time", "period_s"),
            require_positive=True,
            metric_label="drop time",
        ) if raw_observations else []

        stats = compute_sample_statistics(times, t_theo, clamp_ci_non_negative=True)
        n = int(stats["sample_size"])
        exp_time: Optional[float] = stats["experimental_value"]
        pct_err: Optional[float] = stats["percentage_error"]
        verdict = (
            "No drop-time observations recorded."
            if n == 0
            else f"Free fall drop time verified within {pct_err:.1f}% error."
            if pct_err is not None
            else "Experimental drop time recorded."
        )

        error_analysis = ErrorAnalysis(
            absolute_error=stats["absolute_error"],
            percentage_error=pct_err,
            sample_size=n,
            standard_deviation=stats["standard_deviation"],
            standard_error_of_mean=stats["standard_error_of_mean"],
            confidence_interval_95=stats["confidence_interval_95"],
            scientific_verdict=verdict,
            discrepancy_sources=[
                {"factor": "Air Drag Resistance", "description": "Drag opposes gravity, slightly prolonging fall duration."},
                {"factor": "Release Timing Latency", "description": "Trigger/stopwatch reaction latency on drop initiation."},
            ],
        )

        experimental_series = [
            TimeSeriesPoint(time=float(idx + 1), position=round(float(val), 4))
            for idx, val in enumerate(times)
        ]

        return ExperimentResult(
            experiment_type="free_fall",
            measurement_mode="manual",
            provenance=MeasurementProvenance.USER_STOPWATCH.value if n > 0 else MeasurementProvenance.THEORETICAL_PREDICTION.value,
            parameters=theo.parameters,
            theoretical_value=t_theo,
            experimental_value=exp_time,
            primary_metric_name="time_of_flight_s",
            primary_metric_unit="s",
            error_analysis=error_analysis,
            observation_count=len(raw_observations),
            theoretical_series=theo.theoretical_series,
            experimental_series=experimental_series,
            units=self.metadata.units,
            metadata={
                "theoretical_impact_velocity_mps": theo.computed_metrics.get("final_velocity_mps"),
                "initial_potential_energy_j": theo.computed_metrics.get("initial_potential_energy_j"),
            },
        )

    def explain_results(
        self,
        parameters: Dict[str, Any],
        results: Dict[str, Any],
        student_question: Optional[str] = None,
    ) -> Dict[str, Any]:
        h = float(parameters.get("height", 10.0))
        g = float(parameters.get("gravity", 9.81))
        t_theo = float(results.get("theoretical_value", 1.428))
        raw_exp = results.get("experimental_value")
        raw_pct = (results.get("error_analysis") or {}).get("percentage_error")
        has_exp = raw_exp is not None and (results.get("error_analysis") or {}).get("sample_size", 1) > 0
        pct_str = f"{float(raw_pct):.1f}%" if raw_pct is not None else "N/A"

        return {
            "status": "success",
            "experiment_id": "free_fall",
            "what_it_demonstrates": (
                f"Demonstrates uniform gravitational acceleration. Dropped from {h}m, "
                f"the theoretical time of flight is √(2·{h}/{g}) = {t_theo:.3f}s with impact velocity {math.sqrt(2*g*h):.2f} m/s."
            ),
            "why_observed_differs_from_theory": (
                f"Experimental drop time was {float(raw_exp):.3f}s ({pct_str} error). "
                "Air resistance provides an upward drag force proportional to v², reducing net downward acceleration."
            ) if has_exp else "No experimental drop-time observations have been recorded yet.",
            "role_of_measurement_error": "Human stopwatch release reaction time (~0.1-0.2s) is the dominant experimental error in manual free-fall tests.",
            "parameter_sensitivity": "Drop time scales with √h. Quadrupling the height doubles the time of flight.",
            "graph_interpretation": "Position vs Time is a downward parabola y = h - ½gt². Velocity vs Time is a linear line v = gt.",
            "conclusion": f"Free-fall mechanics evaluated within {pct_str} discrepancy." if has_exp else f"Theoretical drop time computed ({t_theo:.3f}s). Record trials to compare.",
        }

