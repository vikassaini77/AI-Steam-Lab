import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History,
  Clock,
  Activity,
  Sparkles,
  Download,
  Trash2,
  ChevronDown,
  ChevronUp,
  Brain,
  Cpu,
  Target,
  AlertCircle
} from 'lucide-react';
import { pushNotification } from '../../lib/notificationStore';
import { getApiBaseUrl, getAuthHeaders } from '../../lib/api';
import {
  ExperimentReportSnapshot,
  StorageSyncStatus,
  triggerReportDownload,
} from '../../lib/reportSnapshot';
import {
  normalizeProvenanceKey,
  PROVENANCE_META,
  MeasurementProvenance,
} from '../../lib/scientificAnalysis';
import { getExperimentDefinition } from '../../lib/experimentDefinitions';

interface Experiment {
  id: string;
  name: string;
  date: string;
  experimentType?: string;
  dataSource?: string;
  storageSyncStatus?: StorageSyncStatus;
  reportSnapshot?: ExperimentReportSnapshot;
  metrics: {
    subject?: string;
    tier?: string;
    data_source?: string;
    tracking_method?: string;
    target_color?: string;
    accuracy?: string;
    fps?: string;
    primary_metric_label?: string;
    primary_metric_value?: string;
    theoretical_metric_label?: string;
    theoretical_value?: string;
    primary_config_label?: string;
    velocity_peak?: string;
    displacement_max?: string;
    gravity_configured?: string;
    gravity_verified?: string;
    sync_percentage?: string;
    pe_max?: string;
    ke_max?: string;
    roundtable?: string;
  };
}

const getSyncBadgeMeta = (sync?: StorageSyncStatus) => {
  switch (sync?.sync_state) {
    case 'cloud_synced':
      return {
        label: 'Cloud Synchronized',
        classes: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20',
      };
    case 'unauthenticated_cloud_skipped':
      return {
        label: 'Local Only (Unauthenticated)',
        classes: 'text-amber-300 bg-amber-500/10 border-amber-500/20',
      };
    case 'cloud_sync_failed':
      return {
        label: 'Local Only (Sync Failed)',
        classes: 'text-red-300 bg-red-500/10 border-red-500/20',
      };
    default:
      return {
        label: 'Local Archive Only',
        classes: 'text-slate-300 bg-white/5 border-white/10',
      };
  }
};

const getProvenanceBadgeMeta = (rawSource?: string) => {
  const normalized = normalizeProvenanceKey(rawSource);
  switch (normalized) {
    case 'user_manual':
      return {
        label: 'User Manual Entry',
        classes: 'text-sky-300 bg-sky-500/10 border-sky-500/20',
      };
    case 'user_mixed':
      return {
        label: 'Manual & Stopwatch',
        classes: 'text-teal-300 bg-teal-500/10 border-teal-500/20',
      };
    case 'user_stopwatch':
      return {
        label: 'User Stopwatch Trial',
        classes: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20',
      };
    case 'webcam_cv':
      return {
        label: 'Webcam CV',
        classes: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/20',
      };
    case 'preset_demo':
      return {
        label: 'Preset Demo Data',
        classes: 'text-amber-300 bg-amber-500/10 border-amber-500/20',
      };
    case 'simulated_telemetry':
      return {
        label: 'Simulated Telemetry',
        classes: 'text-violet-300 bg-violet-500/10 border-violet-500/20',
      };
    case 'theoretical_prediction':
    default:
      return {
        label: rawSource ? 'Theoretical Only' : 'Recorded Session',
        classes: 'text-slate-300 bg-white/5 border-white/10',
      };
  }
};

function resolveHistoryTileMetrics(exp: Experiment) {
  const def = getExperimentDefinition(exp.experimentType || 'pendulum');
  const m = exp.metrics || {};
  const snap = exp.reportSnapshot;

  let primaryLabel = m.primary_metric_label || def.measurement.meanMetricLabel;
  let primaryValue = 'N/A';

  if (m.primary_metric_value && m.primary_metric_value !== 'N/A') {
    primaryValue = m.primary_metric_value;
  } else if (snap && snap.experimental_statistics.experimental_mean !== null) {
    primaryLabel = def.measurement.meanMetricLabel;
    primaryValue = `${snap.experimental_statistics.experimental_mean.toFixed(def.measurement.trialDecimals)} ${snap.trial_unit}`.trim();
  } else if (m.velocity_peak && m.velocity_peak !== 'N/A') {
    if (/m\/s/i.test(m.velocity_peak)) {
      primaryLabel = 'Peak Velocity';
      primaryValue = m.velocity_peak;
    } else {
      primaryLabel = def.measurement.meanMetricLabel;
      primaryValue = m.velocity_peak;
    }
  }

  const configLabel = m.primary_config_label || def.measurement.primaryConfigTileLabel;
  const configValue =
    m.displacement_max && m.displacement_max !== 'N/A'
      ? m.displacement_max
      : snap
        ? String(Object.values(snap.configuration || {})[0] ?? 'N/A')
        : 'N/A';

  const gravityValue =
    m.gravity_configured && m.gravity_configured !== 'N/A'
      ? m.gravity_configured
      : m.gravity_verified && m.gravity_verified !== 'N/A'
        ? m.gravity_verified
        : String(snap?.configuration?.['Configured Gravity (g)'] ?? 'N/A');

  const trialsValue = snap
    ? `${snap.experimental_statistics.sample_size} trial(s)`
    : m.sync_percentage || 'N/A';

  const theoLabel = m.theoretical_metric_label || def.measurement.theoreticalMetricLabel;
  const theoValue =
    m.theoretical_value && m.theoretical_value !== 'N/A'
      ? m.theoretical_value
      : snap?.theoretical_predictions
        ? String(snap.theoretical_predictions[def.measurement.theoreticalMetricLabel] ?? 'N/A')
        : 'N/A';

  const peVal =
    m.pe_max && m.pe_max !== 'N/A'
      ? m.pe_max
      : String(snap?.theoretical_predictions?.['Initial Potential Energy PE_0 = mgh'] ?? 'N/A');
  const keVal =
    m.ke_max && m.ke_max !== 'N/A'
      ? m.ke_max
      : String(snap?.theoretical_predictions?.['Impact Kinetic Energy KE = 0.5*m*v^2'] ?? 'N/A');

  return {
    primaryLabel,
    primaryValue,
    configLabel,
    configValue,
    gravityValue,
    trialsValue,
    theoLabel,
    theoValue,
    peVal,
    keVal,
  };
}

export default function LabHistory() {
  const navigate = useNavigate();
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const apiHost = getApiBaseUrl();

  const [fetchError, setFetchError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const fetchHistory = async () => {
    try {
      setLoading(true);
      setFetchError(null);
      setAuthNotice(null);

      // 1. Read locally cached experiments from browser storage
      const localList: Experiment[] = [];
      try {
        const cached = localStorage.getItem('local_stem_db');
        if (cached) {
          const store = JSON.parse(cached);
          if (Array.isArray(store.experiments)) {
            for (const item of store.experiments) {
              if (item && typeof item === 'object') {
                localList.push({
                  id: item.id || `local_${Math.random().toString(36).substr(2, 9)}`,
                  name: item.name || 'Physics Experiment',
                  date: item.date || new Date().toISOString().split('T')[0],
                  experimentType: (item.experimentType || item.experiment_type || item.type || 'pendulum').toLowerCase().trim(),
                  dataSource: item.data_source || item.metrics?.data_source || item.dataSource,
                  storageSyncStatus: item.storage_sync_status || {
                    storage_location: 'local_browser_archive',
                    sync_state: 'local_only',
                    authenticated: false,
                    label: 'Local Browser Archive Only (Not Cloud-Synced)',
                  },
                  reportSnapshot: item.reportSnapshot,
                  metrics: {
                    subject: item.metrics?.subject || 'Physics',
                    tier: item.metrics?.tier || 'Local Archive',
                    data_source: item.data_source || item.metrics?.data_source || item.dataSource,
                    tracking_method: item.metrics?.tracking_method || 'Not Specified',
                    target_color: item.metrics?.target_color || 'N/A',
                    accuracy: item.metrics?.accuracy || 'N/A',
                    fps: item.metrics?.fps || 'N/A',
                    primary_metric_label: item.metrics?.primary_metric_label,
                    primary_metric_value: item.metrics?.primary_metric_value,
                    theoretical_metric_label: item.metrics?.theoretical_metric_label,
                    theoretical_value: item.metrics?.theoretical_value,
                    primary_config_label: item.metrics?.primary_config_label,
                    velocity_peak: item.metrics?.velocity_peak || 'N/A',
                    displacement_max: item.metrics?.displacement_max || 'N/A',
                    gravity_configured: item.metrics?.gravity_configured || item.metrics?.gravity_verified || 'N/A',
                    sync_percentage: item.metrics?.sync_percentage || 'N/A',
                    pe_max: item.metrics?.pe_max || 'N/A',
                    ke_max: item.metrics?.ke_max || 'N/A',
                    roundtable: item.metrics?.roundtable,
                  },
                });
              }
            }
          }
        }
      } catch (localErr) {
        console.warn('Failed reading local experiment database:', localErr);
      }

      // 2. Query cloud server
      let serverMapped: Experiment[] = [];
      let isAuthIssue = false;

      interface RawExperiment {
        id?: string;
        name?: string;
        experiment_type?: string;
        type?: string;
        data_source?: string;
        created_at?: string;
        timestamp?: number;
        provenance?: {
          computation_version?: string;
          source?: string;
          model?: { name?: string };
          fps?: number;
          reproduction_formula?: string;
        };
        model_name?: string;
        calibration?: { target_color?: string };
        metrics?: {
          r_squared?: number;
          data_source?: string;
          tracking_method?: string;
          target_color?: string;
          final_velocity?: number | string;
          velocity_peak?: number | string;
          experimental_value?: number | string;
          theoretical_value?: number | string;
          sample_size?: number;
          recorded_trials?: number[];
          provenance?: string;
          potential_energy?: number | string;
          kinetic_energy?: number | string;
          accuracy?: string;
          fps?: string;
          displacement_max?: string;
          gravity_configured?: string;
          gravity_verified?: string;
          sync_percentage?: string;
          pe_max?: string;
          ke_max?: string;
          roundtable?: string;
        };
        input_data?: {
          height?: number;
          length?: number;
          gravity?: number;
        };
        roundtable?: string;
      }

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`${apiHost}/api/experiments/history`, { headers });
        if (res.ok) {
          const data = await res.json();
          const historyArray = Array.isArray(data) ? data : (data.history || []);

          serverMapped = (historyArray as RawExperiment[]).map((item) => {
            const typeName = (item.experiment_type || item.type || 'Physics Experiment').replace(/_/g, ' ').toUpperCase();
            const dateStr = item.created_at
              ? new Date(item.created_at).toISOString().split('T')[0]
              : item.timestamp
              ? new Date(item.timestamp * 1000).toISOString().split('T')[0]
              : new Date().toISOString().split('T')[0];

            const canonicalExpId = (item.experiment_type || item.type || 'pendulum').toLowerCase().trim();
            const expDef = getExperimentDefinition(canonicalExpId);
            const expNum = item.metrics?.experimental_value !== null && item.metrics?.experimental_value !== undefined
              ? Number(item.metrics.experimental_value)
              : null;
            const theoNum = item.metrics?.theoretical_value !== null && item.metrics?.theoretical_value !== undefined
              ? Number(item.metrics.theoretical_value)
              : null;
            const realVel =
              item.metrics?.final_velocity !== undefined
                ? `${Number(item.metrics.final_velocity).toFixed(2)} m/s`
                : item.metrics?.velocity_peak !== undefined && !Number.isNaN(Number(item.metrics.velocity_peak))
                  ? `${Number(item.metrics.velocity_peak).toFixed(2)} m/s`
                  : 'N/A';

            return {
              id: item.id || `exp_${Math.random().toString(36).substr(2, 9)}`,
              name: item.name || typeName,
              date: dateStr,
              experimentType: canonicalExpId,
              dataSource: item.data_source || item.metrics?.data_source || item.metrics?.provenance || item.provenance?.source,
              storageSyncStatus: {
                storage_location: 'cloud_database',
                sync_state: 'cloud_synced',
                authenticated: true,
                label: 'Synchronized to Cloud Archive',
              },
              metrics: {
                subject: 'Physics',
                tier: item.provenance?.computation_version || 'Analytical Model',
                data_source: item.data_source || item.metrics?.data_source || item.metrics?.provenance || item.provenance?.source,
                tracking_method: item.provenance?.model?.name || item.model_name || item.metrics?.tracking_method || 'Not Specified',
                target_color: item.calibration?.target_color || item.metrics?.target_color || 'N/A',
                accuracy: item.metrics?.r_squared !== undefined ? `${(item.metrics.r_squared * 100).toFixed(1)}%` : (item.metrics?.accuracy || 'N/A'),
                fps: item.provenance?.fps ? `${item.provenance.fps} FPS` : (item.metrics?.fps || 'N/A'),
                primary_metric_label: expDef.measurement.meanMetricLabel,
                primary_metric_value: expNum !== null && Number.isFinite(expNum)
                  ? `${expNum.toFixed(expDef.measurement.trialDecimals)} ${expDef.measurement.trialUnit}`.trim()
                  : undefined,
                theoretical_metric_label: expDef.measurement.theoreticalMetricLabel,
                theoretical_value: theoNum !== null && Number.isFinite(theoNum)
                  ? `${theoNum.toFixed(expDef.measurement.trialDecimals)} ${expDef.measurement.trialUnit}`.trim()
                  : undefined,
                primary_config_label: expDef.measurement.primaryConfigTileLabel,
                velocity_peak: realVel,
                displacement_max: item.input_data?.height !== undefined ? `${item.input_data.height} m` : (item.input_data?.length !== undefined ? `${item.input_data.length} m` : 'N/A'),
                gravity_configured: item.input_data?.gravity !== undefined ? `${item.input_data.gravity} m/s²` : (item.metrics?.gravity_configured || item.metrics?.gravity_verified || 'N/A'),
                sync_percentage:
                  item.metrics?.sample_size !== undefined
                    ? `${item.metrics.sample_size} trial(s)`
                    : (item.metrics?.sync_percentage || 'N/A'),
                pe_max: item.metrics?.potential_energy !== undefined ? `${Number(item.metrics.potential_energy).toFixed(2)} J` : (item.metrics?.pe_max || 'N/A'),
                ke_max: item.metrics?.kinetic_energy !== undefined ? `${Number(item.metrics.kinetic_energy).toFixed(2)} J` : (item.metrics?.ke_max || 'N/A'),
                roundtable: item.roundtable || (item.provenance?.reproduction_formula ? `**Authoritative Kinematics (Theoretical Model)**: Server analytical calculation recorded using formula: ${item.provenance.reproduction_formula}. Not an independent physical instrument verification.` : undefined),
              },
            };
          });
        } else if (res.status === 401) {
          isAuthIssue = true;
          setAuthNotice('Cloud synchronization is unauthenticated. Viewing local laboratory archive.');
        } else {
          setFetchError('Cloud archive temporarily offline. Displaying local observations.');
        }
      } catch (networkErr) {
        console.warn('Could not connect to cloud experiment archive:', networkErr);
        setFetchError('Offline Mode: Cloud synchronization unavailable.');
      }

      // 3. Merge server and local records, deduplicating by id
      const idMap = new Map<string, Experiment>();
      localList.forEach(exp => {
        if (exp.id) idMap.set(exp.id, exp);
      });
      serverMapped.forEach(exp => {
        if (exp.id) idMap.set(exp.id, exp);
      });

      const mergedList = Array.from(idMap.values());
      // Sort newest to oldest
      mergedList.sort((a, b) => {
        const timeB = new Date(b.date).getTime() || 0;
        const timeA = new Date(a.date).getTime() || 0;
        return timeB - timeA;
      });

      setExperiments(mergedList);
      if (isAuthIssue && mergedList.length === 0) {
        setAuthNotice('Sign in to sync your cloud laboratory archive across devices, or launch a live lab session.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDownloadReport = async (exp: Experiment, requestedFormat: 'pdf' | 'html' = 'pdf') => {
    pushNotification(
      requestedFormat === 'pdf'
        ? '⚡ Compiling scientific PDF report...'
        : '📄 Generating offline HTML report...',
      'xp',
    );
    const expMetrics = exp.metrics || {};
    const tiles = resolveHistoryTileMetrics(exp);
    const headers = await getAuthHeaders().catch(() => ({} as Record<string, string>));
    const provKey: MeasurementProvenance = normalizeProvenanceKey(exp.dataSource || expMetrics.data_source);
    const provMeta = PROVENANCE_META[provKey] || PROVENANCE_META.theoretical_prediction;
    const snapshot: ExperimentReportSnapshot = exp.reportSnapshot
      ? {
          ...exp.reportSnapshot,
          storage_sync_status: exp.storageSyncStatus || exp.reportSnapshot.storage_sync_status,
        }
      : {
          experiment_id: exp.id,
          experiment_type: exp.experimentType || 'physics',
          experiment_title: exp.name || 'Physics Experiment',
          student_name: 'NeuroLab Scholar',
          configuration: {
            [tiles.configLabel]: tiles.configValue,
            'Configured Gravity': tiles.gravityValue,
          },
          measurement_provenance: provKey,
          measurement_source_label: provMeta.label,
          recorded_trials: [],
          trial_unit: getExperimentDefinition(exp.experimentType || 'pendulum').measurement.trialUnit.trim() || 's',
          theoretical_predictions: {
            [tiles.theoLabel]: tiles.theoValue,
            ...(tiles.peVal !== 'N/A' ? { 'Max PE': tiles.peVal } : {}),
            ...(tiles.keVal !== 'N/A' ? { 'Max KE': tiles.keVal } : {}),
          },
          experimental_statistics: {
            sample_size: 0,
            experimental_mean: null,
            sample_standard_deviation: null,
            standard_error: null,
            percentage_error: null,
          },
          simulated_telemetry:
            provKey === 'preset_demo' || provKey === 'simulated_telemetry'
              ? {
                  Tracking: expMetrics.tracking_method || 'Simulated',
                  Trials: tiles.trialsValue,
                }
              : null,
          generated_at: new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
          calculation_method: expMetrics.tracking_method || 'Archived Summary Record',
          report_origin: 'Server-Generated Report',
          storage_sync_status: exp.storageSyncStatus || {
            storage_location: 'local_browser_archive',
            sync_state: 'local_only',
            authenticated: false,
            label: 'Local Browser Archive Only (Not Cloud-Synced)',
          },
          verification_status: {
            status: 'archived_unverified',
            label: 'Archived Record Summary (Physical Observations Not Independently Verified)',
            scope: 'Exported from archived telemetry without external physical instrument certification.',
            is_scientifically_verified: false,
            is_physically_authenticated: false,
          },
          summary: expMetrics.roundtable?.replace(/\*\*/g, '') || 'Archived experiment snapshot.',
        };

    const result = await triggerReportDownload(snapshot, apiHost, headers, requestedFormat);
    if (result.mode === 'server_pdf') {
      pushNotification(`Lab Report PDF downloaded successfully! (${result.filename})`, 'badge');
    } else if (result.mode === 'local_pdf') {
      pushNotification(`Offline Lab Report PDF downloaded (${result.filename}).`, 'badge');
    } else {
      pushNotification(`Offline HTML Report downloaded (${result.filename}).`, 'info');
    }
  };

  const handleDelete = async (id: string) => {
    // 1. Remove from local browser cache if present
    try {
      const cached = localStorage.getItem('local_stem_db');
      if (cached) {
        const store = JSON.parse(cached);
        if (Array.isArray(store.experiments)) {
          store.experiments = store.experiments.filter((e: { id: string }) => e.id !== id);
          localStorage.setItem('local_stem_db', JSON.stringify(store));
        }
      }
    } catch (e) {
      console.warn('Could not update local storage on delete:', e);
    }

    // 2. Optimistically remove from state
    setExperiments(prev => prev.filter(e => e.id !== id));

    // 3. Attempt removal from server
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${apiHost}/api/experiments/experiment/${id}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        pushNotification("Experiment record permanently removed from server archive.", "badge");
      } else {
        pushNotification("Experiment record removed from local archive.", "info");
      }
    } catch {
      pushNotification("Experiment record removed from local archive.", "info");
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedId(prev => (prev === id ? null : id));
  };

  // Helper to parse dialogues for multi-agent Roundtable presentation
  const parseRoundtable = (text?: string) => {
    if (typeof text !== 'string' || !text.trim()) return [];
    
    // Split by dialogue lines, e.g. **Professor Nova**: ...
    const lines = text.split('\n\n').filter(Boolean);
    return lines.map(line => {
      let role = 'Professor Nova';
      let avatar = '👩‍🏫';
      let badgeColor = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
      let content = line;

      if (line.includes('**Professor Nova**') || line.includes('Professor Nova')) {
        role = 'Professor Nova';
        avatar = '🧠';
        badgeColor = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20';
        content = line.replace(/^\*\*Professor Nova\*\*:\s*/, '').replace(/^Professor Nova:\s*/, '');
      } else if (line.includes('**Galileo**') || line.includes('Galileo')) {
        role = 'Galileo';
        avatar = '🔭';
        badgeColor = 'bg-amber-500/10 text-amber-400 border-amber-500/20';
        content = line.replace(/^\*\*Galileo\*\*:\s*/, '').replace(/^Galileo:\s*/, '');
      } else if (line.includes('**Dr. Telemetry**') || line.includes('Dr. Telemetry')) {
        role = 'Dr. Telemetry';
        avatar = '🤖';
        badgeColor = 'bg-violet-500/10 text-violet-400 border-violet-500/20';
        content = line.replace(/^\*\*Dr. Telemetry\*\*:\s*/, '').replace(/^Dr. Telemetry:\s*/, '');
      }

      return { role, avatar, badgeColor, content };
    });
  };

  return (
    <div className="p-6 space-y-8 relative z-10 max-w-7xl mx-auto">
      
      {/* Welcome & Overview Header */}
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-gradient-to-r from-cyan-900/20 via-blue-900/10 to-transparent p-6 rounded-2xl border border-cyan-500/20 backdrop-blur-md"
      >
        <div className="flex gap-4 items-center">
          <div className="w-12 h-12 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <History className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-white tracking-wide flex items-center gap-2">
              Lab Observation Archive
            </h1>
            <p className="text-gray-400 text-xs mt-1">
              Browse saved coordinate telemetry, check how objects were tracked, and study ISAAC's Science Roundtable debriefs.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">Archived Runs:</span>
          <span className="px-3 py-1 bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 font-black rounded-lg text-xs">
            {experiments.length} Runs
          </span>
        </div>
      </motion.div>

      {/* Cloud Sync Status Banner (if offline/local) */}
      {(authNotice || fetchError) && experiments.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center justify-between gap-3 px-5 py-3 bg-cyan-950/40 border border-cyan-500/30 rounded-2xl text-xs text-cyan-200 backdrop-blur-md"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>{authNotice || fetchError}</span>
          </div>
          {authNotice && (
            <button
              onClick={() => navigate('/auth')}
              className="px-3 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-bold text-xs rounded-lg transition-colors shrink-0"
            >
              Sign In 🔑
            </button>
          )}
        </motion.div>
      )}

      {/* Loading Sandbox */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center space-y-4">
          <div className="w-12 h-12 border-t-2 border-r-2 border-cyan-400 rounded-full animate-spin" />
          <span className="text-xs text-cyan-400 font-bold uppercase tracking-widest animate-pulse">Syncing Lab Database...</span>
        </div>
      ) : experiments.length === 0 ? (
        /* Beautiful Empty State */
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="p-12 bg-[#12121a]/60 border border-[#22222f] rounded-3xl text-center space-y-6 max-w-2xl mx-auto shadow-2xl relative overflow-hidden"
        >
          <div className="absolute inset-0 bg-scanlines opacity-[0.02]" />
          <div className="w-16 h-16 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-center mx-auto text-gray-400">
            <Sparkles className="w-8 h-8 text-cyan-400 animate-pulse" />
          </div>
          <div className="space-y-2">
            <h3 className="text-lg font-bold text-white">
              No Saved Lab Observations Yet
            </h3>
            <p className="text-xs text-gray-400 leading-relaxed max-w-lg mx-auto">
              {authNotice || "You haven't archived any live or simulated experiment sessions yet! Calibrate your parameters in the interactive simulator or lock a target with your webcam to start building your laboratory portfolio."}
            </p>
          </div>
          <div className="flex justify-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/dashboard/experiments/pendulum')}
              className="px-5 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 rounded-xl text-white font-bold text-xs shadow-lg shadow-cyan-500/20 hover:shadow-cyan-500/35 transition-all flex items-center gap-2"
            >
              <span>🔬</span>
              <span>Launch Interactive Lab</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard/experiments/active')}
              className="px-5 py-2.5 bg-white/10 hover:bg-white/15 rounded-xl text-white font-bold text-xs border border-white/10 transition-all flex items-center gap-2"
            >
              <span>📹</span>
              <span>Launch Live Webcam Lab</span>
            </button>
            <button
              type="button"
              onClick={fetchHistory}
              className="px-4 py-2.5 bg-white/5 hover:bg-white/10 rounded-xl text-gray-400 hover:text-white font-bold text-xs border border-white/5 transition-all flex items-center gap-1.5"
            >
              <span>🔄</span>
              <span>Refresh</span>
            </button>
          </div>
        </motion.div>
      ) : (
        /* Chronological Runs Grid */
        <div className="space-y-6">
          {experiments.map((exp, idx) => {
            const expMetrics = exp.metrics || {};
            const parsedDialogues = parseRoundtable(expMetrics.roundtable);
            const isExpanded = expandedId === exp.id;
            
            // Map subjects & provenance dynamically without fabricated fallbacks
            const subject = expMetrics.subject || "Physics";
            const provenanceBadge = getProvenanceBadgeMeta(exp.dataSource || expMetrics.data_source);
            const syncBadge = getSyncBadgeMeta(exp.storageSyncStatus);
            const trackingMethod = expMetrics.tracking_method || "Not Specified";
            const targetColor = expMetrics.target_color || "N/A";
            const accuracy = expMetrics.accuracy || "N/A";
            const fps = expMetrics.fps || "N/A";
            const tc = String(targetColor).toLowerCase();
            const dotBg = tc === 'red' ? '#ff3366' : tc === 'green' ? '#00ff88' : '#00d4ff';

            return (
              <motion.div
                key={exp.id}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className="bg-[#12121a] border border-[#22222f] hover:border-cyan-500/30 rounded-3xl p-6 shadow-2xl relative overflow-hidden transition-all duration-300"
              >
                <div className="absolute inset-0 bg-scanlines opacity-[0.01] pointer-events-none" />

                {/* Primary Card Layout Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  
                  {/* Left Block: Subject, Title, Date */}
                  <div className="lg:col-span-4 space-y-3">
                    <div className="flex flex-wrap gap-2 items-center">
                      <span className={`px-2.5 py-0.5 text-[9px] font-black rounded border tracking-wider uppercase ${
                        subject === 'Physics'
                          ? 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20'
                          : 'text-purple-400 bg-purple-500/10 border-purple-500/20'
                      }`}>
                        {subject}
                      </span>
                      <span className={`px-2.5 py-0.5 text-[9px] font-black rounded border tracking-wider uppercase ${provenanceBadge.classes}`}>
                        {provenanceBadge.label}
                      </span>
                      <span className={`px-2.5 py-0.5 text-[9px] font-black rounded border tracking-wider uppercase ${syncBadge.classes}`}>
                        {syncBadge.label}
                      </span>
                      <span className="text-[10px] text-gray-500 font-bold flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {exp.date}
                      </span>
                    </div>

                    <h2 className="text-xl font-black text-white tracking-wide">{exp.name}</h2>
                    
                    {/* CV Calibration Details: HOW OBJECT WAS DETECTED */}
                    <div className="p-3 bg-black/35 rounded-2xl border border-white/5 space-y-2">
                      <span className="text-[8px] text-gray-500 uppercase font-black tracking-widest flex items-center gap-1">
                        <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                        Object Detection &amp; Provenance
                      </span>
                      
                      <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-gray-400">
                        <div className="flex items-center gap-1.5">
                          <Target className="w-3 h-3 text-cyan-400" />
                          <span>Method:</span>
                          <span className="text-white font-bold">{trackingMethod}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: dotBg }} />
                          <span>{/trial|sample/i.test(targetColor) ? 'Samples:' : 'Target:'}</span>
                          <span className="text-white font-bold">
                            {targetColor === 'N/A' || /trial|sample/i.test(targetColor)
                              ? targetColor
                              : `${targetColor} bob`}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 col-span-2">
                          <Activity className="w-3 h-3 text-emerald-400" />
                          <span>Accuracy:</span>
                          <span className="text-emerald-400 font-bold">{accuracy}</span>
                          <span className="text-gray-600">{fps === 'N/A' ? '' : `@ ${fps}`}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Middle Block: Experiment-Specific Metrics Grid */}
                  {(() => {
                    const tiles = resolveHistoryTileMetrics(exp);
                    return (
                      <div className="lg:col-span-5 grid grid-cols-3 gap-3">
                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            {tiles.primaryLabel}
                          </span>
                          <h4 className="text-base font-black text-white">{tiles.primaryValue}</h4>
                        </div>

                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            {tiles.configLabel}
                          </span>
                          <h4 className="text-base font-black text-white">{tiles.configValue}</h4>
                        </div>

                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            Configured Gravity
                          </span>
                          <h4 className="text-base font-black text-emerald-400">{tiles.gravityValue}</h4>
                        </div>

                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            Recorded Trials
                          </span>
                          <h4 className="text-base font-black text-purple-400">{tiles.trialsValue}</h4>
                        </div>

                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            {tiles.peVal !== 'N/A' ? 'Max PE' : tiles.theoLabel}
                          </span>
                          <h4 className="text-base font-black text-cyan-400">
                            {tiles.peVal !== 'N/A' ? tiles.peVal : tiles.theoValue}
                          </h4>
                        </div>

                        <div className="p-3.5 bg-black/25 border border-white/5 rounded-2xl text-center space-y-1">
                          <span className="text-[8px] text-gray-500 font-extrabold uppercase tracking-widest block">
                            {tiles.keVal !== 'N/A' ? 'Max KE' : 'Accuracy'}
                          </span>
                          <h4 className="text-base font-black text-purple-400">
                            {tiles.keVal !== 'N/A' ? tiles.keVal : accuracy}
                          </h4>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Right Block: Action Buttons & Expand Toggle */}
                  <div className="lg:col-span-3 flex flex-col justify-center gap-2">
                    <button
                      onClick={() => navigate(`/dashboard/experiments/${exp.experimentType || 'pendulum'}`)}
                      className="w-full py-2 bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-500/30 hover:border-cyan-400 text-cyan-300 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5"
                    >
                      <Activity className="w-4 h-4 text-cyan-400" />
                      Open in Workspace
                    </button>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadReport(exp, 'pdf')}
                        className="flex-1 py-2 bg-white/5 border border-white/10 hover:border-cyan-500/40 hover:bg-cyan-500/5 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-4 h-4 text-cyan-400" />
                        Download Lab PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadReport(exp, 'html')}
                        className="px-3 py-2 bg-white/5 border border-white/10 hover:border-cyan-500/40 text-gray-300 text-xs font-semibold rounded-xl transition-all"
                        title="Download standalone offline HTML report"
                      >
                        HTML
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => toggleExpand(exp.id)}
                        className="flex-1 py-2 bg-cyan-500/10 border border-cyan-500/20 hover:bg-cyan-500/20 hover:border-cyan-400 text-cyan-400 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5"
                      >
                        <Brain className="w-4 h-4" />
                        {isExpanded ? 'Hide Study Center' : 'Study Roundtable'}
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>

                      <button
                        onClick={() => handleDelete(exp.id)}
                        className="px-3 py-2 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 hover:border-red-400 rounded-xl text-red-400 transition-all flex items-center justify-center"
                        title="Delete Run"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                </div>

                {/* Expanded Accordion: Collaborative Science Roundtable Dialogue */}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3 }}
                      className="overflow-hidden mt-6 pt-6 border-t border-white/5"
                    >
                      <div className="bg-black/35 rounded-3xl p-5 border border-white/5 space-y-4">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
                          <h4 className="text-xs font-bold text-white uppercase tracking-wider">ISAAC's Scientific Specialist Roundtable</h4>
                        </div>

                        <div className="space-y-4">
                          {parsedDialogues.map((dlg, dIdx) => (
                            <div key={dIdx} className="flex gap-3 items-start text-xs leading-relaxed">
                              {/* Specialist Avatar */}
                              <div className="w-8 h-8 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-sm shrink-0">
                                {dlg.avatar}
                              </div>
                              <div className="space-y-1">
                                <span className={`px-2 py-0.5 text-[9px] font-black rounded border uppercase tracking-wider ${dlg.badgeColor}`}>
                                  {dlg.role}
                                </span>
                                <p className="text-gray-300 font-medium text-[11px] mt-1 leading-relaxed">
                                  {dlg.content}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
