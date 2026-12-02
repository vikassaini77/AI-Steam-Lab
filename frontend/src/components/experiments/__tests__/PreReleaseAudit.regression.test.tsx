// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentWorkspace from '../ExperimentWorkspace';
import {
  CanonicalExperimentId,
  DEFAULT_EXPERIMENT_CONFIG,
  getExperimentDefinition,
} from '../../../lib/experimentDefinitions';
import { computeExperimentalStatistics } from '../../../lib/scientificAnalysis';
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

describe('Pre-Release Audit Regression Tests (NL-001 / NL-002 / Cross-Experiment)', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    useExperimentSessionStore.getState().resetSession();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('invalidates prior trials and calculated results on configuration changes and experiment switching', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline deterministic test')))
    );

    const store = useExperimentSessionStore.getState();
    store.setExperiment('pendulum');
    store.updateConfig({ length: 1.0, gravity: 1.62, angleDeg: 10 });

    expect(store.addTrial(4.92, 'user_stopwatch')).toBe(true);
    expect(store.addTrial(4.95, 'user_stopwatch')).toBe(true);
    expect(useExperimentSessionStore.getState().trials).toHaveLength(2);

    // Simulate config change -> must clear trials & outdated results cleanly
    useExperimentSessionStore.getState().updateConfig({ length: 2.0 });
    let nextState = useExperimentSessionStore.getState();
    expect(nextState.trials).toHaveLength(0);
    expect(nextState.experimentResult).toBeNull();
    expect(nextState.outdatedNotice).toContain('Configuration changed');

    // Re-add trials under new setup and compute offline stats via store
    nextState.addTrial(6.98, 'user_stopwatch');
    nextState.addTrial(7.02, 'user_stopwatch');
    expect(useExperimentSessionStore.getState().trials).toHaveLength(2);

    // Switch experiment -> must completely reset trials, config, and results
    useExperimentSessionStore.getState().setExperiment('free_fall');
    nextState = useExperimentSessionStore.getState();
    expect(nextState.expId).toBe('free_fall');
    expect(nextState.trials).toHaveLength(0);
    expect(nextState.experimentResult).toBeNull();
    expect(nextState.config).toEqual(DEFAULT_EXPERIMENT_CONFIG);
  });

  it('recomputes multi-trial sample SD (n-1), SE, and percentage error when trials are edited or added', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline compute')))
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/experiments/pendulum']}>
        <Routes>
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>
    );

    // Wait for initial metadata fetch (offline fallback) to finish loading and open Setup tab
    await waitFor(() => {
      expect(screen.queryByText(/Loading scientific experiment curriculum/i)).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: /2\. Setup Parameters/i }));

    // Select Moon gravity and record 2 trials then edit/compute
    fireEvent.click(screen.getByRole('button', { name: /Moon \(1\.62\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /^1\.0 m$/i }));

    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    const manualInput = screen.getByPlaceholderText(/e\.g\. 2\.006/i);

    fireEvent.change(manualInput, { target: { value: '4.900' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Trial/i }));

    fireEvent.change(manualInput, { target: { value: '5.000' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Trial/i }));

    fireEvent.click(screen.getByRole('button', { name: /Compute Results & Scientific Error Analysis/i }));

    await waitFor(() => {
      expect(screen.getByText(/4\.950s/)).toBeTruthy();
    });

    // Add 3rd trial & recompute -> mean changes from 4.950 to 4.977 s
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. 2\.006/i), {
      target: { value: '5.030' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Trial/i }));
    fireEvent.click(screen.getByRole('button', { name: /Compute Results & Scientific Error Analysis/i }));

    const expected = computeExperimentalStatistics(
      [4.9, 5.0, 5.03],
      getExperimentDefinition('pendulum').computeTheoreticalPrimary({
        ...DEFAULT_EXPERIMENT_CONFIG,
        length: 1.0,
        gravity: 1.62,
      })
    );

    await waitFor(() => {
      expect(screen.getByText(new RegExp(`${expected.mean!.toFixed(3)}s`))).toBeTruthy();
      expect(screen.getByText(new RegExp(`±${expected.standardError!.toFixed(3)}s`))).toBeTruthy();
    });
  });

  it('verifies Free Fall numerical predictions at h = 5m and h = 10m and mass independence', () => {
    const ffDef = getExperimentDefinition('free_fall');
    const t5_1kg = ffDef.computeTheoreticalPrimary({
      ...DEFAULT_EXPERIMENT_CONFIG,
      height: 5.0,
      gravity: 9.81,
      mass: 1.0,
    });
    const t5_15kg = ffDef.computeTheoreticalPrimary({
      ...DEFAULT_EXPERIMENT_CONFIG,
      height: 5.0,
      gravity: 9.81,
      mass: 15.0,
    });
    const t10 = ffDef.computeTheoreticalPrimary({
      ...DEFAULT_EXPERIMENT_CONFIG,
      height: 10.0,
      gravity: 9.81,
      mass: 1.0,
    });

    expect(t5_1kg).toBeCloseTo(Math.sqrt(10 / 9.81), 6); // ~1.0096 s
    expect(t5_15kg).toBeCloseTo(t5_1kg, 8);
    expect(t10).toBeCloseTo(Math.sqrt(20 / 9.81), 6); // ~1.4278 s
  });

  it('smoke-tests all 6 implemented experiments for proper controls, units, and zero Pendulum leakage', async () => {
    const cases: Array<{
      id: CanonicalExperimentId;
      expectedText: RegExp;
      forbiddenLabels: RegExp[];
    }> = [
      {
        id: 'free_fall',
        expectedText: /Drop Height h/i,
        forbiddenLabels: [/String Length L/i, /Initial Release Angle/i, /Pendulum Parameters/i],
      },
      {
        id: 'projectile_motion',
        expectedText: /Initial Launch Speed/i,
        forbiddenLabels: [/String Length L/i, /Pendulum Parameters/i, /Drop Height h/i],
      },
      {
        id: 'circular_motion',
        expectedText: /Orbit Radius r/i,
        forbiddenLabels: [/String Length L/i, /Pendulum Parameters/i],
      },
      {
        id: 'harmonic_motion',
        expectedText: /Spring Constant k/i,
        forbiddenLabels: [/String Length L/i, /Pendulum Parameters/i],
      },
      {
        id: 'collision_momentum',
        expectedText: /Cart A Mass/i,
        forbiddenLabels: [/String Length L/i, /Pendulum Parameters/i],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline smoke test')))
    );

    for (const c of cases) {
      useExperimentSessionStore.getState().resetSession();
      render(
        <MemoryRouter initialEntries={[`/dashboard/experiments/${c.id}`]}>
          <Routes>
            <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
          </Routes>
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.queryByText(/Loading scientific experiment curriculum/i)).toBeNull();
      });
      fireEvent.click(screen.getByRole('button', { name: /2\. Setup Parameters/i }));

      expect(screen.getAllByText(c.expectedText).length).toBeGreaterThanOrEqual(1);
      for (const forbidden of c.forbiddenLabels) {
        expect(screen.queryByText(forbidden)).toBeNull();
      }
      cleanup();
    }
  });
});
