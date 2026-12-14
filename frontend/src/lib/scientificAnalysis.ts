/**
 * Scientific Computing & Data Integrity Module for NeuroLab AI
 *
 * Enforces strict separation between:
 * - Theoretical predictions
 * - User-recorded stopwatch trials
 * - User-entered manual trials
 * - Mixed user trials (stopwatch + manual entry)
 * - Webcam-derived measurements
 * - Simulated telemetry
 * - Preset or demonstration data
 *
 * Never fabricates experimental statistics when trials == 0,
 * never fabricates SD/SE when trials == 1,
 * and rejects invalid/negative/zero/NaN/infinite measurements.
 */

import {
  computePendulumTheoreticalPeriod,
  ExperimentConfig,
  getExperimentDefinition,
} from './experimentDefinitions';

export type { ExperimentConfig };
export { computePendulumTheoreticalPeriod };

export type MeasurementProvenance =
  | 'theoretical_prediction'
  | 'user_stopwatch'
  | 'user_manual'
  | 'user_mixed'
  | 'webcam_cv'
  | 'simulated_telemetry'
  | 'preset_demo';

export interface ProvenanceMetadata {
  label: string;
  shortLabel: string;
  description: string;
  isObserved: boolean;
}

export const PROVENANCE_META: Record<MeasurementProvenance, ProvenanceMetadata> = {
  theoretical_prediction: {
    label: 'Theoretical Prediction',
    shortLabel: 'Theoretical',
    description: 'Analytical prediction derived from physical equations and configured parameters.',
    isObserved: false,
  },
  user_stopwatch: {
    label: 'User-Recorded Stopwatch Trials',
    shortLabel: 'Stopwatch Trial',
    description: 'Physical time measurements recorded directly with the built-in stopwatch.',
    isObserved: true,
  },
  user_manual: {
    label: 'User-Entered Manual Trials',
    shortLabel: 'Manual Entry',
    description: 'Observed measurements typed directly by the user via manual entry.',
    isObserved: true,
  },
  user_mixed: {
    label: 'User Measurements (Stopwatch & Manual Entry)',
    shortLabel: 'Stopwatch & Manual',
    description: 'Observed measurements combining built-in stopwatch captures and manual entries.',
    isObserved: true,
  },
  webcam_cv: {
    label: 'Webcam-Derived Measurements',
    shortLabel: 'Webcam CV',
    description: 'Empirical measurements extracted from camera/video motion tracking.',
    isObserved: true,
  },
  simulated_telemetry: {
    label: 'Simulated Telemetry',
    shortLabel: 'Simulated',
    description: 'Synthetic numerical simulation output (not physical laboratory observations).',
    isObserved: false,
  },
  preset_demo: {
    label: 'Simulated / Demonstration Preset Data',
    shortLabel: 'Demo Preset (Simulated)',
    description: 'Pre-populated demonstration sample data; not physical experimental observations.',
    isObserved: false,
  },
};

/**
 * Derive a single representative provenance key from recorded trials without
 * misclassifying direct manual entries as stopwatch trials.
 */
export function deriveAggregateProvenance(
  trials: ReadonlyArray<{ provenance: MeasurementProvenance }>,
): MeasurementProvenance {
  if (trials.length === 0) return 'theoretical_prediction';
  if (trials.some((t) => t.provenance === 'preset_demo')) return 'preset_demo';
  if (trials.some((t) => t.provenance === 'simulated_telemetry')) return 'simulated_telemetry';
  if (trials.some((t) => t.provenance === 'webcam_cv')) return 'webcam_cv';

  const hasManual = trials.some((t) => t.provenance === 'user_manual');
  const hasStopwatch = trials.some((t) => t.provenance === 'user_stopwatch');
  const hasMixed = trials.some((t) => t.provenance === 'user_mixed');

  if (hasMixed || (hasManual && hasStopwatch)) return 'user_mixed';
  if (hasManual) return 'user_manual';
  return 'user_stopwatch';
}

/**
 * Normalize legacy or backend source strings into canonical MeasurementProvenance keys.
 */
export function normalizeProvenanceKey(raw?: string | null): MeasurementProvenance {
  switch ((raw || '').trim()) {
    case 'user_manual':
    case 'manual_trial':
    case 'manual_entry':
      return 'user_manual';
    case 'user_mixed':
      return 'user_mixed';
    case 'user_stopwatch':
    case 'stopwatch_trial':
      return 'user_stopwatch';
    case 'webcam_cv':
    case 'vision_tracking':
      return 'webcam_cv';
    case 'preset_demo':
      return 'preset_demo';
    case 'simulated_telemetry':
    case 'simulation':
      return 'simulated_telemetry';
    default:
      return 'theoretical_prediction';
  }
}

export interface RecordedTrial {
  id: string;
  value: number;
  provenance: MeasurementProvenance;
  recordedAt: string;
  configKey: string;
}

export interface ExperimentalStatistics {
  sampleSize: number;
  mean: number | null;
  standardDeviation: number | null;
  standardError: number | null;
  confidenceInterval95: [number, number] | null;
  absoluteError: number | null;
  percentageError: number | null;
}

export function buildConfigurationKey(
  expId: string,
  config: ExperimentConfig,
  measurementMode: 'manual' | 'cv_derived'
): string {
  const def = getExperimentDefinition(expId);
  const serialized = def.serializeApiParams(config);
  const parts = Object.entries(serialized)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${typeof v === 'number' ? v.toFixed(4) : String(v)}`);
  return [def.id, ...parts, `mode=${measurementMode}`].join('|');
}

export function validateMeasurementInput(
  raw: unknown,
  options: { allowNonPositive?: boolean } = {}
): { valid: true; value: number } | { valid: false; error: string } {
  const { allowNonPositive = false } = options;

  if (typeof raw === 'boolean' || raw === null || raw === undefined) {
    return { valid: false, error: 'Measurement must be a valid finite number.' };
  }

  let num: number;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { valid: false, error: 'Measurement cannot be empty.' };
    }
    num = Number(trimmed);
  } else {
    return { valid: false, error: 'Measurement must be a numeric value.' };
  }

  if (!Number.isFinite(num)) {
    return { valid: false, error: 'Measurement must be a finite number (NaN and Infinity are not allowed).' };
  }

  if (!allowNonPositive && num <= 0) {
    return {
      valid: false,
      error: num === 0 ? 'Zero-duration measurements are invalid.' : 'Negative measurements are invalid.',
    };
  }

  return { valid: true, value: num };
}

export function computePercentageError(
  experimental: number,
  theoretical: number | null | undefined
): number | null {
  if (
    !Number.isFinite(experimental) ||
    theoretical === null ||
    theoretical === undefined ||
    !Number.isFinite(theoretical) ||
    Math.abs(theoretical) <= 1e-12
  ) {
    return null;
  }
  return (Math.abs(experimental - theoretical) / Math.abs(theoretical)) * 100;
}

export function computeExperimentalStatistics(
  trials: number[],
  theoreticalValue: number | null | undefined,
  options: { allowNonPositive?: boolean } = {}
): ExperimentalStatistics {
  const { allowNonPositive = false } = options;

  for (let i = 0; i < trials.length; i++) {
    const check = validateMeasurementInput(trials[i], { allowNonPositive });
    if (!check.valid) {
      throw new Error(`Invalid measurement at trial #${i + 1}: ${check.error}`);
    }
  }

  const n = trials.length;
  if (n === 0) {
    return {
      sampleSize: 0,
      mean: null,
      standardDeviation: null,
      standardError: null,
      confidenceInterval95: null,
      absoluteError: null,
      percentageError: null,
    };
  }

  const mean = trials.reduce((acc, v) => acc + v, 0) / n;
  const hasValidTheoretical =
    theoreticalValue !== null &&
    theoreticalValue !== undefined &&
    Number.isFinite(theoreticalValue);
  const absoluteError = hasValidTheoretical ? Math.abs(mean - theoreticalValue) : null;
  const percentageError = computePercentageError(mean, theoreticalValue);

  if (n === 1) {
    return {
      sampleSize: 1,
      mean,
      standardDeviation: null,
      standardError: null,
      confidenceInterval95: null,
      absoluteError,
      percentageError,
    };
  }

  // Bessel-corrected sample standard deviation (denominator n - 1)
  const variance = trials.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1);
  const standardDeviation = Math.sqrt(variance);
  const standardError = standardDeviation / Math.sqrt(n);
  const ciHalf = 1.96 * standardError;
  const ciLower = allowNonPositive ? mean - ciHalf : Math.max(0, mean - ciHalf);
  const ciUpper = mean + ciHalf;

  return {
    sampleSize: n,
    mean,
    standardDeviation,
    standardError,
    confidenceInterval95: [ciLower, ciUpper],
    absoluteError,
    percentageError,
  };
}

export function formatMetricValue(
  value: number | null | undefined,
  decimals = 3,
  suffix = ''
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return `${value.toFixed(decimals)}${suffix}`;
}
