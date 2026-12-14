import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Play,
  Pause,
  RotateCcw,
  Save,
  Check,
  Info,
  Sparkles,
  BookOpen,
  Clock,
  Activity,
  Sliders,
  Brain,
  Video,
  ListPlus,
  Trash2,
  Atom,
  ArrowRight,
  AlertTriangle,
  Pencil,
  X,
  Download
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
  AreaChart,
  Area
} from 'recharts';
import { getApiBaseUrl, getAuthHeaders } from '../../lib/api';
import {
  getDefaultExperimentMetadata,
  getExperimentDefinition,
  GRAVITY_PRESETS,
  NumericConfigKey,
  stepFreeFallKinematics,
} from '../../lib/experimentDefinitions';
import { pushNotification } from '../../lib/notificationStore';
import {
  buildExperimentReportSnapshot,
  StorageSyncStatus,
  triggerReportDownload,
} from '../../lib/reportSnapshot';
import {
  computeExperimentalStatistics,
  deriveAggregateProvenance,
  formatMetricValue,
  MeasurementProvenance,
  PROVENANCE_META,
} from '../../lib/scientificAnalysis';
import { buildLocalExperimentExplanation } from '../../lib/offlinePhysicsTutor';
import {
  ExperimentResult,
  useExperimentSessionStore,
} from '../../store/useExperimentSessionStore';
import MathMarkdown from '../ai-tutor/MathMarkdown';

interface ExperimentMetadata {
  id: string;
  title: string;
  category: string;
  tier: string;
  time_estimate: string;
  learning_objectives: string[];
  required_materials: string[];
  instructions: string[];
  theoretical_model_summary: string;
  governing_equations: string[];
  small_angle_approximation_note?: string;
  assumptions: string[];
  limitations: string[];
  measurement_modes: string[];
  units: Record<string, string>;
}

export default function ExperimentWorkspace() {
  const { expId = 'pendulum' } = useParams<{ expId?: string }>();
  const navigate = useNavigate();
  const apiBase = getApiBaseUrl();

  const {
    config,
    measurementMode,
    trials,
    stopwatchTime,
    stopwatchRunning,
    theoreticalData,
    experimentResult,
    tutorExplanation,
    calculatingBaseline: calculating,
    measuring,
    explaining,
    validationError,
    outdatedNotice,
    configRevision,
    setExperiment,
    updateConfig,
    setMeasurementMode,
    setStopwatchTime,
    setStopwatchRunning,
    addTrial,
    editTrial,
    removeTrial,
    clearTrials,
    loadPresetDemoTrials,
    clearValidationError,
    setCalculatingBaseline,
    setTheoreticalData,
    setMeasuring,
    setExperimentResult,
    setExplaining,
    setTutorExplanation,
  } = useExperimentSessionStore();

  const expDef = getExperimentDefinition(expId);
  const canonicalExpId = expDef.id;
  const simDuration = expDef.getSimulationDuration(config);
  const { gravity } = config;

  const [activeTab, setActiveTab] = useState<'guide' | 'setup' | 'measure' | 'results' | 'tutor'>('guide');
  const [metadata, setMetadata] = useState<ExperimentMetadata | null>(() =>
    getDefaultExperimentMetadata(expId),
  );
  const [loadingMeta, setLoadingMeta] = useState<boolean>(false);
  const [manualTrialInput, setManualTrialInput] = useState<string>('');
  const [editingTrialId, setEditingTrialId] = useState<string | null>(null);
  const [editingTrialValue, setEditingTrialValue] = useState<string>('');

  // Real-time Physics Simulation Animation State
  const [simPlaying, setSimPlaying] = useState<boolean>(true);
  const [simTime, setSimTime] = useState<number>(0);
  const [simSpeed, setSimSpeed] = useState<number>(1.0);

  // Abort controllers to prevent delayed async responses from mutating invalidated state
  const measureAbortRef = useRef<AbortController | null>(null);
  const explainAbortRef = useRef<AbortController | null>(null);
  const stopwatchIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // AI Tutor Question Input
  const [tutorQuestion, setTutorQuestion] = useState<string>('');

  // Save & Export State
  const [saving, setSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [exportingReport, setExportingReport] = useState<boolean>(false);
  const [lastSyncStatus, setLastSyncStatus] = useState<StorageSyncStatus | undefined>(undefined);

  const abortPendingAnalysisRequests = () => {
    if (measureAbortRef.current) {
      measureAbortRef.current.abort();
      measureAbortRef.current = null;
    }
    if (explainAbortRef.current) {
      explainAbortRef.current.abort();
      explainAbortRef.current = null;
    }
  };

  // Sync active experiment from route params and invalidate stale state on experiment switch
  useEffect(() => {
    abortPendingAnalysisRequests();
    setExperiment(expId);
    setEditingTrialId(null);
    setManualTrialInput('');
    setSimTime(0);
    setSimPlaying(true);
  }, [expId, setExperiment]);

  // High-precision RequestAnimationFrame loop for live 60 FPS model physics
  useEffect(() => {
    let animId: number;
    let lastTime: number | null = null;

    const loop = (timestamp: number) => {
      if (lastTime !== null) {
        const deltaSec = (timestamp - lastTime) / 1000;
        const dt = Math.min(deltaSec, 0.1) * simSpeed;
        if (simPlaying) {
          setSimTime((prev) => {
            const next = prev + dt;
            if (expDef.terminatesAtEnd && Number.isFinite(simDuration) && simDuration > 0 && next >= simDuration) {
              setSimPlaying(false);
              return simDuration;
            }
            return next;
          });
        }
      }
      lastTime = timestamp;
      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [simPlaying, simSpeed, expDef.terminatesAtEnd, simDuration]);

  // Fetch Experiment Metadata in background (non-blocking, bounded 3.5s timeout)
  useEffect(() => {
    setMetadata(getDefaultExperimentMetadata(expDef.id));
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    const fetchMetadata = async () => {
      try {
        setLoadingMeta(true);
        const res = await fetch(`${apiBase}/api/experiments/metadata/${expDef.backendId}`, {
          signal: controller.signal,
        });
        if (res.ok && !controller.signal.aborted) {
          const data = await res.json();
          if (data?.metadata) {
            setMetadata(data.metadata);
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Using local curriculum metadata (remote metadata unavailable):', err);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!controller.signal.aborted) setLoadingMeta(false);
      }
    };
    fetchMetadata();
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [apiBase, expDef.backendId, expDef.id]);

  const serializedParams = expDef.serializeApiParams(config);
  const serializedParamsKey = JSON.stringify(serializedParams);

  // Compute Theoretical Baseline whenever experiment or parameters change (bounded 3.5s timeout)
  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    const expectedRevision = configRevision;

    const calculateBaseline = async () => {
      try {
        setCalculatingBaseline(true);
        const params = JSON.parse(serializedParamsKey);
        const res = await fetch(`${apiBase}/api/experiments/calculate/${expDef.backendId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parameters: params }),
          signal: controller.signal,
        });
        if (res.ok && !controller.signal.aborted) {
          const data = await res.json();
          setTheoreticalData(data, expectedRevision);
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          console.warn('Using local analytical baseline (remote calculation unavailable):', err);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!controller.signal.aborted) {
          setCalculatingBaseline(false);
        }
      }
    };
    calculateBaseline();
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [apiBase, expDef.backendId, serializedParamsKey, configRevision, setCalculatingBaseline, setTheoreticalData]);

  // Stopwatch loop
  useEffect(() => {
    if (stopwatchRunning) {
      const startTime = performance.now() - stopwatchTime * 1000;
      stopwatchIntervalRef.current = setInterval(() => {
        setStopwatchTime((performance.now() - startTime) / 1000);
      }, 50);
    } else {
      if (stopwatchIntervalRef.current) clearInterval(stopwatchIntervalRef.current);
    }
    return () => {
      if (stopwatchIntervalRef.current) clearInterval(stopwatchIntervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopwatchRunning]);

  const theoreticalPrimaryValue =
    theoreticalData?.primary_theoretical_value ??
    expDef.computeTheoreticalPrimary(config);

  const effectiveTheoreticalSeries =
    (theoreticalData?.theoretical_series?.length ?? 0) > 0
      ? theoreticalData!.theoretical_series!
      : expDef.buildLocalFallbackSeries(config);

  const handleParamChange = (partial: Partial<typeof config>) => {
    abortPendingAnalysisRequests();
    setEditingTrialId(null);
    setSimTime(0);
    if (expDef.terminatesAtEnd) {
      setSimPlaying(true);
    }
    updateConfig(partial);
  };

  const handleModeChange = (mode: 'manual' | 'cv_derived') => {
    abortPendingAnalysisRequests();
    setEditingTrialId(null);
    setMeasurementMode(mode);
  };

  const handleAddStopwatchTrial = () => {
    abortPendingAnalysisRequests();
    const ok = addTrial(Number(stopwatchTime.toFixed(3)), 'user_stopwatch');
    if (ok) {
      setStopwatchTime(0);
      setStopwatchRunning(false);
    }
  };

  const handleAddManualInputTrial = () => {
    abortPendingAnalysisRequests();
    const ok = addTrial(manualTrialInput, 'user_manual');
    if (ok) {
      setManualTrialInput('');
    }
  };

  const handleSaveEditedTrial = (trialId: string) => {
    abortPendingAnalysisRequests();
    const ok = editTrial(trialId, editingTrialValue);
    if (ok) {
      setEditingTrialId(null);
      setEditingTrialValue('');
    }
  };

  const handleRemoveTrial = (trialId: string) => {
    abortPendingAnalysisRequests();
    if (editingTrialId === trialId) {
      setEditingTrialId(null);
      setEditingTrialValue('');
    }
    removeTrial(trialId);
  };

  const handleClearAllTrials = () => {
    abortPendingAnalysisRequests();
    setEditingTrialId(null);
    setEditingTrialValue('');
    clearTrials();
  };

  const handleLoadDemoPresets = () => {
    abortPendingAnalysisRequests();
    setEditingTrialId(null);
    const demoBase = Number.isFinite(theoreticalPrimaryValue) ? theoreticalPrimaryValue : 2.006;
    loadPresetDemoTrials([
      Number((demoBase * 1.005).toFixed(3)),
      Number((demoBase * 0.992).toFixed(3)),
      Number((demoBase * 1.011).toFixed(3)),
    ]);
  };

  const activeProvenance: MeasurementProvenance = deriveAggregateProvenance(trials);

  const handleComputeResults = async () => {
    const storeSnapshot = useExperimentSessionStore.getState();
    const currentTrials = storeSnapshot.trials;
    const expectedAnalysisRevision = storeSnapshot.analysisRevision;
    if (currentTrials.length === 0) return;

    abortPendingAnalysisRequests();
    const controller = new AbortController();
    measureAbortRef.current = controller;

    const provenanceForRequest: MeasurementProvenance = deriveAggregateProvenance(currentTrials);

    try {
      setMeasuring(true);
      const observations = currentTrials.map((t) => ({ [expDef.measurement.observationKey]: t.value }));
      const params = expDef.serializeApiParams(config);

      const res = await fetch(`${apiBase}/api/experiments/measure/${expDef.backendId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parameters: params,
          observations,
          measurement_mode: measurementMode,
          provenance: provenanceForRequest,
        }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (res.ok) {
        const data: ExperimentResult = await res.json();
        const committed = setExperimentResult(data, expectedAnalysisRevision);
        if (committed) {
          setActiveTab('results');
          pushNotification('Measurements processed & error analysis compiled!', 'xp');
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setMeasuring(false);
        pushNotification(err.detail || 'Failed to process measurements', 'info');
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      // Offline / unreachable backend deterministic scientific calculation from actual trials
      const currentRev = useExperimentSessionStore.getState().analysisRevision;
      const latestTrials = useExperimentSessionStore.getState().trials;
      if (currentRev === expectedAnalysisRevision && latestTrials.length > 0) {
        const values = latestTrials.map((t) => t.value);
        const stats = computeExperimentalStatistics(values, theoreticalPrimaryValue, {
          allowNonPositive: expDef.measurement.allowNonPositive,
        });
        const fallbackResult: ExperimentResult = {
          experiment_type: expDef.backendId,
          measurement_mode: measurementMode,
          provenance: provenanceForRequest,
          parameters: expDef.serializeApiParams(config),
          theoretical_value: Number(theoreticalPrimaryValue.toFixed(4)),
          experimental_value: stats.mean !== null ? Number(stats.mean.toFixed(4)) : null,
          primary_metric_name: expDef.measurement.primaryMetricName,
          primary_metric_unit: expDef.measurement.trialUnit.trim() || 's',
          error_analysis: {
            absolute_error:
              stats.absoluteError !== null ? Number(stats.absoluteError.toFixed(4)) : null,
            percentage_error:
              stats.percentageError !== null ? Number(stats.percentageError.toFixed(2)) : null,
            sample_size: stats.sampleSize,
            standard_deviation:
              stats.standardDeviation !== null ? Number(stats.standardDeviation.toFixed(4)) : null,
            standard_error_of_mean:
              stats.standardError !== null ? Number(stats.standardError.toFixed(4)) : null,
            confidence_interval_95: stats.confidenceInterval95
              ? [
                  Number(stats.confidenceInterval95[0].toFixed(4)),
                  Number(stats.confidenceInterval95[1].toFixed(4)),
                ]
              : null,
            discrepancy_sources: [],
            scientific_verdict:
              stats.sampleSize === 1
                ? `Single trial recorded (${stats.mean?.toFixed(3)}${expDef.measurement.trialUnit}, ${stats.percentageError?.toFixed(2) ?? 'N/A'}% error). Record at least 2 trials for SD/SE.`
                : `Computed offline from ${stats.sampleSize} recorded trials (${stats.percentageError?.toFixed(2) ?? 'N/A'}% error).`,
          },
          observation_count: latestTrials.length,
          theoretical_series: effectiveTheoreticalSeries,
          experimental_series: latestTrials.map((t, idx) => ({
            time: idx + 1,
            position: t.value,
          })),
        };
        const committed = setExperimentResult(fallbackResult, expectedAnalysisRevision);
        if (committed) {
          setActiveTab('results');
          pushNotification('Computed local scientific analysis from recorded trials.', 'info');
        }
      } else {
        setMeasuring(false);
      }
    } finally {
      if (measureAbortRef.current === controller) {
        measureAbortRef.current = null;
      }
    }
  };

  const handleExplainResults = async () => {
    const storeSnapshot = useExperimentSessionStore.getState();
    const currentResult = storeSnapshot.experimentResult;
    const expectedAnalysisRevision = storeSnapshot.analysisRevision;
    if (!currentResult || storeSnapshot.trials.length === 0) return;

    if (explainAbortRef.current) {
      explainAbortRef.current.abort();
    }
    const controller = new AbortController();
    explainAbortRef.current = controller;

    try {
      setExplaining(true);
      const res = await fetch(`${apiBase}/api/experiments/explain/${expDef.backendId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parameters: expDef.serializeApiParams(config),
          results: currentResult,
          student_question: tutorQuestion || undefined,
        }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      if (res.ok) {
        const data = await res.json();
        const committed = setTutorExplanation(data, expectedAnalysisRevision);
        if (committed) {
          setActiveTab('tutor');
        }
      } else {
        const offlineExplanation = buildLocalExperimentExplanation({
          expId: canonicalExpId,
          config: storeSnapshot.config,
          trials: storeSnapshot.trials,
          theoreticalPrimary: theoreticalPrimaryValue,
          experimentResult: currentResult,
          studentQuestion: tutorQuestion || undefined,
        });
        const committed = setTutorExplanation(offlineExplanation, expectedAnalysisRevision);
        if (committed) {
          setActiveTab('tutor');
          pushNotification('Generated local AI Tutor explanation (server offline fallback).', 'info');
        } else {
          setExplaining(false);
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError' && !controller.signal.aborted) {
        const offlineExplanation = buildLocalExperimentExplanation({
          expId: canonicalExpId,
          config: storeSnapshot.config,
          trials: storeSnapshot.trials,
          theoreticalPrimary: theoreticalPrimaryValue,
          experimentResult: currentResult,
          studentQuestion: tutorQuestion || undefined,
        });
        const committed = setTutorExplanation(offlineExplanation, expectedAnalysisRevision);
        if (committed) {
          setActiveTab('tutor');
          pushNotification('Generated local AI Tutor explanation (offline mode).', 'info');
        } else {
          setExplaining(false);
          pushNotification('Failed to generate AI tutor explanation', 'info');
        }
      }
    } finally {
      if (explainAbortRef.current === controller) {
        explainAbortRef.current = null;
      }
    }
  };

  const handleSaveExperiment = async () => {
    setSaving(true);
    const localExpId = `exp_${Date.now()}`;
    const storeState = useExperimentSessionStore.getState();
    const hasValidResult = Boolean(
      storeState.experimentResult &&
        storeState.experimentResult.experimental_value !== null &&
        storeState.trials.length > 0,
    );
    const saveProvenance: MeasurementProvenance = hasValidResult
      ? activeProvenance
      : 'theoretical_prediction';
    const pctErr = hasValidResult ? storeState.experimentResult?.error_analysis?.percentage_error ?? null : null;
    const seVal = hasValidResult
      ? storeState.experimentResult?.error_analysis?.standard_error_of_mean ?? null
      : null;
    const expVal = hasValidResult ? storeState.experimentResult?.experimental_value ?? null : null;
    const sampleCount = hasValidResult ? storeState.trials.length : 0;

    const saveParams = expDef.serializeApiParams(storeState.config);
    const saveNotes = expDef.buildSaveSummaryNote(
      storeState.config,
      theoreticalPrimaryValue,
      expVal,
      sampleCount,
      pctErr,
      PROVENANCE_META[saveProvenance].label,
    );

    const payload = {
      type: expDef.backendId,
      name: metadata?.title || expDef.displayTitle,
      data_source: saveProvenance,
      source: saveProvenance,
      parameters: saveParams,
      metrics: {
        theoretical_value: theoreticalPrimaryValue,
        experimental_value: expVal,
        percentage_error: pctErr,
        standard_error_of_mean: seVal,
        sample_size: sampleCount,
        provenance: saveProvenance,
        recorded_trials: storeState.trials.map((t) => t.value),
      },
    };

    let syncStatus: StorageSyncStatus = {
      storage_location: 'local_browser_archive',
      sync_state: 'local_only',
      authenticated: false,
      label: 'Local Browser Archive Only (Offline — Not Cloud-Synced)',
    };
    let finalRecordId = localExpId;

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${apiBase}/api/experiments/save`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const resJson = await res.json().catch(() => ({}));
        if (resJson?.experiment?.id) {
          finalRecordId = String(resJson.experiment.id);
        }
        syncStatus = {
          storage_location: 'local_and_cloud',
          sync_state: 'cloud_synced',
          authenticated: true,
          label: 'Synchronized to Cloud Archive & Local Browser Cache',
        };
        pushNotification('Experiment archived to cloud database & local cache.', 'xp');
      } else if (res.status === 401) {
        syncStatus = {
          storage_location: 'local_browser_archive',
          sync_state: 'unauthenticated_cloud_skipped',
          authenticated: false,
          label: 'Local Browser Archive Only (Unauthenticated — Not Cloud-Synced)',
        };
        pushNotification('Saved to local browser archive only (cloud sync unauthenticated).', 'info');
      } else {
        syncStatus = {
          storage_location: 'local_browser_archive',
          sync_state: 'cloud_sync_failed',
          authenticated: false,
          label: `Local Browser Archive Only (Cloud Sync Error HTTP ${res.status})`,
        };
        pushNotification('Saved locally to browser archive; cloud sync failed.', 'info');
      }
    } catch {
      syncStatus = {
        storage_location: 'local_browser_archive',
        sync_state: 'local_only',
        authenticated: false,
        label: 'Local Browser Archive Only (Offline — Not Cloud-Synced)',
      };
      pushNotification('Saved locally to your browser archive (offline mode).', 'info');
    }

    const reportSnapshot = buildExperimentReportSnapshot({
      expId: canonicalExpId,
      experimentTitle: metadata?.title || expDef.displayTitle,
      config: storeState.config,
      trials: storeState.trials,
      theoreticalData: storeState.theoreticalData,
      experimentResult: storeState.experimentResult,
      storageSyncStatus: syncStatus,
      snapshotId: finalRecordId,
      summaryNote: saveNotes.roundtable.replace(/\*\*/g, ''),
    });
    setLastSyncStatus(syncStatus);

    try {
      const cached = localStorage.getItem('local_stem_db');
      const store = cached ? JSON.parse(cached) : { experiments: [] };
      if (!store.experiments) store.experiments = [];
      store.experiments.push({
        id: finalRecordId,
        name: metadata?.title || expDef.displayTitle,
        date: new Date().toISOString().split('T')[0],
        experimentType: canonicalExpId,
        data_source: saveProvenance,
        storage_sync_status: syncStatus,
        reportSnapshot,
        metrics: {
          subject: 'Physics',
          tier: PROVENANCE_META[saveProvenance].shortLabel,
          data_source: saveProvenance,
          tracking_method: hasValidResult ? PROVENANCE_META[saveProvenance].label : 'Theoretical Model Only',
          target_color: hasValidResult ? `${sampleCount} Trial(s)` : '0 Trials',
          accuracy: pctErr !== null ? `${Math.max(0, 100 - pctErr).toFixed(1)}%` : 'N/A',
          fps: 'N/A',
          primary_metric_label: expDef.measurement.meanMetricLabel,
          primary_metric_value: expVal !== null ? `${expVal.toFixed(expDef.measurement.trialDecimals)} ${expDef.measurement.trialUnit}`.trim() : 'N/A',
          theoretical_metric_label: expDef.measurement.theoreticalMetricLabel,
          theoretical_value: Number.isFinite(theoreticalPrimaryValue)
            ? `${theoreticalPrimaryValue.toFixed(expDef.measurement.trialDecimals)} ${expDef.measurement.trialUnit}`.trim()
            : 'N/A',
          primary_config_label: expDef.measurement.primaryConfigTileLabel,
          displacement_max: saveNotes.primaryDisplacementLabel,
          gravity_configured: saveNotes.gravityLabel,
          sync_percentage: hasValidResult ? `${sampleCount} trial(s)` : '0 trials (Theory)',
          roundtable: saveNotes.roundtable,
        },
      });
      localStorage.setItem('local_stem_db', JSON.stringify(store));
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (cacheErr) {
      console.warn('Local experiment caching error:', cacheErr);
    } finally {
      setSaving(false);
    }
  };

  const handleExportReport = async (requestedFormat: 'pdf' | 'html' = 'pdf') => {
    try {
      setExportingReport(true);
      const storeState = useExperimentSessionStore.getState();
      const headers = await getAuthHeaders().catch(() => ({} as Record<string, string>));
      const snapshot = buildExperimentReportSnapshot({
        expId: canonicalExpId,
        experimentTitle: metadata?.title || expDef.displayTitle,
        config: storeState.config,
        trials: storeState.trials,
        theoreticalData: storeState.theoreticalData,
        experimentResult: storeState.experimentResult,
        storageSyncStatus: lastSyncStatus,
      });
      const result = await triggerReportDownload(snapshot, apiBase, headers, requestedFormat);
      if (result.mode === 'server_pdf') {
        pushNotification(`Server-generated PDF report downloaded (${result.filename})`, 'badge');
      } else if (result.mode === 'local_pdf') {
        pushNotification(`Locally generated PDF report downloaded (${result.filename})`, 'badge');
      } else {
        pushNotification(`Offline local HTML report exported (${result.filename})`, 'info');
      }
    } finally {
      setExportingReport(false);
    }
  };

  if (loadingMeta && !metadata) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-4">
        <Atom className="w-8 h-8 text-cyan-400 animate-spin" />
        <p className="text-xs text-gray-400 font-mono">Loading scientific experiment curriculum...</p>
      </div>
    );
  }

  return (
    <div className="p-6 relative z-10 max-w-7xl mx-auto space-y-6 pt-2 text-gray-200">
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-[#12121e] border border-[#232338] rounded-2xl p-5 shadow-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-400">
            <span className="cursor-pointer hover:underline" onClick={() => navigate('/dashboard/experiments')}>
              Experiments
            </span>
            <span>/</span>
            <span className="uppercase">{expId.replace('_', ' ')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight flex items-center gap-3">
            <Atom className="w-6 h-6 text-cyan-400" />
            {metadata?.title || expDef.displayTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-gray-400 max-w-2xl">{metadata?.theoretical_model_summary}</p>
            {loadingMeta && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/10 border border-cyan-500/20 text-cyan-300"
              >
                <span className="w-2 h-2 border border-cyan-400 border-t-transparent rounded-full animate-spin" />
                Syncing server curriculum...
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => navigate('/dashboard/history')}
            className="px-4 py-2.5 bg-white/5 border border-white/10 hover:border-cyan-500/30 text-xs font-bold rounded-xl transition-all"
          >
            History & Records
          </button>
          <button
            type="button"
            onClick={() => handleExportReport('pdf')}
            disabled={exportingReport}
            className="px-4 py-2.5 bg-white/5 border border-white/10 hover:border-cyan-500/40 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            {exportingReport ? 'Exporting...' : 'Export Report PDF'}
          </button>
          <button
            type="button"
            onClick={() => handleExportReport('html')}
            disabled={exportingReport}
            className="px-3.5 py-2.5 bg-white/5 border border-white/10 hover:border-cyan-500/40 text-xs font-semibold text-gray-300 rounded-xl transition-all flex items-center gap-1.5"
            title="Download standalone HTML report for offline viewing"
          >
            <Download className="w-3.5 h-3.5 text-gray-400" />
            Export HTML
          </button>
          <button
            onClick={handleSaveExperiment}
            disabled={saving}
            className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              savedSuccess
                ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-lg shadow-cyan-500/20'
            }`}
          >
            {saving ? (
              <span className="animate-spin">⏳</span>
            ) : savedSuccess ? (
              <Check className="w-4 h-4" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {savedSuccess ? 'Saved to History' : 'Save Experiment'}
          </button>
        </div>
      </div>

      {/* Navigation Steps */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 pb-3">
        {(
          [
            { id: 'guide', label: '1. Guide & Objectives', icon: BookOpen },
            { id: 'setup', label: '2. Setup Parameters', icon: Sliders },
            { id: 'measure', label: '3. Record Measurements', icon: Clock },
            { id: 'results', label: '4. Graphs & Analysis', icon: Activity },
            { id: 'tutor', label: '5. AI Tutor Explanation', icon: Brain },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-xs rounded-full font-bold transition-all flex items-center gap-2 ${
                isActive
                  ? 'bg-cyan-500/20 border border-cyan-500/50 text-cyan-300 shadow-md shadow-cyan-500/10'
                  : 'bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Container by Tab */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (8 cols): Interactive Workspace */}
        <div className="lg:col-span-8 space-y-6">
          {/* TAB 1: GUIDE & OBJECTIVES */}
          {activeTab === 'guide' && (
            <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-6 space-y-6 shadow-xl">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-cyan-400" />
                  Learning Objectives
                </h3>
                <ul className="mt-3 space-y-2 text-xs text-gray-300">
                  {metadata?.learning_objectives.map((obj, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-cyan-400 font-bold">✓</span>
                      <span>{obj}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {metadata?.small_angle_approximation_note && (
                <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1">
                  <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Info className="w-4 h-4" />
                    Crucial Principle: Small-Angle Approximation
                  </span>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    {metadata.small_angle_approximation_note}
                  </p>
                </div>
              )}

              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">Governing Equations</h3>
                <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {metadata?.governing_equations.map((eq, i) => (
                    <div key={i} className="p-3 bg-black/40 border border-white/5 rounded-xl text-xs font-mono text-cyan-300">
                      {eq}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">Instructions & Procedure</h3>
                <ol className="mt-2 space-y-2 text-xs text-gray-300 list-decimal list-inside leading-relaxed">
                  {metadata?.instructions.map((ins, i) => (
                    <li key={i}>{ins}</li>
                  ))}
                </ol>
              </div>

              <button
                onClick={() => setActiveTab('setup')}
                className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 hover:opacity-95 transition-all shadow-lg shadow-cyan-500/20"
              >
                Proceed to Setup Parameters <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 2: SETUP PARAMETERS */}
          {activeTab === 'setup' && (
            <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-6 space-y-6 shadow-xl">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Sliders className="w-5 h-5 text-cyan-400" />
                {expDef.setupTitle}
              </h3>

              <div className="space-y-5">
                {expDef.controls.map((ctrl) => {
                  if (ctrl.kind === 'gravity_presets') {
                    return (
                      <div key={ctrl.key} className="space-y-2">
                        <div className="flex justify-between text-xs font-bold">
                          <span>{ctrl.label}</span>
                          <span className="text-cyan-400 font-mono">
                            {gravity.toFixed(2)} {ctrl.unit}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {GRAVITY_PRESETS.map((gPreset) => (
                            <button
                              key={gPreset.name}
                              type="button"
                              onClick={() => handleParamChange({ gravity: gPreset.val })}
                              className={`py-2 text-[11px] font-bold rounded-lg border transition-all ${
                                Math.abs(gravity - gPreset.val) < 0.05
                                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                              }`}
                            >
                              {gPreset.name} ({gPreset.val})
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  if (ctrl.kind === 'collision_type') {
                    return (
                      <div key={ctrl.key} className="space-y-2">
                        <div className="flex justify-between text-xs font-bold">
                          <span>{ctrl.label}</span>
                          <span className="text-cyan-400 font-mono">{config.collisionType}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {(['Elastic', 'Inelastic'] as const).map((modeOption) => (
                            <button
                              key={modeOption}
                              type="button"
                              onClick={() => handleParamChange({ collisionType: modeOption })}
                              className={`py-2 text-xs font-bold rounded-lg border transition-all ${
                                config.collisionType === modeOption
                                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                                  : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                              }`}
                            >
                              {modeOption} Collision
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  const numKey: NumericConfigKey = ctrl.key;
                  const currentVal = config[numKey];
                  const helper = ctrl.helperText ? ctrl.helperText(config) : null;

                  return (
                    <div key={ctrl.key} className="space-y-2">
                      <div className="flex flex-wrap justify-between items-center gap-2 text-xs font-bold">
                        <span>{ctrl.label}</span>
                        <span className="text-cyan-400 font-mono">
                          {currentVal.toFixed(ctrl.decimals)} {ctrl.unit}
                          {helper ? (
                            <span className="text-gray-400 ml-1.5 font-normal">({helper})</span>
                          ) : null}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={ctrl.label}
                        min={ctrl.min}
                        max={ctrl.max}
                        step={ctrl.step}
                        value={currentVal}
                        onChange={(e) => {
                          const parsed = parseFloat(e.target.value);
                          if (Number.isFinite(parsed)) {
                            handleParamChange({ [numKey]: parsed } as Partial<typeof config>);
                          }
                        }}
                        className="w-full accent-cyan-400"
                      />
                      <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] text-gray-500 font-mono">
                        <span>
                          {ctrl.min} {ctrl.unit}
                        </span>
                        {ctrl.quickPresets && (
                          <div className="flex flex-wrap gap-1.5">
                            {ctrl.quickPresets.map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() =>
                                  handleParamChange({ [numKey]: preset.value } as Partial<typeof config>)
                                }
                                className={`px-2 py-0.5 rounded border text-[10px] font-bold transition-all ${
                                  Math.abs(currentVal - preset.value) < 0.01
                                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        )}
                        <span>
                          {ctrl.max} {ctrl.unit}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Theoretical Summary Box */}
              <div className="p-4 bg-cyan-950/20 border border-cyan-500/30 rounded-xl space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-400">
                    Computed Theoretical Prediction (Not Experimental)
                  </span>
                  {calculating && (
                    <span className="text-[10px] text-cyan-300 animate-pulse">Syncing theoretical model...</span>
                  )}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
                  {expDef.computeSummaryTiles(config, theoreticalPrimaryValue).map((tile) => (
                    <div key={tile.label} className="p-2 bg-black/40 rounded-lg">
                      <span className="text-[10px] text-gray-400 block">{tile.label}</span>
                      <span
                        className={`${
                          tile.accent ? 'text-[11px] text-cyan-400' : 'text-sm text-white'
                        } font-bold font-mono`}
                      >
                        {tile.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                onClick={() => setActiveTab('measure')}
                className="w-full py-3 bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 hover:opacity-95 transition-all shadow-lg shadow-cyan-500/20"
              >
                Proceed to Record Measurements <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 3: RECORD MEASUREMENTS */}
          {activeTab === 'measure' && (
            <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-6 space-y-6 shadow-xl">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Clock className="w-5 h-5 text-cyan-400" />
                  Measurement Collection System
                </h3>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleModeChange('manual')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all ${
                      measurementMode === 'manual'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                        : 'bg-white/5 border-white/10 text-gray-400'
                    }`}
                  >
                    Manual Stopwatch
                  </button>
                  <button
                    onClick={() => handleModeChange('cv_derived')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all ${
                      measurementMode === 'cv_derived'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                        : 'bg-white/5 border-white/10 text-gray-400'
                    }`}
                  >
                    Webcam CV Tracking
                  </button>
                </div>
              </div>

              {outdatedNotice && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{outdatedNotice}</span>
                </div>
              )}

              {/* Mode A: Manual Stopwatch & Direct Entry */}
              {measurementMode === 'manual' ? (
                <div className="space-y-6">
                  <div className="p-6 bg-black/40 border border-white/5 rounded-2xl flex flex-col items-center justify-center space-y-4">
                    <span className="text-xs text-gray-400 font-mono uppercase">{expDef.measurement.stopwatchTitle}</span>
                    <span className="text-4xl font-mono font-bold text-cyan-400">{stopwatchTime.toFixed(3)}s</span>
                    <div className="flex flex-wrap justify-center gap-3">
                      <button
                        onClick={() => setStopwatchRunning(!stopwatchRunning)}
                        className={`px-6 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 ${
                          stopwatchRunning ? 'bg-amber-600 text-white' : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {stopwatchRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        {stopwatchRunning ? 'Stop' : 'Start'}
                      </button>
                      <button
                        onClick={handleAddStopwatchTrial}
                        disabled={stopwatchTime <= 0}
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-2"
                      >
                        <ListPlus className="w-4 h-4" /> Record Trial
                      </button>
                      <button
                        onClick={() => {
                          setStopwatchTime(0);
                          setStopwatchRunning(false);
                        }}
                        aria-label="Reset stopwatch"
                        className="p-2.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-400"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Direct Validated Trial Input */}
                    <div className="w-full max-w-md pt-3 border-t border-white/5 space-y-2">
                      <label className="text-[11px] text-gray-400 font-mono block text-center">
                        {expDef.measurement.inputLabel}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label="Manual trial measurement"
                          placeholder={expDef.measurement.inputPlaceholder}
                          value={manualTrialInput}
                          onChange={(e) => {
                            if (validationError) clearValidationError();
                            setManualTrialInput(e.target.value);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleAddManualInputTrial();
                          }}
                          className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={handleAddManualInputTrial}
                          className="px-4 py-2 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 rounded-xl text-xs font-bold"
                        >
                          Add Trial
                        </button>
                      </div>
                      {validationError && (
                        <p role="alert" className="text-[11px] text-red-400 font-medium text-center">
                          {validationError}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Recorded Trials List */}
                  <div>
                    <div className="flex justify-between items-center text-xs font-bold mb-3">
                      <div className="flex items-center gap-2">
                        <span>{expDef.measurement.trialsTitle} ({trials.length})</span>
                        {trials.some((t) => t.provenance === 'preset_demo') && (
                          <span className="px-2 py-0.5 text-[10px] rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold">
                            Simulated Demo Data
                          </span>
                        )}
                      </div>
                      {trials.length > 0 && (
                        <button
                          onClick={handleClearAllTrials}
                          className="text-red-400 hover:text-red-300 flex items-center gap-1 text-[11px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Clear All
                        </button>
                      )}
                    </div>
                    {trials.length === 0 ? (
                      <div className="text-xs text-gray-500 p-4 border border-dashed border-white/10 rounded-xl text-center space-y-3">
                        <p className="italic">
                          No trials recorded yet. Use the stopwatch or manual entry above to record real observations.
                        </p>
                        <button
                          type="button"
                          onClick={handleLoadDemoPresets}
                          className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[11px] font-semibold text-gray-300 transition-all"
                        >
                          Load Demo Sample Trials (Simulated)
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {trials.map((trial, idx) => (
                          <div
                            key={trial.id}
                            className="p-2.5 bg-white/5 border border-white/10 rounded-xl flex justify-between items-center text-xs font-mono gap-2"
                          >
                            <div className="flex flex-col min-w-0">
                              <span className="text-gray-400 text-[10px]">
                                Trial #{idx + 1} · {PROVENANCE_META[trial.provenance].shortLabel}
                              </span>
                              {editingTrialId === trial.id ? (
                                <div className="flex items-center gap-1 mt-1">
                                  <input
                                    type="text"
                                    aria-label={`Edit trial ${idx + 1}`}
                                    value={editingTrialValue}
                                    onChange={(e) => setEditingTrialValue(e.target.value)}
                                    className="w-20 bg-black/60 border border-cyan-500/50 rounded px-1.5 py-0.5 text-xs text-white"
                                  />
                                  <button
                                    type="button"
                                    aria-label={`Save trial ${idx + 1}`}
                                    onClick={() => handleSaveEditedTrial(trial.id)}
                                    className="text-emerald-400 hover:text-emerald-300"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Cancel editing trial ${idx + 1}`}
                                    onClick={() => {
                                      setEditingTrialId(null);
                                      clearValidationError();
                                    }}
                                    className="text-gray-400 hover:text-white"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="font-bold text-cyan-300">
                                  {trial.value.toFixed(expDef.measurement.trialDecimals)}
                                  {expDef.measurement.trialUnit}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {editingTrialId !== trial.id && (
                                <button
                                  type="button"
                                  aria-label={`Edit trial ${idx + 1}`}
                                  onClick={() => {
                                    setEditingTrialId(trial.id);
                                    setEditingTrialValue(String(trial.value));
                                    clearValidationError();
                                  }}
                                  className="p-1 text-gray-400 hover:text-cyan-300 transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Remove trial ${idx + 1}`}
                                onClick={() => handleRemoveTrial(trial.id)}
                                className="p-1 text-gray-400 hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Mode B: CV Webcam Tracking */
                <div className="p-6 bg-black/40 border border-white/5 rounded-2xl text-center space-y-4">
                  <Video className="w-10 h-10 text-cyan-400 mx-auto" />
                  <h4 className="text-sm font-bold text-white">Live Computer Vision Pendulum Tracker</h4>
                  <p className="text-xs text-gray-400 max-w-md mx-auto">
                    The OpenCV tracker extracts bob oscillation cycles from camera zero-crossings without treating individual frames as independent points.
                  </p>
                  <button
                    onClick={() => navigate('/dashboard/experiments/active')}
                    className="px-5 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold rounded-xl text-xs inline-flex items-center gap-2"
                  >
                    Open Live Webcam Stream <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <button
                onClick={handleComputeResults}
                disabled={measuring || trials.length === 0}
                className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-40 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all"
              >
                {measuring ? 'Processing Measurements...' : 'Compute Results & Scientific Error Analysis'}
                <Activity className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* TAB 4: GRAPHS & ANALYSIS */}
          {activeTab === 'results' && (() => {
            const hasResult = Boolean(
              experimentResult && experimentResult.experimental_value !== null && trials.length > 0
            );
            const sampleSize = hasResult ? (experimentResult?.error_analysis?.sample_size ?? trials.length) : 0;
            const expValue = hasResult ? experimentResult?.experimental_value ?? null : null;
            const seValue = hasResult ? experimentResult?.error_analysis?.standard_error_of_mean ?? null : null;
            const sdValue = hasResult ? experimentResult?.error_analysis?.standard_deviation ?? null : null;
            const pctValue = hasResult ? experimentResult?.error_analysis?.percentage_error ?? null : null;
            const effectiveProvenance: MeasurementProvenance = hasResult
              ? ((experimentResult?.provenance as MeasurementProvenance) || activeProvenance)
              : 'theoretical_prediction';
            const provMeta = PROVENANCE_META[effectiveProvenance] || PROVENANCE_META.theoretical_prediction;

            return (
              <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-6 space-y-6 shadow-xl">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                      <Activity className="w-5 h-5 text-cyan-400" />
                      Experimental vs Theoretical Results
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        !hasResult
                          ? 'bg-white/5 border-white/10 text-gray-300'
                          : effectiveProvenance === 'preset_demo'
                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                            : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      Source: {provMeta.label}
                      {hasResult ? ` (n = ${sampleSize})` : ' — 0 recorded trials'}
                    </span>
                  </div>
                  <span className="px-3 py-1 bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-bold rounded-lg font-mono">
                    Error: {formatMetricValue(pctValue, 2, '%')}
                  </span>
                </div>

                {!hasResult && (
                  <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">
                          {trials.length === 0
                            ? 'No Experimental Measurements Recorded'
                            : 'Experimental Results Not Yet Computed'}
                        </span>
                        <span className="text-amber-200/80">
                          {outdatedNotice
                            ? outdatedNotice
                            : trials.length === 0
                              ? 'Experimental statistics are N/A until you record at least one trial in Step 3 and compute results. Theoretical predictions remain shown below.'
                              : `You have ${trials.length} pending trial(s). Click "Compute Results" in Step 3 to evaluate error statistics.`}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => (trials.length > 0 ? handleComputeResults() : setActiveTab('measure'))}
                      className="px-3.5 py-2 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 rounded-lg font-bold text-amber-200 shrink-0"
                    >
                      {trials.length > 0 ? 'Compute Now' : 'Record Measurements'}
                    </button>
                  </div>
                )}

                {/* KPI Grid */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-center">
                    <span className="text-[10px] text-gray-400 uppercase font-mono block">
                      {expDef.measurement.theoreticalMetricLabel}
                    </span>
                    <span className="text-lg font-extrabold text-white font-mono">
                      {formatMetricValue(
                        theoreticalPrimaryValue,
                        expDef.measurement.trialDecimals,
                        expDef.measurement.trialUnit,
                      )}
                    </span>
                    <span className="text-[9px] text-cyan-400/80 block mt-0.5">Theoretical Prediction</span>
                  </div>
                  <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-center">
                    <span className="text-[10px] text-gray-400 uppercase font-mono block">
                      {expDef.measurement.experimentalMetricLabel}
                    </span>
                    <span className="text-lg font-extrabold text-cyan-400 font-mono">
                      {formatMetricValue(
                        expValue,
                        expDef.measurement.trialDecimals,
                        expDef.measurement.trialUnit,
                      )}
                    </span>
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      {expValue !== null ? `Mean (n = ${sampleSize})` : 'No measurements'}
                    </span>
                  </div>
                  <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-center">
                    <span className="text-[10px] text-gray-400 uppercase font-mono block">Standard Error SE</span>
                    <span className="text-lg font-extrabold text-gray-300 font-mono">
                      {seValue !== null
                        ? `±${seValue.toFixed(expDef.measurement.trialDecimals)}${expDef.measurement.trialUnit}`
                        : 'N/A'}
                    </span>
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      {sampleSize === 1
                        ? 'Requires ≥ 2 trials (SD: N/A)'
                        : sdValue !== null
                          ? `SD: ±${sdValue.toFixed(expDef.measurement.trialDecimals)}${expDef.measurement.trialUnit}`
                          : 'Unavailable'}
                    </span>
                  </div>
                  <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-center">
                    <span className="text-[10px] text-gray-400 uppercase font-mono block">Percentage Error</span>
                    <span className="text-lg font-extrabold text-emerald-400 font-mono">
                      {formatMetricValue(pctValue, 2, '%')}
                    </span>
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      {pctValue !== null ? '|Exp − Theo| / |Theo|' : 'Unavailable'}
                    </span>
                  </div>
                </div>

                {/* Free Fall Ideal Vacuum Theoretical Impact & Energy Summary */}
                {canonicalExpId === 'free_fall' && (() => {
                  const ffImpact = stepFreeFallKinematics(config.height, config.gravity, config.mass, simDuration);
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-cyan-950/20 border border-cyan-500/20 rounded-xl text-center">
                      <div>
                        <span className="text-[10px] text-cyan-300/80 uppercase font-mono block">
                          Theoretical Impact Speed v = √(2gh)
                        </span>
                        <span className="text-sm font-bold text-white font-mono">
                          {ffImpact.vImpact.toFixed(3)} m/s
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-cyan-300/80 uppercase font-mono block">
                          Initial Potential Energy PE₀ = mgh
                        </span>
                        <span className="text-sm font-bold text-white font-mono">
                          {(config.mass * config.gravity * config.height).toFixed(2)} J
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-cyan-300/80 uppercase font-mono block">
                          Impact Kinetic Energy KE = ½mv²
                        </span>
                        <span className="text-sm font-bold text-white font-mono">
                          {(0.5 * config.mass * ffImpact.vImpact * ffImpact.vImpact).toFixed(2)} J
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Position vs Time Graph (Theoretical Model) */}
                <div className="p-4 bg-black/40 border border-white/5 rounded-2xl space-y-2">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span>{expDef.graphs.positionChartTitle}</span>
                    <span className="text-[10px] font-mono text-gray-500">{expDef.graphs.positionChartUnits}</span>
                  </div>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={effectiveTheoreticalSeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#22223a" />
                        <XAxis dataKey="time" stroke="#6b7280" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#6b7280" tick={{ fontSize: 10 }} />
                        <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', fontSize: '11px' }} />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Line type="monotone" dataKey="position" stroke="#06b6d4" strokeWidth={2} name={expDef.graphs.positionLineName} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Recorded Experimental Trials vs Theoretical Reference Graph (only when trials exist) */}
                {hasResult && (experimentResult?.experimental_series?.length ?? 0) > 0 && (
                  <div className="p-4 bg-black/40 border border-white/5 rounded-2xl space-y-2">
                    <div className="flex justify-between items-center text-xs font-bold">
                      <span>Experimental Measurements ({provMeta.shortLabel})</span>
                      <span className="text-[10px] font-mono text-emerald-400">
                        n = {sampleSize} • Theoretical Ref:{' '}
                        {formatMetricValue(
                          theoreticalPrimaryValue,
                          expDef.measurement.trialDecimals,
                          expDef.measurement.trialUnit,
                        )}
                      </span>
                    </div>
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={(experimentResult?.experimental_series || []).map((pt) => ({
                            ...pt,
                            theoretical_ref: theoreticalPrimaryValue,
                          }))}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#22223a" />
                          <XAxis dataKey="time" stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', fontSize: '11px' }} />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Line type="monotone" dataKey="position" stroke="#10b981" strokeWidth={2} name="Measured Value" dot={{ r: 3 }} />
                          <Line type="monotone" dataKey="theoretical_ref" stroke="#06b6d4" strokeDasharray="4 4" strokeWidth={1.5} name="Theoretical Reference" dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Velocity vs Time Graph for Linear Free Fall */}
                {canonicalExpId === 'free_fall' && (
                  <div className="p-4 bg-black/40 border border-white/5 rounded-2xl space-y-2">
                    <div className="flex justify-between items-center text-xs font-bold">
                      <span>Theoretical Model: Downward Speed v(t) = g·t vs Time</span>
                      <span className="text-[10px] font-mono text-gray-500">Theoretical Prediction • SI: Time (s), Speed v (m/s)</span>
                    </div>
                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={effectiveTheoreticalSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#22223a" />
                          <XAxis dataKey="time" stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', fontSize: '11px' }} />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Line type="monotone" dataKey="velocity" stroke="#10b981" strokeWidth={2} name="Theoretical v(t) = g·t" dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Energy Conservation Graph */}
                {expDef.graphs.showEnergyChart && (
                  <div className="p-4 bg-black/40 border border-white/5 rounded-2xl space-y-2">
                    <div className="flex justify-between items-center text-xs font-bold">
                      <span>Theoretical Mechanical Energy Exchange (Joules)</span>
                      <span className="text-[10px] font-mono text-gray-500">Theoretical Model • PE (Red) vs KE (Blue)</span>
                    </div>
                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={effectiveTheoreticalSeries}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#22223a" />
                          <XAxis dataKey="time" stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <YAxis stroke="#6b7280" tick={{ fontSize: 10 }} />
                          <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', fontSize: '11px' }} />
                          <Area type="monotone" dataKey="potential_energy" stroke="#ef4444" fill="#ef4444" fillOpacity={0.2} name="Potential Energy" />
                          <Area type="monotone" dataKey="kinetic_energy" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} name="Kinetic Energy" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Scientific Verdict */}
                {hasResult && experimentResult?.error_analysis?.scientific_verdict && (
                  <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-1">
                    <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                      <Check className="w-4 h-4" />
                      Scientific Conclusion ({provMeta.shortLabel})
                    </span>
                    <p className="text-xs text-emerald-200/90 leading-relaxed">
                      {experimentResult.error_analysis.scientific_verdict}
                    </p>
                  </div>
                )}

                <button
                  onClick={handleExplainResults}
                  disabled={explaining || !hasResult}
                  className="w-full py-3.5 bg-gradient-to-r from-purple-500 to-indigo-600 hover:from-purple-400 hover:to-indigo-500 disabled:opacity-40 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-purple-500/20 transition-all"
                >
                  <Brain className="w-4 h-4" />
                  {explaining
                    ? 'Consulting Professor Nova...'
                    : hasResult
                      ? 'Ask AI Tutor to Explain Results'
                      : 'Record & Compute Measurements to Ask AI Tutor'}
                </button>
              </div>
            );
          })()}

          {/* TAB 5: AI TUTOR EXPLANATION */}
          {activeTab === 'tutor' && (
            <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-6 space-y-6 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-purple-500 to-cyan-400 flex items-center justify-center font-bold text-white shadow-lg">
                  PN
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Professor Nova's Analysis</h3>
                  <span className="text-[11px] text-cyan-400 font-mono">Pedagogical Physics Assessment</span>
                </div>
              </div>

              {tutorExplanation && experimentResult && trials.length > 0 ? (
                <div className="space-y-4 text-xs leading-relaxed text-gray-300">
                  <div className="p-4 bg-white/5 border border-white/10 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider block">
                      What This Experiment Demonstrates
                    </span>
                    <MathMarkdown content={tutorExplanation.what_it_demonstrates || ''} className="text-xs" />
                  </div>

                  <div className="p-4 bg-white/5 border border-white/10 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-amber-300 uppercase tracking-wider block">
                      Why Observed Results Differ from Theory
                    </span>
                    <MathMarkdown content={tutorExplanation.why_observed_differs_from_theory || ''} className="text-xs" />
                  </div>

                  <div className="p-4 bg-white/5 border border-white/10 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-purple-300 uppercase tracking-wider block">
                      Parameter Sensitivity
                    </span>
                    <MathMarkdown content={tutorExplanation.parameter_sensitivity || ''} className="text-xs" />
                  </div>

                  <div className="p-4 bg-white/5 border border-white/10 rounded-xl space-y-1.5">
                    <span className="text-xs font-bold text-emerald-300 uppercase tracking-wider block">
                      Graph Interpretation
                    </span>
                    <MathMarkdown content={tutorExplanation.graph_interpretation || ''} className="text-xs" />
                  </div>

                  {tutorExplanation.student_question_answer && (
                    <div className="p-4 bg-cyan-950/20 border border-cyan-500/30 rounded-xl space-y-1.5">
                      <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider block">
                        Direct Answer to Your Question
                      </span>
                      <MathMarkdown content={tutorExplanation.student_question_answer} className="text-xs" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 text-center border border-dashed border-white/10 rounded-xl space-y-3">
                  <p className="text-xs text-gray-400">
                    {experimentResult && trials.length > 0
                      ? 'No explanation generated yet. Click below to consult Professor Nova using your actual experimental data.'
                      : 'Record at least one trial and compute experimental results in Step 3 before generating an experimental analysis.'}
                  </p>
                  <button
                    onClick={handleExplainResults}
                    disabled={explaining || !experimentResult || trials.length === 0}
                    className="px-5 py-2.5 bg-gradient-to-r from-purple-500 to-indigo-600 disabled:opacity-40 text-white font-bold rounded-xl text-xs inline-flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    {explaining ? 'Analyzing...' : 'Generate Explanation'}
                  </button>
                </div>
              )}

              {/* Student Followup Question Input */}
              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Ask a question about your experiment results..."
                  value={tutorQuestion}
                  onChange={(e) => setTutorQuestion(e.target.value)}
                  className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                />
                <button
                  onClick={handleExplainResults}
                  disabled={explaining || !tutorQuestion.trim() || !experimentResult || trials.length === 0}
                  className="px-4 py-2.5 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-black font-bold rounded-xl text-xs"
                >
                  Ask
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column (4 cols): Animated Simulation Bob + Physical Parameters */}
        <div className="lg:col-span-4 space-y-6">
          {/* Animated Canvas / Mini Visualizer */}
          <div className="bg-[#10101c] border border-[#212133] rounded-2xl p-5 space-y-4 shadow-xl text-left">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center gap-2">
                <Atom className="w-4 h-4 text-cyan-400" />
                <span>Interactive Model</span>
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-mono">
                {simPlaying ? (
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    Live 60 FPS
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-amber-400">
                    <Pause className="w-2.5 h-2.5" />
                    Paused
                  </span>
                )}
              </span>
            </div>

            {/* Simulation Controls Bar */}
            <div className="flex items-center justify-between bg-white/[0.03] border border-white/5 p-2 rounded-xl text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (!simPlaying && expDef.terminatesAtEnd && simTime >= simDuration - 1e-4) {
                      setSimTime(0);
                    }
                    setSimPlaying(!simPlaying);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all ${
                    simPlaying
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                  }`}
                  title={simPlaying ? 'Pause Simulation' : 'Resume Simulation'}
                >
                  {simPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  <span>{simPlaying ? 'Pause' : expDef.terminatesAtEnd && simTime >= simDuration - 1e-4 ? 'Replay' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Reset simulation"
                  onClick={() => {
                    setSimTime(0);
                    if (expDef.terminatesAtEnd) {
                      setSimPlaying(false);
                    }
                  }}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors border border-white/5"
                  title="Reset to initial state (t = 0)"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Speed Buttons */}
              <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-lg border border-white/5">
                {[0.5, 1.0, 2.0].map((s) => (
                  <button
                    key={s}
                    onClick={() => setSimSpeed(s)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition-all ${
                      simSpeed === s
                        ? 'bg-cyan-500 text-black shadow-sm'
                        : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Visualizer SVG tailored to expId */}
            <div className="h-64 bg-black/60 border border-white/5 rounded-xl flex items-center justify-center relative overflow-hidden select-none">
              {/* Background Cartesian grid overlay */}
              <div className="absolute inset-0 opacity-[0.07] pointer-events-none" style={{
                backgroundImage: 'linear-gradient(rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.4) 1px, transparent 1px)',
                backgroundSize: '20px 20px'
              }} />

              {/* Experiment 1: Pendulum */}
              {canonicalExpId === 'pendulum' && (() => {
                const effL = Math.max(0.2, config.length);
                const effG = Math.max(0.5, config.gravity);
                const omega = Math.sqrt(effG / effL);
                const theta0Rad = (Math.max(2, config.angleDeg) * Math.PI) / 180;
                const decay = Math.exp(-config.damping * 0.05 * simTime);
                const currentRad = theta0Rad * Math.cos(omega * simTime) * decay;
                const currentDeg = (currentRad * 180) / Math.PI;
                const omegaCurrent = -theta0Rad * omega * Math.sin(omega * simTime) * decay;
                const velocity = effL * omegaCurrent;

                const rodLen = 145;
                const bx = 100 + rodLen * Math.sin(currentRad);
                const by = 25 + rodLen * Math.cos(currentRad);

                const maxDeg = Math.max(2, config.angleDeg);
                const arcRad = (maxDeg * Math.PI) / 180;
                const leftArcX = 100 - rodLen * Math.sin(arcRad);
                const leftArcY = 25 + rodLen * Math.cos(arcRad);
                const rightArcX = 100 + rodLen * Math.sin(arcRad);
                const rightArcY = 25 + rodLen * Math.cos(arcRad);

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240">
                    {/* Fixed ceiling mount */}
                    <rect x="70" y="18" width="60" height="7" fill="#475569" rx="2" />
                    <circle cx="100" cy="25" r="5" fill="#38bdf8" stroke="#ffffff" strokeWidth="1" />

                    {/* Equilibrium vertical dashed line */}
                    <line x1="100" y1="25" x2="100" y2="210" stroke="#334155" strokeDasharray="3 3" />

                    {/* Amplitude arc trajectory guideline */}
                    <path
                      d={`M ${leftArcX} ${leftArcY} A ${rodLen} ${rodLen} 0 0 0 ${rightArcX} ${rightArcY}`}
                      fill="none"
                      stroke="#06b6d4"
                      strokeOpacity="0.25"
                      strokeWidth="1.5"
                      strokeDasharray="2 3"
                    />

                    {/* Swinging Pendulum Rod */}
                    <line
                      x1="100"
                      y1="25"
                      x2={bx}
                      y2={by}
                      stroke="#06b6d4"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />

                    {/* Velocity vector tangent arrow */}
                    {Math.abs(velocity) > 0.05 && (
                      <line
                        x1={bx}
                        y1={by}
                        x2={bx + Math.cos(currentRad) * velocity * 12}
                        y2={by - Math.sin(currentRad) * velocity * 12}
                        stroke="#10b981"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    )}

                    {/* Glowing Bob with mass label */}
                    <g className="cursor-pointer" onClick={() => setSimTime(t => t + 0.5)}>
                      <circle cx={bx} cy={by} r="16" fill="rgba(239, 68, 68, 0.25)" className="animate-ping" style={{ animationDuration: '3s' }} />
                      <circle cx={bx} cy={by} r="14" fill="#ef4444" stroke="#ffffff" strokeWidth="2" filter="drop-shadow(0 0 8px rgba(239,68,68,0.7))" />
                      <text x={bx} y={by + 4} textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold" pointerEvents="none">
                        {config.mass.toFixed(1)}k
                      </text>
                    </g>

                    {/* Angle arc indicator near pivot */}
                    <path
                      d={`M 100 50 A 25 25 0 0 ${currentRad > 0 ? 1 : 0} ${100 + 25 * Math.sin(currentRad)} ${25 + 25 * Math.cos(currentRad)}`}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="1.5"
                    />
                    <text x="100" y="230" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      θ(t) = {currentDeg.toFixed(1)}° • v = {Math.abs(velocity).toFixed(2)} m/s
                    </text>
                  </svg>
                );
              })()}

              {/* Experiment 2: Projectile Motion */}
              {canonicalExpId === 'projectile_motion' && (() => {
                const v0 = Math.max(1, config.velocity);
                const effG = Math.max(0.5, config.gravity);
                const y0 = Math.max(0, config.initialHeight);
                const thetaRad = (Math.min(85, Math.max(5, config.angleDeg)) * Math.PI) / 180;
                const vx0 = v0 * Math.cos(thetaRad);
                const vy0 = v0 * Math.sin(thetaRad);
                const tFlight = (vy0 + Math.sqrt(vy0 * vy0 + 2 * effG * y0)) / effG;
                const range = Math.max(0.5, vx0 * tFlight);
                const maxHeight = Math.max(1.0, y0 + (vy0 * vy0) / (2 * effG));

                const tEval = Math.min(Math.max(0, simTime), tFlight);
                const isFlying = simTime < tFlight;

                const curX = vx0 * tEval;
                const curY = Math.max(0, y0 + vy0 * tEval - 0.5 * effG * tEval * tEval);

                const sx = 25 + (curX / range) * 150;
                const sy = 195 - (curY / (maxHeight * 1.15)) * 140;
                const yStartPx = 195 - (y0 / (maxHeight * 1.15)) * 140;

                const points = [];
                for (let i = 0; i <= 30; i++) {
                  const tSample = (i / 30) * tFlight;
                  const xs = 25 + ((vx0 * tSample) / range) * 150;
                  const ys = 195 - (Math.max(0, y0 + vy0 * tSample - 0.5 * effG * tSample * tSample) / (maxHeight * 1.15)) * 140;
                  points.push(`${i === 0 ? 'M' : 'L'} ${xs.toFixed(1)} ${ys.toFixed(1)}`);
                }

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240">
                    <line x1="15" y1="195" x2="185" y2="195" stroke="#475569" strokeWidth="2" />
                    <circle cx="25" cy={yStartPx} r="7" fill="#38bdf8" />
                    <line x1="25" y1={yStartPx} x2={25 + 16 * Math.cos(thetaRad)} y2={yStartPx - 16 * Math.sin(thetaRad)} stroke="#0284c7" strokeWidth="5" strokeLinecap="round" />
                    <path d={points.join(' ')} fill="none" stroke="#06b6d4" strokeWidth="2" strokeDasharray="3 3" opacity="0.6" />
                    <circle cx={sx} cy={sy} r="9" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" filter="drop-shadow(0 0 6px #f59e0b)" />
                    {!isFlying && (
                      <circle cx="175" cy="195" r="14" fill="none" stroke="#f59e0b" strokeWidth="2" opacity="0.8" />
                    )}
                    <text x="100" y="225" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      x = {curX.toFixed(1)}m • y = {curY.toFixed(1)}m • t = {tEval.toFixed(2)}s
                    </text>
                  </svg>
                );
              })()}

              {/* Experiment 3: Free Fall */}
              {canonicalExpId === 'free_fall' && (() => {
                const ff = stepFreeFallKinematics(config.height, config.gravity, config.mass, simTime);
                const scaleMax = ff.height <= 10 ? 12 : ff.height <= 25 ? 25 : ff.height <= 50 ? 50 : 100;
                const groundY = 195;
                const topY = groundY - (ff.height / scaleMax) * 150;
                const ballRadius = 11;
                const sy = Math.min(groundY - ballRadius, groundY - (ff.y / scaleMax) * 150);

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240" data-testid="free-fall-visualizer">
                    {/* Height Ruler */}
                    <line x1="34" y1={topY} x2="34" y2={groundY} stroke="#475569" strokeWidth="1" />
                    <text x="30" y={topY + 3} textAnchor="end" fill="#38bdf8" fontSize="8" fontFamily="monospace">
                      {ff.height.toFixed(1)}m
                    </text>
                    <text x="30" y={groundY} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
                      0m
                    </text>

                    {/* Dynamic Release Gantry positioned at configured drop height h */}
                    <rect x="74" y={Math.max(8, topY - 14)} width="52" height="12" fill="#475569" rx="3" />
                    <text x="100" y={Math.max(17, topY - 5)} textAnchor="middle" fill="#e2e8f0" fontSize="7.5" fontWeight="bold">
                      DROP h={ff.height.toFixed(1)}m
                    </text>

                    {/* Ground plate */}
                    <rect x="45" y={groundY} width="110" height="8" fill="#334155" rx="2" />
                    <line x1="20" y1={groundY + 8} x2="180" y2={groundY + 8} stroke="#1e293b" strokeWidth="2" />

                    {/* Vertical drop path */}
                    <line x1="100" y1={topY} x2="100" y2={groundY} stroke="#334155" strokeDasharray="3 3" />

                    {/* Downward velocity vector while falling */}
                    {!ff.impacted && ff.vDownward > 0.05 && (
                      <line
                        x1="100"
                        y1={sy}
                        x2="100"
                        y2={Math.min(groundY, sy + Math.min(28, ff.vDownward * 1.4))}
                        stroke="#10b981"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    )}

                    {/* Falling Mass Sphere */}
                    <circle
                      cx="100"
                      cy={sy}
                      r={ballRadius}
                      fill={ff.impacted ? '#f59e0b' : '#ef4444'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                      filter="drop-shadow(0 0 8px rgba(239,68,68,0.7))"
                    />
                    <text x="100" y={sy + 3} textAnchor="middle" fill="#ffffff" fontSize="7.5" fontWeight="bold">
                      {ff.mass.toFixed(1)}k
                    </text>

                    {/* Ground impact ring & marker */}
                    {ff.impacted && (
                      <>
                        <ellipse cx="100" cy={groundY} rx="24" ry="5" fill="#f59e0b" opacity="0.55" />
                        <text x="155" y={groundY - 6} textAnchor="middle" fill="#fbbf24" fontSize="8" fontWeight="bold" fontFamily="monospace">
                          IMPACT
                        </text>
                      </>
                    )}

                    <text x="100" y="225" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="monospace">
                      y={ff.y.toFixed(2)}m • v={ff.vDownward.toFixed(2)} m/s • t={ff.tEval.toFixed(2)}s
                    </text>
                  </svg>
                );
              })()}

              {/* Experiment 4: Uniform Circular Motion */}
              {canonicalExpId === 'circular_motion' && (() => {
                const effR = 55;
                const rMeters = Math.max(0.1, config.radius);
                const vTan = Math.max(0.1, config.speed);
                const omega = vTan / rMeters;
                const angleCur = omega * simTime;
                const bx = 100 + effR * Math.cos(angleCur);
                const by = 110 + effR * Math.sin(angleCur);
                const vx = -Math.sin(angleCur) * 22;
                const vy = Math.cos(angleCur) * 22;

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240">
                    <circle cx="100" cy="110" r={effR} fill="none" stroke="#06b6d4" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.5" />
                    <line x1="100" y1="110" x2={bx} y2={by} stroke="#38bdf8" strokeWidth="2" />
                    <circle cx="100" cy="110" r="5" fill="#e2e8f0" stroke="#0284c7" strokeWidth="2" />
                    <line x1={bx} y1={by} x2={bx + vx} y2={by + vy} stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" />
                    <line x1={bx} y1={by} x2={bx - Math.cos(angleCur) * 18} y2={by - Math.sin(angleCur) * 18} stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
                    <circle cx={bx} cy={by} r="12" fill="#8b5cf6" stroke="#ffffff" strokeWidth="1.5" filter="drop-shadow(0 0 8px #8b5cf6)" />
                    <text x={bx} y={by + 3} textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                      {config.mass.toFixed(1)}k
                    </text>
                    <text x="100" y="225" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      ω = {omega.toFixed(2)} rad/s • v = {vTan.toFixed(2)} m/s
                    </text>
                  </svg>
                );
              })()}

              {/* Experiment 5: Simple Harmonic Motion (Spring-Mass) */}
              {canonicalExpId === 'harmonic_motion' && (() => {
                const k = Math.max(0.1, config.springK);
                const m = Math.max(0.1, config.mass);
                const omega = Math.sqrt(k / m);
                const gamma = config.damping / (2 * m);
                const ampPx = Math.min(44, Math.max(14, config.displacement * 36));
                const dy = ampPx * Math.cos(omega * simTime) * Math.exp(-gamma * simTime);
                const massY = 120 + dy;

                const springTop = 25;
                const springBottom = massY - 14;
                const numCoils = 9;
                const coilStep = (springBottom - springTop) / numCoils;
                const springPoints = [`M 100 ${springTop}`];
                for (let i = 1; i < numCoils; i++) {
                  const cx = i % 2 === 1 ? 115 : 85;
                  const cy = springTop + i * coilStep;
                  springPoints.push(`L ${cx} ${cy.toFixed(1)}`);
                }
                springPoints.push(`L 100 ${springBottom.toFixed(1)}`);

                const xPhys = config.displacement * Math.cos(omega * simTime) * Math.exp(-gamma * simTime);
                const forceN = -k * xPhys;

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240">
                    <rect x="70" y="18" width="60" height="7" fill="#475569" rx="2" />
                    <line x1="40" y1="120" x2="160" y2="120" stroke="#334155" strokeDasharray="3 3" />
                    <text x="165" y="123" fill="#64748b" fontSize="8" fontFamily="monospace">x=0</text>
                    <path d={springPoints.join(' ')} fill="none" stroke="#06b6d4" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="80" y={massY - 14} width="40" height="28" fill="#3b82f6" stroke="#ffffff" strokeWidth="2" rx="4" filter="drop-shadow(0 0 8px rgba(59,130,246,0.6))" />
                    <text x="100" y={massY + 3} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="bold">
                      {config.mass.toFixed(1)} kg
                    </text>
                    <line x1="135" y1="120" x2="135" y2={120 - dy * 0.7} stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
                    <text x="100" y="225" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      x = {xPhys.toFixed(2)}m • F = {forceN.toFixed(1)}N
                    </text>
                  </svg>
                );
              })()}

              {/* Experiment 6: Collision and Linear Momentum */}
              {canonicalExpId === 'collision_momentum' && (() => {
                const cycle = 4.0;
                const tCur = simTime % cycle;
                const pTotal = config.massA * config.velA + config.massB * config.velB;
                let c1x = 40;
                let c2x = 160;
                if (tCur < 1.8) {
                  c1x = 35 + (tCur / 1.8) * 45;
                  c2x = 165 - (tCur / 1.8) * 45;
                } else if (tCur < 2.0) {
                  c1x = 80;
                  c2x = 120;
                } else if (config.collisionType === 'Elastic') {
                  const tReb = (tCur - 2.0) / 2.0;
                  c1x = 80 - tReb * 45;
                  c2x = 120 + tReb * 45;
                } else {
                  c1x = 80;
                  c2x = 116;
                }

                return (
                  <svg className="w-full h-full" viewBox="0 0 200 240">
                    <rect x="20" y="130" width="160" height="8" fill="#334155" rx="3" />
                    <line x1="20" y1="140" x2="180" y2="140" stroke="#1e293b" strokeWidth="2" />
                    <rect x={c1x - 20} y="105" width="36" height="24" fill="#06b6d4" stroke="#ffffff" strokeWidth="1.5" rx="3" />
                    <text x={c1x - 2} y="120" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                      {config.massA.toFixed(1)}k
                    </text>
                    <rect x={c2x - 16} y="105" width="36" height="24" fill="#ec4899" stroke="#ffffff" strokeWidth="1.5" rx="3" />
                    <text x={c2x + 2} y="120" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                      {config.massB.toFixed(1)}k
                    </text>
                    {tCur >= 1.7 && tCur <= 2.1 && (
                      <circle cx="100" cy="117" r="12" fill="#f59e0b" opacity="0.8" className="animate-ping" />
                    )}
                    <text x="100" y="225" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">
                      p₁ + p₂ = {pTotal.toFixed(2)} kg·m/s ({config.collisionType})
                    </text>
                  </svg>
                );
              })()}
            </div>

            {/* Quick Metrics Badge List */}
            <div className="space-y-2 text-xs">
              {expDef.quickBadges(config).map((badge) => (
                <div key={badge.label} className="flex justify-between p-2 bg-white/5 rounded-lg">
                  <span className="text-gray-400">{badge.label}</span>
                  <span className="font-mono text-cyan-300 font-bold">{badge.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

