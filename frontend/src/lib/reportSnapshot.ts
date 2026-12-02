/**
 * Structured Report Snapshot Builder & Provenance Exporter for NeuroLab AI.
 *
 * Ensures every exported PDF/HTML report and archive entry reflects a single
 * consistent snapshot of the current experiment session:
 * - Experiment identity, configuration, measurement provenance, recorded trials,
 *   theoretical predictions, experimental statistics (never fabricated when n < 2),
 *   calculation method, storage/sync status, and verification status/scope.
 */

import {
  CanonicalExperimentId,
  ExperimentConfig,
  getExperimentDefinition,
  stepFreeFallKinematics,
} from './experimentDefinitions';
import {
  computeExperimentalStatistics,
  MeasurementProvenance,
  PROVENANCE_META,
  RecordedTrial,
} from './scientificAnalysis';
import { ExperimentResult, TheoreticalData } from '../store/useExperimentSessionStore';

export type SyncState =
  | 'local_only'
  | 'unauthenticated_cloud_skipped'
  | 'cloud_sync_failed'
  | 'cloud_synced'
  | 'not_persisted';

export interface StorageSyncStatus {
  storage_location:
    | 'local_browser_archive'
    | 'cloud_database'
    | 'local_and_cloud'
    | 'ephemeral_session';
  sync_state: SyncState;
  authenticated: boolean;
  label: string;
}

export interface VerificationStatus {
  status: string;
  label: string;
  scope: string;
  is_scientifically_verified: boolean;
  is_physically_authenticated: boolean;
}

export interface ExperimentReportSnapshot {
  experiment_id: string;
  experiment_type: CanonicalExperimentId | string;
  experiment_title: string;
  student_name: string;
  configuration: Record<string, string | number>;
  measurement_provenance: MeasurementProvenance;
  measurement_source_label: string;
  recorded_trials: number[];
  trial_unit: string;
  theoretical_predictions: Record<string, string | number>;
  experimental_statistics: {
    sample_size: number;
    experimental_mean: number | null;
    sample_standard_deviation: number | null;
    standard_error: number | null;
    percentage_error: number | null;
  };
  simulated_telemetry: Record<string, string | number> | null;
  generated_at: string;
  calculation_method: string;
  report_origin: string;
  storage_sync_status: StorageSyncStatus;
  verification_status: VerificationStatus;
  summary: string;
}

function buildConfigurationMap(expId: CanonicalExperimentId, cfg: ExperimentConfig): Record<string, string> {
  switch (expId) {
    case 'pendulum':
      return {
        'Pendulum Length (L)': `${cfg.length.toFixed(2)} m`,
        'Configured Gravity (g)': `${cfg.gravity.toFixed(2)} m/s²`,
        'Initial Angle (θ₀)': `${cfg.angleDeg.toFixed(1)} deg`,
        'Object Mass (m)': `${cfg.mass.toFixed(2)} kg`,
        'Damping Coefficient (γ)': `${cfg.damping.toFixed(2)} 1/s`,
      };
    case 'free_fall':
      return {
        'Drop Height (h)': `${cfg.height.toFixed(2)} m`,
        'Configured Gravity (g)': `${cfg.gravity.toFixed(2)} m/s²`,
        'Object Mass (m)': `${cfg.mass.toFixed(2)} kg`,
      };
    case 'projectile_motion':
      return {
        'Initial Launch Speed (v₀)': `${cfg.velocity.toFixed(2)} m/s`,
        'Launch Angle (θ₀)': `${cfg.angleDeg.toFixed(1)} deg`,
        'Configured Gravity (g)': `${cfg.gravity.toFixed(2)} m/s²`,
        'Initial Elevation (y₀)': `${cfg.initialHeight.toFixed(2)} m`,
        'Projectile Mass (m)': `${cfg.mass.toFixed(2)} kg`,
      };
    case 'circular_motion':
      return {
        'Orbit Radius (r)': `${cfg.radius.toFixed(2)} m`,
        'Tangential Speed (v)': `${cfg.speed.toFixed(2)} m/s`,
        'Rotating Mass (m)': `${cfg.mass.toFixed(2)} kg`,
      };
    case 'harmonic_motion':
      return {
        'Spring Stiffness (k)': `${cfg.springK.toFixed(1)} N/m`,
        'Attached Mass (m)': `${cfg.mass.toFixed(2)} kg`,
        'Initial Amplitude (A)': `${cfg.displacement.toFixed(2)} m`,
        'Damping Coefficient (b)': `${cfg.damping.toFixed(2)} N·s/m`,
      };
    case 'collision_momentum':
      return {
        'Collision Mode': cfg.collisionType,
        'Cart A Mass (m_A)': `${cfg.massA.toFixed(2)} kg`,
        'Cart A Initial Velocity (v_A)': `${cfg.velA.toFixed(2)} m/s`,
        'Cart B Mass (m_B)': `${cfg.massB.toFixed(2)} kg`,
        'Cart B Initial Velocity (v_B)': `${cfg.velB.toFixed(2)} m/s`,
      };
  }
}

function getCalculationMethodLabel(expId: CanonicalExperimentId, cfg: ExperimentConfig): string {
  switch (expId) {
    case 'pendulum':
      return Math.abs(cfg.angleDeg) > 15
        ? 'Pendulum Period with Finite-Amplitude Borda Correction (T_0 = 2*pi*sqrt(L/g) * (1 + theta^2/16 + ...))'
        : 'Ideal Small-Angle Simple Pendulum Formula (T = 2*pi*sqrt(L/g))';
    case 'free_fall':
      return 'Ideal Vacuum Uniform Gravity Kinematics (y = h - 0.5*g*t^2, t = sqrt(2h/g), v = sqrt(2gh))';
    case 'projectile_motion':
      return 'Ideal 2D Ballistic Trajectory Model Without Drag (R = vx0 * t_flight)';
    case 'circular_motion':
      return 'Uniform Circular Motion Centripetal Kinematics (T = 2*pi*r/v, a_c = v^2/r)';
    case 'harmonic_motion':
      return cfg.damping > 0
        ? 'Underdamped Hooke Law Spring-Mass Model'
        : 'Ideal Hooke Law Simple Harmonic Oscillator (T = 2*pi*sqrt(m/k))';
    case 'collision_momentum':
      return `1D Linear Momentum Conservation (${cfg.collisionType})`;
  }
}

export function buildExperimentReportSnapshot(params: {
  expId: string;
  experimentTitle?: string;
  studentName?: string;
  config: ExperimentConfig;
  trials: RecordedTrial[];
  theoreticalData: TheoreticalData | null;
  experimentResult: ExperimentResult | null;
  storageSyncStatus?: StorageSyncStatus;
  snapshotId?: string;
  summaryNote?: string;
}): ExperimentReportSnapshot {
  const def = getExperimentDefinition(params.expId);
  const canonicalId = def.id;
  const theoPrimary =
    params.theoreticalData?.primary_theoretical_value ??
    def.computeTheoreticalPrimary(params.config);

  const unit = def.measurement.trialUnit.trim();
  const trialValues = params.trials.map((t) => Number(t.value));
  const n = trialValues.length;

  const hasPreset = params.trials.some((t) => t.provenance === 'preset_demo');
  const hasWebcam = params.trials.some((t) => t.provenance === 'webcam_cv');
  const provenance: MeasurementProvenance =
    n === 0
      ? 'theoretical_prediction'
      : hasPreset
        ? 'preset_demo'
        : hasWebcam
          ? 'webcam_cv'
          : 'user_stopwatch';

  // Build consistent experimental stats directly from current trials (or verified matching result)
  let experimentalMean: number | null = null;
  let sampleSd: number | null = null;
  let standardError: number | null = null;
  let percentageError: number | null = null;

  if (n > 0) {
    if (
      params.experimentResult &&
      params.experimentResult.experimental_value !== null &&
      params.experimentResult.error_analysis?.sample_size === n
    ) {
      experimentalMean = params.experimentResult.experimental_value;
      percentageError = params.experimentResult.error_analysis.percentage_error ?? null;
      sampleSd =
        n >= 2 ? (params.experimentResult.error_analysis.standard_deviation ?? null) : null;
      standardError =
        n >= 2 ? (params.experimentResult.error_analysis.standard_error_of_mean ?? null) : null;
    } else {
      const localStats = computeExperimentalStatistics(trialValues, theoPrimary, {
        allowNonPositive: def.measurement.allowNonPositive,
      });
      experimentalMean = localStats.mean !== null ? Number(localStats.mean.toFixed(4)) : null;
      percentageError =
        localStats.percentageError !== null ? Number(localStats.percentageError.toFixed(2)) : null;
      sampleSd =
        localStats.standardDeviation !== null
          ? Number(localStats.standardDeviation.toFixed(4))
          : null;
      standardError =
        localStats.standardError !== null ? Number(localStats.standardError.toFixed(4)) : null;
    }
  }

  const theoreticalPredictions: Record<string, string | number> = {
    [def.measurement.theoreticalMetricLabel]: Number.isFinite(theoPrimary)
      ? `${theoPrimary.toFixed(4)} ${unit}`.trim()
      : 'N/A',
  };

  if (canonicalId === 'free_fall') {
    const ff = stepFreeFallKinematics(
      params.config.height,
      params.config.gravity,
      params.config.mass,
      0,
    );
    theoreticalPredictions['Theoretical Impact Speed v = sqrt(2gh)'] = `${ff.vImpact.toFixed(3)} m/s`;
    theoreticalPredictions['Initial Potential Energy PE_0 = mgh'] = `${(
      params.config.mass *
      params.config.gravity *
      params.config.height
    ).toFixed(2)} J`;
    theoreticalPredictions['Impact Kinetic Energy KE = 0.5*m*v^2'] = `${(
      0.5 *
      params.config.mass *
      ff.vImpact *
      ff.vImpact
    ).toFixed(2)} J`;
  } else if (canonicalId === 'pendulum' && Number.isFinite(theoPrimary) && theoPrimary > 0) {
    theoreticalPredictions['Theoretical Frequency (1/T)'] = `${(1 / theoPrimary).toFixed(4)} Hz`;
  }

  const simulatedTelemetry =
    provenance === 'preset_demo'
      ? {
          Notice:
            'Trial values were loaded from simulated preset demonstration data, not measured from physical instruments.',
        }
      : null;

  let verificationStatus: VerificationStatus;
  if (n === 0) {
    verificationStatus = {
      status: 'unverified_theoretical_only',
      label: 'Theoretical Prediction Only (No Experimental Trials Recorded)',
      scope:
        'Only analytical model equations were evaluated from configured parameters. No physical observations were collected or verified.',
      is_scientifically_verified: false,
      is_physically_authenticated: false,
    };
  } else if (provenance === 'preset_demo') {
    verificationStatus = {
      status: 'simulated_demo_unverified',
      label: 'Simulated Demo Dataset (Not Physical Observations)',
      scope:
        'Summary statistics were computed from pre-populated demonstration samples rather than physical measurements.',
      is_scientifically_verified: false,
      is_physically_authenticated: false,
    };
  } else {
    verificationStatus = {
      status: 'recorded_user_unverified',
      label: 'Computed From User-Recorded Input (Not Independently Verified)',
      scope:
        'Arithmetic mean, error, and theoretical comparison were computed from user-entered/client-captured values. Physical instrument accuracy, local gravity, and laboratory setup were not independently verified.',
      is_scientifically_verified: false,
      is_physically_authenticated: false,
    };
  }

  const storageSyncStatus: StorageSyncStatus = params.storageSyncStatus ?? {
    storage_location: 'ephemeral_session',
    sync_state: 'not_persisted',
    authenticated: false,
    label: 'Active Session Snapshot (Not Saved to Cloud Archive)',
  };

  const defaultSummary =
    params.summaryNote ||
    (n === 0
      ? `Theoretical baseline calculated for ${def.displayTitle}. Zero experimental trials were recorded at report export time, so experimental statistics remain N/A.`
      : `${n} trial(s) (${PROVENANCE_META[provenance].label}) recorded for ${def.displayTitle}. Experimental mean is ${
          experimentalMean !== null ? `${experimentalMean.toFixed(3)} ${unit}`.trim() : 'N/A'
        } compared against theoretical prediction ${theoPrimary.toFixed(3)} ${unit}`.trim() +
        ` (percentage error: ${percentageError !== null ? `${percentageError.toFixed(2)}%` : 'N/A'}).`);

  return {
    experiment_id: params.snapshotId || `${canonicalId}_session_${Date.now()}`,
    experiment_type: canonicalId,
    experiment_title: params.experimentTitle || def.displayTitle,
    student_name: params.studentName || 'NeuroLab Scholar',
    configuration: buildConfigurationMap(canonicalId, params.config),
    measurement_provenance: provenance,
    measurement_source_label: PROVENANCE_META[provenance].label,
    recorded_trials: trialValues,
    trial_unit: unit,
    theoretical_predictions: theoreticalPredictions,
    experimental_statistics: {
      sample_size: n,
      experimental_mean: experimentalMean,
      sample_standard_deviation: sampleSd,
      standard_error: standardError,
      percentage_error: percentageError,
    },
    simulated_telemetry: simulatedTelemetry,
    generated_at: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    calculation_method: getCalculationMethodLabel(canonicalId, params.config),
    report_origin: 'Server-Generated Report',
    storage_sync_status: storageSyncStatus,
    verification_status: verificationStatus,
    summary: defaultSummary,
  };
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildOfflineHtmlReport(snapshot: ExperimentReportSnapshot): string {
  const localSnap: ExperimentReportSnapshot = {
    ...snapshot,
    report_origin: 'Locally Generated Report (Offline Browser Export)',
  };

  const configRows = Object.entries(localSnap.configuration)
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`)
    .join('');

  const theoRows = Object.entries(localSnap.theoretical_predictions)
    .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`)
    .join('');

  const n = localSnap.recorded_trials.length;
  const stats = localSnap.experimental_statistics;
  const trialList =
    n > 0
      ? localSnap.recorded_trials
          .map((t, i) => `#${i + 1}: ${t.toFixed(3)} ${localSnap.trial_unit}`.trim())
          .join(', ')
      : 'None recorded (0 trials)';

  const fmtStat = (v: number | null, suffix = '') =>
    v !== null && Number.isFinite(v) ? `${v.toFixed(4)} ${suffix}`.trim() : 'N/A';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Lab Report: ${esc(localSnap.experiment_title)}</title>
  <style>
    body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; padding: 36px 20px; color: #1e293b; background: #f8fafc; margin: 0; line-height: 1.55; }
    .container { max-width: 820px; margin: 0 auto; background: #fff; padding: 36px; border-radius: 14px; border: 1px solid #e2e8f0; }
    h1 { color: #0891b2; font-size: 22px; margin: 0 0 6px 0; border-bottom: 3px solid #0891b2; padding-bottom: 10px; }
    h2 { color: #0e7490; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; }
    .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; background: #f1f5f9; padding: 14px; border-radius: 10px; margin: 16px 0 22px; font-size: 13px; }
    .meta span { display: block; color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th { background: #0891b2; color: #fff; text-align: left; padding: 8px 12px; font-size: 11px; text-transform: uppercase; }
    td { padding: 8px 12px; border-bottom: 1px solid #e2e8f0; }
    .summary { background: #f0f9ff; border-left: 4px solid #0891b2; padding: 14px 18px; border-radius: 8px; margin-top: 12px; font-size: 13.5px; }
    .footer { margin-top: 28px; font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>NEUROLAB AI — SCIENTIFIC LAB REPORT</h1>
    <div><strong>${esc(localSnap.experiment_title)}</strong></div>
    <div class="meta">
      <div><span>Student / Reporter</span><strong>${esc(localSnap.student_name)}</strong></div>
      <div><span>Generated At</span><strong>${esc(localSnap.generated_at)}</strong></div>
      <div><span>Report Origin</span><strong>${esc(localSnap.report_origin)}</strong></div>
      <div><span>Measurement Source</span><strong>${esc(localSnap.measurement_source_label)}</strong></div>
      <div><span>Calculation Method</span><strong>${esc(localSnap.calculation_method)}</strong></div>
      <div><span>Storage &amp; Cloud Sync</span><strong>${esc(localSnap.storage_sync_status.label)}</strong></div>
      <div style="grid-column: 1 / -1;">
        <span>Verification Status &amp; Actual Scope</span>
        <strong>${esc(localSnap.verification_status.label)}</strong>
        <div style="font-size: 12px; color: #475569; margin-top: 3px;">${esc(localSnap.verification_status.scope)}</div>
      </div>
    </div>
    <h2>Experiment Configuration (Input Parameters)</h2>
    <table><thead><tr><th>Parameter</th><th>Configured Value</th></tr></thead><tbody>${configRows || '<tr><td colspan="2">N/A</td></tr>'}</tbody></table>
    <h2>Theoretical Predictions (Analytical Model)</h2>
    <table><thead><tr><th>Theoretical Quantity</th><th>Predicted Value</th></tr></thead><tbody>${theoRows || '<tr><td colspan="2">N/A</td></tr>'}</tbody></table>
    <h2>Recorded Trials &amp; Experimental Statistics</h2>
    <table>
      <thead><tr><th>Metric / Observation</th><th>Value</th></tr></thead>
      <tbody>
        <tr><td>Measurement Provenance</td><td>${esc(localSnap.measurement_source_label)}</td></tr>
        <tr><td>Recorded Trial Count (n)</td><td>${n}</td></tr>
        <tr><td>Individual Trial Values</td><td>${esc(trialList)}</td></tr>
        <tr><td>Experimental Mean</td><td>${esc(fmtStat(stats.experimental_mean, localSnap.trial_unit))}</td></tr>
        <tr><td>Sample Standard Deviation (n - 1)</td><td>${esc(stats.sample_standard_deviation !== null ? fmtStat(stats.sample_standard_deviation, localSnap.trial_unit) : 'N/A (Requires >= 2 trials)')}</td></tr>
        <tr><td>Standard Error (SD / sqrt(n))</td><td>${esc(stats.standard_error !== null ? fmtStat(stats.standard_error, localSnap.trial_unit) : 'N/A (Requires >= 2 trials)')}</td></tr>
        <tr><td>Percentage Error</td><td>${esc(stats.percentage_error !== null ? `${stats.percentage_error.toFixed(2)}%` : 'N/A')}</td></tr>
      </tbody>
    </table>
    <h2>Scientific Analysis &amp; Summary</h2>
    <div class="summary">${esc(localSnap.summary)}</div>
    <div class="footer">${esc(localSnap.report_origin)} • Generated offline in browser without cloud or instrument verification.</div>
  </div>
</body>
</html>`;
}

export async function triggerReportDownload(
  snapshot: ExperimentReportSnapshot,
  apiHost: string,
  headers: Record<string, string>,
): Promise<{ mode: 'server_pdf' | 'server_html' | 'local_html'; filename: string }> {
  try {
    const response = await fetch(`${apiHost}/api/experiments/generate-report`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        experiment_name: snapshot.experiment_title,
        student_name: snapshot.student_name,
        metrics: {
          ...snapshot.configuration,
          ...snapshot.theoretical_predictions,
          sample_size: snapshot.experimental_statistics.sample_size,
        },
        ai_summary: snapshot.summary,
        format: 'pdf',
        report_snapshot: snapshot,
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const downloadUrl = `${apiHost}${data.download_url}`;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = data.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();

    return {
      mode: data.format === 'pdf' ? 'server_pdf' : 'server_html',
      filename: data.filename,
    };
  } catch {
    const htmlContent = buildOfflineHtmlReport(snapshot);
    const filename = `${snapshot.experiment_title.replace(/\s+/g, '_')}_Local_Report.html`;
    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { mode: 'local_html', filename };
  }
}
