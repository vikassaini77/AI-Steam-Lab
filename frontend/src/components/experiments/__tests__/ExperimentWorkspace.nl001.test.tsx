// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentWorkspace from '../ExperimentWorkspace';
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

describe('ExperimentWorkspace NL-001 Scenarios A & B', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    useExperimentSessionStore.getState().resetSession();
    useExperimentSessionStore.getState().setExperiment('pendulum');
    useExperimentSessionStore.getState().updateConfig({
      length: 1.0,
      gravity: 9.81,
      angleDeg: 10.0,
      mass: 1.0,
      damping: 0.0,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const installFetchMock = (options?: { delayMeasurePromise?: Promise<void> }) => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      if (url.includes('/api/experiments/metadata/pendulum')) {
        return new Response(
          JSON.stringify({
            metadata: {
              id: 'pendulum',
              title: 'Simple Pendulum Harmonic Motion',
              category: 'Classical Mechanics',
              tier: 'Beginner',
              time_estimate: '15 min',
              learning_objectives: ['Measure T vs L and g'],
              required_materials: ['Stopwatch'],
              instructions: ['Set gravity', 'Record trials'],
              theoretical_model_summary: 'T = 2*pi*sqrt(L/g)',
              governing_equations: ['T = 2\\pi\\sqrt{L/g}'],
              assumptions: ['Small angle'],
              units: { period: 's', length: 'm', gravity: 'm/s^2' },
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
            primary_metric_name: 'period_seconds',
            primary_theoretical_value: Number(period.toFixed(4)),
            primary_metric_unit: 's',
            computed_metrics: { period_seconds: Number(period.toFixed(4)) },
            governing_formula: 'T = 2*pi*sqrt(L/g)',
            assumptions_applied: ['Small angle'],
            theoretical_series: [
              { time: 0, value: 0.17, velocity: 0, ke: 0, pe: 0.01, total_energy: 0.01 },
            ],
            units: { period: 's' },
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/measure/pendulum')) {
        if (options?.delayMeasurePromise) {
          await options.delayMeasurePromise;
        }
        const L = Number(body?.parameters?.length ?? 1.0);
        const g = Number(body?.parameters?.gravity ?? 9.81);
        const tTheo = 2 * Math.PI * Math.sqrt(L / g);
        const obs = Array.isArray(body?.observations) ? body.observations : [];
        const vals = obs.map((o: { period_s?: number; period?: number }) =>
          Number(o.period_s ?? o.period),
        );
        const n = vals.length;
        const mean = n > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / n : null;
        const pct =
          mean !== null && Math.abs(tTheo) > 1e-12
            ? Number(((Math.abs(mean - tTheo) / Math.abs(tTheo)) * 100).toFixed(2))
            : null;
        return new Response(
          JSON.stringify({
            experiment_type: 'pendulum',
            measurement_mode: 'manual',
            provenance: body?.provenance || 'user_stopwatch',
            parameters: body?.parameters || { length: L, gravity: g },
            theoretical_value: Number(tTheo.toFixed(4)),
            experimental_value: mean,
            primary_metric_name: 'period_seconds',
            primary_metric_unit: 's',
            error_analysis: {
              absolute_error: mean !== null ? Math.abs(mean - tTheo) : null,
              percentage_error: pct,
              sample_size: n,
              standard_deviation: null,
              standard_error_of_mean: null,
              confidence_interval_95: null,
              discrepancy_sources: [],
              scientific_verdict: n > 0 ? 'Computed from trials.' : 'No trials.',
            },
            observation_count: n,
            theoretical_series: [],
            experimental_series: [],
            units: { period: 's' },
          }),
          { status: 200 },
        );
      }

      if (url.includes('/api/experiments/explain/pendulum')) {
        return new Response(
          JSON.stringify({
            explanation: {
              summary: 'Explanation based on recorded data.',
              what_this_demonstrates: 'SHM',
              why_theoretical_differs: 'Timing error',
              parameter_sensitivity: 'Period scales with sqrt(L/g)',
              graph_explanation: 'Sinusoidal curve',
              scientific_conclusion: 'Consistent with physics.',
            },
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  const renderWorkspace = () =>
    render(
      <MemoryRouter initialEntries={['/dashboard/experiments/pendulum']}>
        <Routes>
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );

  it('Scenario A: Moon pendulum with 0 trials displays theoretical ~4.936s and N/A for all experimental metrics', async () => {
    installFetchMock();
    renderWorkspace();

    // Open Setup Parameters (Tab 2) and select Moon gravity (1.62)
    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Moon \(1\.62\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/4\.93[67]s/)).toBeTruthy();
    });

    // Open Graphs & Analysis (Tab 4)
    fireEvent.click(screen.getByRole('button', { name: /4\. Graphs & Analysis/i }));

    const theoCard = screen.getByText('Theoretical Period').closest('div')!;
    const expCard = screen.getByText('Experimental Period').closest('div')!;
    const seCard = screen.getByText('Standard Error SE').closest('div')!;
    const pctCard = screen.getByText('Percentage Error').closest('div')!;

    expect(within(theoCard).getByText(/4\.93[67]s/)).toBeTruthy();
    expect(within(expCard).getByText('N/A')).toBeTruthy();
    expect(within(expCard).queryByText(/4\.93[67]s/)).toBeNull();
    expect(within(seCard).getByText('N/A')).toBeTruthy();
    expect(within(pctCard).getByText('N/A')).toBeTruthy();
    expect(screen.queryByText('±0.015s')).toBeNull();
    expect(screen.queryByText('0.00%')).toBeNull();
  });

  it('Scenario B: records 0.501s stopwatch trial (~89.85% error, SE N/A), then clears all and resets results to N/A', async () => {
    installFetchMock();
    renderWorkspace();

    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Moon \(1\.62\)/i }));
    await waitFor(() => {
      expect(screen.getByText(/4\.93[67]s/)).toBeTruthy();
    });

    // Go to Record Measurements tab and add 0.501s trial
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    const input = screen.getByLabelText('Manual trial measurement');
    fireEvent.change(input, { target: { value: '0.501' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add Trial$/i }));

    const computeBtn = screen.getByRole('button', {
      name: /Compute Results & Scientific Error Analysis/i,
    }) as HTMLButtonElement;
    expect(computeBtn.disabled).toBe(false);
    fireEvent.click(computeBtn);

    // Wait for Tab 4 auto-navigation and computed values
    await waitFor(() => {
      const expCard = screen.getByText('Experimental Period').closest('div')!;
      expect(within(expCard).getByText('0.501s')).toBeTruthy();
    });

    const pctCard = screen.getByText('Percentage Error').closest('div')!;
    const seCard = screen.getByText('Standard Error SE').closest('div')!;
    expect(within(pctCard).getByText('89.85%')).toBeTruthy();
    expect(within(seCard).getByText('N/A')).toBeTruthy();

    // Clear all measurements in Tab 3 and reopen Tab 4
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    fireEvent.click(screen.getByRole('button', { name: /Clear All/i }));
    fireEvent.click(screen.getByRole('button', { name: /4\. Graphs & Analysis/i }));

    const expCardAfterClear = screen.getByText('Experimental Period').closest('div')!;
    const pctCardAfterClear = screen.getByText('Percentage Error').closest('div')!;
    expect(within(expCardAfterClear).getByText('N/A')).toBeTruthy();
    expect(within(pctCardAfterClear).getByText('N/A')).toBeTruthy();
    expect(screen.queryByText('0.501s')).toBeNull();
    expect(screen.queryByText('89.85%')).toBeNull();
  });

  it('ignores delayed /measure response when user clears trials while request is in flight', async () => {
    let resolveMeasure!: () => void;
    const delayed = new Promise<void>((resolve) => {
      resolveMeasure = resolve;
    });
    installFetchMock({ delayMeasurePromise: delayed });
    renderWorkspace();

    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Moon \(1\.62\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));

    const input = screen.getByLabelText('Manual trial measurement');
    fireEvent.change(input, { target: { value: '0.501' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add Trial$/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Compute Results & Scientific Error Analysis/i }),
    );

    // Clear trials before the slow /measure request resolves
    fireEvent.click(screen.getByRole('button', { name: /Clear All/i }));
    resolveMeasure();
    await new Promise((r) => setTimeout(r, 20));

    fireEvent.click(screen.getByRole('button', { name: /4\. Graphs & Analysis/i }));
    const expCard = screen.getByText('Experimental Period').closest('div')!;
    expect(within(expCard).getByText('N/A')).toBeTruthy();
    expect(useExperimentSessionStore.getState().experimentResult).toBeNull();
  });
});
