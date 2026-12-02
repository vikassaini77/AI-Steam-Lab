import { describe, it, expect, beforeEach } from 'vitest';
import {
  computeExperimentalStatistics,
  computePendulumTheoreticalPeriod,
  computePercentageError,
  formatMetricValue,
  validateMeasurementInput,
} from '../../lib/scientificAnalysis';
import {
  useExperimentSessionStore,
  ExperimentResult,
} from '../useExperimentSessionStore';

const makeFakeResult = (
  experimentalValue: number | null,
  theoreticalValue: number,
  sampleSize: number,
  percentageError: number | null,
  sd: number | null = null,
  se: number | null = null,
): ExperimentResult => ({
  experiment_type: 'pendulum',
  measurement_mode: 'manual',
  provenance: sampleSize > 0 ? 'user_stopwatch' : 'theoretical_prediction',
  parameters: { length: 1.0, gravity: 1.62 },
  theoretical_value: theoreticalValue,
  experimental_value: experimentalValue,
  primary_metric_name: 'period_seconds',
  primary_metric_unit: 's',
  error_analysis: {
    absolute_error:
      experimentalValue !== null ? Math.abs(experimentalValue - theoreticalValue) : null,
    percentage_error: percentageError,
    sample_size: sampleSize,
    standard_deviation: sd,
    standard_error_of_mean: se,
    confidence_interval_95: null,
    discrepancy_sources: [],
    scientific_verdict: sampleSize > 0 ? 'Measured' : 'No trials',
  },
  observation_count: sampleSize,
  theoretical_series: [],
  experimental_series: [],
});

describe('NL-001 Scientific Analysis Calculations', () => {
  it('computes Moon pendulum theoretical period accurately (~4.936 s for L=1.00 m, g=1.62 m/s^2)', () => {
    const periodSmall = computePendulumTheoreticalPeriod(1.0, 1.62, 10);
    expect(periodSmall).toBeCloseTo(4.9365, 3);
  });

  it('returns null stats for zero recorded trials', () => {
    const stats = computeExperimentalStatistics([], 4.9365);
    expect(stats.sampleSize).toBe(0);
    expect(stats.mean).toBeNull();
    expect(stats.standardDeviation).toBeNull();
    expect(stats.standardError).toBeNull();
    expect(stats.confidenceInterval95).toBeNull();
    expect(stats.absoluteError).toBeNull();
    expect(stats.percentageError).toBeNull();
    expect(formatMetricValue(stats.mean, 3, ' s')).toBe('N/A');
  });

  it('computes mean and percentage error for 1 trial without fabricating SD or SE', () => {
    const tTheo = computePendulumTheoreticalPeriod(1.0, 1.62, 10);
    const stats = computeExperimentalStatistics([0.501], tTheo);
    expect(stats.sampleSize).toBe(1);
    expect(stats.mean).toBeCloseTo(0.501, 4);
    expect(stats.percentageError).toBeCloseTo(89.85, 1);
    expect(stats.standardDeviation).toBeNull();
    expect(stats.standardError).toBeNull();
    expect(stats.confidenceInterval95).toBeNull();
  });

  it('computes sample SD (n-1) and SE = SD/sqrt(n) for 2+ valid trials', () => {
    const stats = computeExperimentalStatistics([2.0, 2.1, 1.9], 2.0);
    expect(stats.sampleSize).toBe(3);
    expect(stats.mean).toBeCloseTo(2.0, 6);
    expect(stats.standardDeviation).toBeCloseTo(0.1, 6);
    expect(stats.standardError).toBeCloseTo(0.1 / Math.sqrt(3), 6);
    expect(stats.percentageError).toBeCloseTo(0, 6);
  });

  it('returns null percentage error when theoretical reference is zero or non-finite', () => {
    expect(computePercentageError(1.2, 0)).toBeNull();
    expect(computePercentageError(1.2, Number.NaN)).toBeNull();
    expect(computePercentageError(Number.NaN, 2.0)).toBeNull();
  });

  it('rejects negative, zero-duration, NaN, Infinity, and non-numeric inputs', () => {
    expect(validateMeasurementInput(-1.5).valid).toBe(false);
    expect(validateMeasurementInput(0).valid).toBe(false);
    expect(validateMeasurementInput(Number.NaN).valid).toBe(false);
    expect(validateMeasurementInput(Number.POSITIVE_INFINITY).valid).toBe(false);
    expect(validateMeasurementInput('abc').valid).toBe(false);
    expect(validateMeasurementInput('').valid).toBe(false);

    const valid = validateMeasurementInput('0.501');
    expect(valid.valid).toBe(true);
    if (valid.valid) {
      expect(valid.value).toBeCloseTo(0.501, 4);
    }
  });
});

describe('NL-001 Session Store State Invalidation & Stale Async Protection', () => {
  beforeEach(() => {
    useExperimentSessionStore.getState().resetSession();
    useExperimentSessionStore.getState().setExperiment('pendulum');
    useExperimentSessionStore.getState().updateConfig({
      length: 1.0,
      gravity: 1.62,
      angleDeg: 10,
      mass: 1.0,
      damping: 0.0,
    });
  });

  it('initializes with zero trials and null results (no pre-populated demo measurements)', () => {
    const state = useExperimentSessionStore.getState();
    expect(state.trials).toHaveLength(0);
    expect(state.experimentResult).toBeNull();
    expect(state.tutorExplanation).toBeNull();
  });

  it('invalidates computed results when trials are cleared, added, edited, or removed', () => {
    const store = useExperimentSessionStore.getState();
    expect(store.addTrial(0.501, 'user_stopwatch')).toBe(true);

    const revAfterAdd = useExperimentSessionStore.getState().analysisRevision;
    expect(
      useExperimentSessionStore
        .getState()
        .setExperimentResult(makeFakeResult(0.501, 4.9365, 1, 89.85), revAfterAdd),
    ).toBe(true);
    expect(useExperimentSessionStore.getState().experimentResult).not.toBeNull();

    // Clear all -> must immediately clear experimentResult and tutorExplanation
    useExperimentSessionStore.getState().clearTrials();
    expect(useExperimentSessionStore.getState().trials).toHaveLength(0);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
    expect(useExperimentSessionStore.getState().tutorExplanation).toBeNull();

    // Add two trials, compute, then edit one and remove one
    useExperimentSessionStore.getState().addTrial(4.9, 'user_stopwatch');
    const rev1 = useExperimentSessionStore.getState().analysisRevision;
    useExperimentSessionStore
      .getState()
      .setExperimentResult(makeFakeResult(4.9, 4.9365, 1, 0.74), rev1);
    expect(useExperimentSessionStore.getState().experimentResult).not.toBeNull();

    useExperimentSessionStore.getState().addTrial(5.0, 'user_stopwatch');
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();

    const trialId = useExperimentSessionStore.getState().trials[0].id;
    const rev2 = useExperimentSessionStore.getState().analysisRevision;
    useExperimentSessionStore
      .getState()
      .setExperimentResult(makeFakeResult(4.95, 4.9365, 2, 0.27, 0.07, 0.05), rev2);
    expect(useExperimentSessionStore.getState().experimentResult).not.toBeNull();

    useExperimentSessionStore.getState().editTrial(trialId, 4.8);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();

    useExperimentSessionStore.getState().removeTrial(trialId);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
    expect(useExperimentSessionStore.getState().trials).toHaveLength(1);
  });

  it('invalidates results and clears mismatched measurements when gravity, length, mode, or experiment changes', () => {
    useExperimentSessionStore.getState().addTrial(4.93, 'user_stopwatch');
    const rev = useExperimentSessionStore.getState().analysisRevision;
    useExperimentSessionStore
      .getState()
      .setExperimentResult(makeFakeResult(4.93, 4.9365, 1, 0.13), rev);

    // Changing gravity invalidates results AND clears old-config trials so configs never mix
    useExperimentSessionStore.getState().updateConfig({ gravity: 9.81 });
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
    expect(useExperimentSessionStore.getState().trials).toHaveLength(0);

    // Changing length
    useExperimentSessionStore.getState().addTrial(2.01, 'user_stopwatch');
    useExperimentSessionStore.getState().updateConfig({ length: 2.0 });
    expect(useExperimentSessionStore.getState().trials).toHaveLength(0);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();

    // Switching measurement mode clears old-mode trials and invalidates results
    useExperimentSessionStore.getState().addTrial(2.84, 'user_stopwatch');
    useExperimentSessionStore.getState().setMeasurementMode('cv_derived');
    expect(useExperimentSessionStore.getState().trials).toHaveLength(0);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();

    // Switching experiments resets everything cleanly
    useExperimentSessionStore.getState().addTrial(1.4, 'webcam_cv');
    useExperimentSessionStore.getState().setExperiment('free_fall');
    expect(useExperimentSessionStore.getState().expId).toBe('free_fall');
    expect(useExperimentSessionStore.getState().trials).toHaveLength(0);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
  });

  it('blocks delayed asynchronous results after reset or parameter change (stale revision guard)', () => {
    useExperimentSessionStore.getState().addTrial(0.501, 'user_stopwatch');
    const inFlightRev = useExperimentSessionStore.getState().analysisRevision;

    // User clears trials before slow backend response arrives
    useExperimentSessionStore.getState().clearTrials();

    const accepted = useExperimentSessionStore
      .getState()
      .setExperimentResult(makeFakeResult(0.501, 4.9365, 1, 89.85), inFlightRev);
    expect(accepted).toBe(false);
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
  });

  it('explicitly tags preset demonstration data as preset_demo', () => {
    useExperimentSessionStore.getState().loadPresetDemoTrials([4.92, 4.95, 4.94]);
    const trials = useExperimentSessionStore.getState().trials;
    expect(trials).toHaveLength(3);
    expect(trials.every((t) => t.provenance === 'preset_demo')).toBe(true);
  });
});
