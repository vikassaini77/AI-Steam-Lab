import { create } from 'zustand';
import {
  DEFAULT_EXPERIMENT_CONFIG,
  ExperimentConfig,
  getExperimentDefinition,
  normalizeExperimentId,
} from '../lib/experimentDefinitions';
import {
  buildConfigurationKey,
  MeasurementProvenance,
  RecordedTrial,
  validateMeasurementInput,
} from '../lib/scientificAnalysis';

export interface TimeSeriesPoint {
  time: number;
  position?: number;
  velocity?: number;
  acceleration?: number;
  kinetic_energy?: number;
  potential_energy?: number;
  total_energy?: number;
}

export interface ErrorAnalysis {
  absolute_error: number | null;
  percentage_error: number | null;
  sample_size: number;
  standard_deviation?: number | null;
  standard_error_of_mean?: number | null;
  confidence_interval_95?: [number, number] | null;
  scientific_verdict: string;
  discrepancy_sources: Array<{
    factor: string;
    contribution_percent?: number;
    description?: string;
    explanation?: string;
  }>;
}

export interface TheoreticalData {
  primary_theoretical_value?: number;
  theoretical_series?: TimeSeriesPoint[];
  time_series?: TimeSeriesPoint[];
  [key: string]: unknown;
}

export interface TutorExplanation {
  explanation?: string;
  phenomenon_demonstrated?: string;
  what_it_demonstrates?: string;
  why_observed_differs_from_theory?: string;
  parameter_sensitivity?: string;
  graph_interpretation?: string;
  student_question_answer?: string;
  discrepancy_reasons?: string[];
  sources_of_error?: string[];
  next_investigations?: string[];
  [key: string]: unknown;
}

export interface ExperimentResult {
  experiment_type: string;
  measurement_mode: string;
  provenance?: MeasurementProvenance | string;
  parameters: Record<string, unknown>;
  theoretical_value: number;
  experimental_value: number | null;
  primary_metric_name: string;
  primary_metric_unit: string;
  error_analysis: ErrorAnalysis;
  observation_count: number;
  theoretical_series: TimeSeriesPoint[];
  experimental_series: TimeSeriesPoint[];
  metadata?: Record<string, unknown>;
}

const DEFAULT_CONFIG: ExperimentConfig = { ...DEFAULT_EXPERIMENT_CONFIG };

interface ExperimentSessionState {
  expId: string;
  config: ExperimentConfig;
  measurementMode: 'manual' | 'cv_derived';
  trials: RecordedTrial[];
  stopwatchTime: number;
  stopwatchRunning: boolean;

  theoreticalData: TheoreticalData | null;
  experimentResult: ExperimentResult | null;
  tutorExplanation: TutorExplanation | null;

  calculatingBaseline: boolean;
  measuring: boolean;
  explaining: boolean;
  validationError: string | null;
  outdatedNotice: string | null;

  /**
   * Monotonic revisions to guard against stale async responses:
   * - configRevision increments whenever expId or physics parameters change.
   * - analysisRevision increments whenever expId, config, measurementMode, or trials change.
   */
  configRevision: number;
  analysisRevision: number;

  setExperiment: (expId: string) => void;
  updateConfig: (partial: Partial<ExperimentConfig>) => void;
  setMeasurementMode: (mode: 'manual' | 'cv_derived') => void;
  setStopwatchTime: (time: number | ((prev: number) => number)) => void;
  setStopwatchRunning: (running: boolean) => void;

  addTrial: (rawValue: unknown, provenance?: MeasurementProvenance) => boolean;
  editTrial: (trialId: string, rawValue: unknown) => boolean;
  removeTrial: (trialId: string) => void;
  clearTrials: () => void;
  loadPresetDemoTrials: (values: number[]) => void;
  clearValidationError: () => void;

  setCalculatingBaseline: (loading: boolean) => void;
  setTheoreticalData: (data: TheoreticalData | null, expectedConfigRevision: number) => boolean;
  setMeasuring: (loading: boolean) => void;
  setExperimentResult: (result: ExperimentResult | null, expectedAnalysisRevision: number) => boolean;
  setExplaining: (loading: boolean) => void;
  setTutorExplanation: (explanation: TutorExplanation | null, expectedAnalysisRevision: number) => boolean;
  resetSession: () => void;
}

function makeTrialId(): string {
  return `trial_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const useExperimentSessionStore = create<ExperimentSessionState>((set, get) => ({
  expId: 'pendulum',
  config: { ...DEFAULT_CONFIG },
  measurementMode: 'manual',
  trials: [],
  stopwatchTime: 0,
  stopwatchRunning: false,

  theoreticalData: null,
  experimentResult: null,
  tutorExplanation: null,

  calculatingBaseline: false,
  measuring: false,
  explaining: false,
  validationError: null,
  outdatedNotice: null,

  configRevision: 1,
  analysisRevision: 1,

  setExperiment: (newExpId) => {
    const normalized = normalizeExperimentId(newExpId);
    const state = get();
    if (state.expId === normalized) return;
    set({
      expId: normalized,
      config: { ...DEFAULT_CONFIG },
      trials: [],
      stopwatchTime: 0,
      stopwatchRunning: false,
      theoreticalData: null,
      experimentResult: null,
      tutorExplanation: null,
      calculatingBaseline: false,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      configRevision: state.configRevision + 1,
      analysisRevision: state.analysisRevision + 1,
    });
  },

  updateConfig: (partial) => {
    const state = get();
    const nextConfig: ExperimentConfig = {
      ...state.config,
      ...partial,
    };

    const changed = (Object.keys(partial) as Array<keyof ExperimentConfig>).some(
      (key) => nextConfig[key] !== state.config[key]
    );

    if (!changed) return;

    const hadMeasurementsOrResults =
      state.trials.length > 0 || state.experimentResult !== null || state.tutorExplanation !== null;

    set({
      config: nextConfig,
      trials: [],
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: hadMeasurementsOrResults
        ? 'Configuration changed — previous trials and calculated results were cleared so measurements from different setups are never combined.'
        : null,
      configRevision: state.configRevision + 1,
      analysisRevision: state.analysisRevision + 1,
    });
  },

  setMeasurementMode: (mode) => {
    const state = get();
    if (state.measurementMode === mode) return;
    const hadData = state.trials.length > 0 || state.experimentResult !== null;
    set({
      measurementMode: mode,
      trials: [],
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: hadData
        ? 'Measurement mode changed — previous trials and results were reset.'
        : null,
      analysisRevision: state.analysisRevision + 1,
    });
  },

  setStopwatchTime: (timeOrUpdater) => {
    set((state) => ({
      stopwatchTime:
        typeof timeOrUpdater === 'function' ? timeOrUpdater(state.stopwatchTime) : timeOrUpdater,
    }));
  },

  setStopwatchRunning: (running) => {
    set({ stopwatchRunning: running });
  },

  addTrial: (rawValue, provenance = 'user_stopwatch') => {
    const state = get();
    const allowNonPositive = getExperimentDefinition(state.expId).measurement.allowNonPositive;
    const check = validateMeasurementInput(rawValue, { allowNonPositive });
    if (!check.valid) {
      set({ validationError: check.error });
      return false;
    }

    const rounded = Number(check.value.toFixed(3));
    if (!allowNonPositive && rounded <= 0) {
      set({ validationError: 'Measurement duration must be greater than 0.000 s.' });
      return false;
    }

    const configKey = buildConfigurationKey(state.expId, state.config, state.measurementMode);
    const newTrial: RecordedTrial = {
      id: makeTrialId(),
      value: rounded,
      provenance,
      recordedAt: new Date().toISOString(),
      configKey,
    };

    set({
      trials: [...state.trials, newTrial],
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      analysisRevision: state.analysisRevision + 1,
    });
    return true;
  },

  editTrial: (trialId, rawValue) => {
    const state = get();
    const allowNonPositive = getExperimentDefinition(state.expId).measurement.allowNonPositive;
    const check = validateMeasurementInput(rawValue, { allowNonPositive });
    if (!check.valid) {
      set({ validationError: check.error });
      return false;
    }
    const rounded = Number(check.value.toFixed(3));
    if (!allowNonPositive && rounded <= 0) {
      set({ validationError: 'Measurement duration must be greater than 0.000 s.' });
      return false;
    }

    const exists = state.trials.some((t) => t.id === trialId);
    if (!exists) return false;

    set({
      trials: state.trials.map((t) =>
        t.id === trialId
          ? {
              ...t,
              value: rounded,
              recordedAt: new Date().toISOString(),
            }
          : t
      ),
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      analysisRevision: state.analysisRevision + 1,
    });
    return true;
  },

  removeTrial: (trialId) => {
    const state = get();
    const nextTrials = state.trials.filter((t) => t.id !== trialId);
    if (nextTrials.length === state.trials.length) return;

    set({
      trials: nextTrials,
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      analysisRevision: state.analysisRevision + 1,
    });
  },

  clearTrials: () => {
    const state = get();
    set({
      trials: [],
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      analysisRevision: state.analysisRevision + 1,
    });
  },

  loadPresetDemoTrials: (values) => {
    const state = get();
    const allowNonPositive = getExperimentDefinition(state.expId).measurement.allowNonPositive;
    const configKey = buildConfigurationKey(state.expId, state.config, state.measurementMode);
    const validTrials: RecordedTrial[] = [];

    for (const v of values) {
      const check = validateMeasurementInput(v, { allowNonPositive });
      if (check.valid) {
        validTrials.push({
          id: makeTrialId(),
          value: Number(check.value.toFixed(3)),
          provenance: 'preset_demo',
          recordedAt: new Date().toISOString(),
          configKey,
        });
      }
    }

    set({
      trials: validTrials,
      experimentResult: null,
      tutorExplanation: null,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice:
        'Demonstration sample trials loaded (simulated preset data — not physical observations). Click Compute Results to analyze.',
      analysisRevision: state.analysisRevision + 1,
    });
  },

  clearValidationError: () => set({ validationError: null }),

  setCalculatingBaseline: (loading) => set({ calculatingBaseline: loading }),

  setTheoreticalData: (data, expectedConfigRevision) => {
    const state = get();
    if (expectedConfigRevision !== state.configRevision) {
      return false;
    }
    set({ theoreticalData: data, calculatingBaseline: false });
    return true;
  },

  setMeasuring: (loading) => set({ measuring: loading }),

  setExperimentResult: (result, expectedAnalysisRevision) => {
    const state = get();
    // Reject stale async responses after reset, clear, config change, trial edit, or experiment switch
    if (expectedAnalysisRevision !== state.analysisRevision) {
      return false;
    }
    // Reject any non-null experimental result if there are currently 0 trials
    if (result !== null && state.trials.length === 0) {
      return false;
    }
    set({ experimentResult: result, measuring: false });
    return true;
  },

  setExplaining: (loading) => set({ explaining: loading }),

  setTutorExplanation: (explanation, expectedAnalysisRevision) => {
    const state = get();
    if (expectedAnalysisRevision !== state.analysisRevision) {
      return false;
    }
    if (explanation !== null && state.experimentResult === null) {
      return false;
    }
    set({ tutorExplanation: explanation, explaining: false });
    return true;
  },

  resetSession: () => {
    const state = get();
    set({
      expId: 'pendulum',
      config: { ...DEFAULT_CONFIG },
      measurementMode: 'manual',
      trials: [],
      stopwatchTime: 0,
      stopwatchRunning: false,
      theoreticalData: null,
      experimentResult: null,
      tutorExplanation: null,
      calculatingBaseline: false,
      measuring: false,
      explaining: false,
      validationError: null,
      outdatedNotice: null,
      configRevision: state.configRevision + 1,
      analysisRevision: state.analysisRevision + 1,
    });
  },
}));
