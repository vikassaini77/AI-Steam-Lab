// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentWorkspace from '../ExperimentWorkspace';
import {
  buildExperimentReportSnapshot,
  buildOfflineHtmlReport,
} from '../../../lib/reportSnapshot';
import { DEFAULT_EXPERIMENT_CONFIG } from '../../../lib/experimentDefinitions';
import { useExperimentSessionStore } from '../../../store/useExperimentSessionStore';

vi.mock('../../../lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:8000',
  getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
}));

vi.mock('../../../lib/notificationStore', () => ({
  pushNotification: vi.fn(),
}));

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('NL-003 Structured Report Snapshot & Provenance Tests', () => {
  it('builds honest single-trial Moon Pendulum snapshot (1.201 s) with null SD/SE and no fake verification', () => {
    const cfg = { ...DEFAULT_EXPERIMENT_CONFIG, length: 1.0, gravity: 1.62, angleDeg: 10.0 };
    const snapshot = buildExperimentReportSnapshot({
      expId: 'pendulum',
      config: cfg,
      trials: [
        {
          id: 't1',
          value: 1.201,
          provenance: 'user_stopwatch',
          recordedAt: '2026-12-01T12:00:00Z',
          configKey: 'pendulum_moon',
        },
      ],
      theoreticalData: { primary_theoretical_value: 4.9365 },
      experimentResult: null,
    });

    expect(snapshot.configuration['Pendulum Length (L)']).toBe('1.00 m');
    expect(snapshot.configuration['Configured Gravity (g)']).toBe('1.62 m/s²');
    expect(snapshot.recorded_trials).toEqual([1.201]);
    expect(snapshot.experimental_statistics.sample_size).toBe(1);
    expect(snapshot.experimental_statistics.experimental_mean).toBeCloseTo(1.201, 4);
    expect(snapshot.experimental_statistics.sample_standard_deviation).toBeNull();
    expect(snapshot.experimental_statistics.standard_error).toBeNull();
    // |1.201 - 4.9365| / 4.9365 * 100 = 75.67%
    expect(snapshot.experimental_statistics.percentage_error).toBeCloseTo(75.67, 1);
    expect(snapshot.verification_status.is_scientifically_verified).toBe(false);
    expect(snapshot.verification_status.is_physically_authenticated).toBe(false);

    const offlineHtml = buildOfflineHtmlReport(snapshot);
    expect(offlineHtml).toContain('Locally Generated Report (Offline Browser Export)');
    expect(offlineHtml).not.toContain('Server Verified');
    expect(offlineHtml).not.toContain('Gravity Verified');
    expect(offlineHtml).not.toContain('Verified (100%)');
  });

  it('builds Free Fall snapshot with Free Fall-specific metrics and zero Pendulum labels', () => {
    const cfg = { ...DEFAULT_EXPERIMENT_CONFIG, height: 5.0, gravity: 9.81, mass: 2.0 };
    const snapshot = buildExperimentReportSnapshot({
      expId: 'free_fall',
      config: cfg,
      trials: [],
      theoreticalData: { primary_theoretical_value: 1.0096 },
      experimentResult: null,
    });

    expect(snapshot.configuration['Drop Height (h)']).toBe('5.00 m');
    expect(snapshot.configuration['Configured Gravity (g)']).toBe('9.81 m/s²');
    expect(snapshot.configuration['Pendulum Length (L)']).toBeUndefined();
    expect(snapshot.theoretical_predictions['Theoretical Time to Impact']).toBe('1.0096 s');
    expect(snapshot.theoretical_predictions['Theoretical Impact Speed v = sqrt(2gh)']).toBe('9.905 m/s');
    expect(snapshot.recorded_trials).toEqual([]);
    expect(snapshot.experimental_statistics.experimental_mean).toBeNull();
  });
});

describe('NL-003 ExperimentWorkspace Export & Cloud/Local Sync Tests', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    localStorage.clear();
    useExperimentSessionStore.getState().resetSession();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('exports consistent Moon Pendulum snapshot before and after clearing trials, and records real sync status', async () => {
    const reportPayloads: Array<Record<string, unknown>> = [];
    let saveStatusCode = 401;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (url.includes('/api/experiments/metadata/pendulum')) {
        return new Response(
          JSON.stringify({
            metadata: {
              id: 'pendulum',
              title: 'Simple Pendulum Harmonic Motion',
              category: 'Mechanics',
              tier: 'Beginner',
              time_estimate: '15 min',
              learning_objectives: ['Verify period'],
              required_materials: ['Stopwatch'],
              instructions: ['Measure'],
              theoretical_model_summary: 'T = 2*pi*sqrt(L/g)',
              governing_equations: ['T = 2pi*sqrt(L/g)'],
              assumptions: ['Small angle'],
              units: {},
            },
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/calculate/pendulum')) {
        const L = Number(body?.parameters?.length ?? 1.0);
        const g = Number(body?.parameters?.gravity ?? 9.81);
        const period = 2 * Math.PI * Math.sqrt(L / g);
        return new Response(
          JSON.stringify({
            experiment_type: 'pendulum',
            primary_metric_name: 'theoretical_period',
            primary_theoretical_value: Number(period.toFixed(4)),
            primary_metric_unit: 's',
            computed_metrics: {},
            governing_formula: 'T = 2*pi*sqrt(L/g)',
            assumptions_applied: ['Small angle'],
            theoretical_series: [],
            units: {},
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/measure/pendulum')) {
        const L = Number(body?.parameters?.length ?? 1.0);
        const g = Number(body?.parameters?.gravity ?? 9.81);
        const tTheo = 2 * Math.PI * Math.sqrt(L / g);
        const vals = (body?.observations || []).map((o: { period_s: number }) => Number(o.period_s));
        const mean = vals[0];
        const pct = Number(((Math.abs(mean - tTheo) / tTheo) * 100).toFixed(2));
        return new Response(
          JSON.stringify({
            experiment_type: 'pendulum',
            measurement_mode: 'manual',
            provenance: 'user_stopwatch',
            parameters: body.parameters,
            theoretical_value: Number(tTheo.toFixed(4)),
            experimental_value: mean,
            primary_metric_name: 'period_seconds',
            primary_metric_unit: 's',
            error_analysis: {
              absolute_error: Math.abs(mean - tTheo),
              percentage_error: pct,
              sample_size: vals.length,
              standard_deviation: null,
              standard_error_of_mean: null,
              confidence_interval_95: null,
              discrepancy_sources: [],
              scientific_verdict: 'Single trial recorded.',
            },
            observation_count: vals.length,
            theoretical_series: [],
            experimental_series: [],
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/generate-report')) {
        reportPayloads.push(body);
        return new Response(
          JSON.stringify({
            status: 'success',
            filename: 'test_report.pdf',
            download_url: '/api/experiments/reports/test_report.pdf',
            format: 'pdf',
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/save')) {
        if (saveStatusCode === 200) {
          return new Response(
            JSON.stringify({ status: 'saved', experiment: { id: 'cloud_exp_123' } }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ detail: 'Not authenticated' }), { status: 401 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={['/dashboard/experiments/pendulum']}>
        <Routes>
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );

    // Configure Moon pendulum (g = 1.62, L = 1.00 m)
    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Moon \(1\.62\)/i }));
    fireEvent.click(screen.getByRole('button', { name: '1.0 m' }));

    // Record 1 stopwatch trial = 1.201 s and compute
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    fireEvent.change(screen.getByLabelText('Manual trial measurement'), {
      target: { value: '1.201' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Add Trial$/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Compute Results & Scientific Error Analysis/i }),
    );

    await waitFor(() => {
      expect(useExperimentSessionStore.getState().experimentResult?.experimental_value).toBeCloseTo(1.201, 3);
    });

    // Export Report PDF with 1 trial
    fireEvent.click(screen.getByRole('button', { name: /Export Report PDF/i }));
    await waitFor(() => expect(reportPayloads.length).toBe(1));
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: /Export Report PDF/i }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    const snap1 = reportPayloads[0].report_snapshot as Record<string, unknown>;
    const stats1 = snap1.experimental_statistics as Record<string, unknown>;
    expect(snap1.recorded_trials).toEqual([1.201]);
    expect(stats1.sample_size).toBe(1);
    expect(stats1.experimental_mean).toBeCloseTo(1.201, 3);
    expect(stats1.standard_error).toBeNull();
    expect(stats1.sample_standard_deviation).toBeNull();

    // Save unauthenticated -> local archive explicitly records unauthenticated_cloud_skipped
    fireEvent.click(screen.getByRole('button', { name: /Save Experiment/i }));
    await waitFor(() => {
      const db = JSON.parse(localStorage.getItem('local_stem_db') || '{}');
      expect(db.experiments?.length).toBe(1);
      expect(db.experiments[0].storage_sync_status.sync_state).toBe('unauthenticated_cloud_skipped');
    });

    // Clear all trials, then export report again -> must NOT carry stale 1.201 trial stats
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    fireEvent.click(screen.getByRole('button', { name: /Clear All/i }));
    fireEvent.click(screen.getByRole('button', { name: /Export Report PDF/i }));
    await waitFor(() => expect(reportPayloads.length).toBe(2));
    const snap2 = reportPayloads[1].report_snapshot as Record<string, unknown>;
    const stats2 = snap2.experimental_statistics as Record<string, unknown>;
    expect(snap2.recorded_trials).toEqual([]);
    expect(stats2.sample_size).toBe(0);
    expect(stats2.experimental_mean).toBeNull();
    expect(stats2.percentage_error).toBeNull();

    // Save authenticated (200 OK) -> local archive explicitly records cloud_synced
    saveStatusCode = 200;
    fireEvent.click(screen.getByRole('button', { name: /Save Experiment|Saved to History/i }));
    await waitFor(() => {
      const db = JSON.parse(localStorage.getItem('local_stem_db') || '{}');
      expect(db.experiments?.length).toBe(2);
      expect(db.experiments[1].storage_sync_status.sync_state).toBe('cloud_synced');
    });
  });
});
