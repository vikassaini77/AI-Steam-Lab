// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentWorkspace from '../ExperimentWorkspace';
import {
  getExperimentDefinition,
  stepFreeFallKinematics,
} from '../../../lib/experimentDefinitions';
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

describe('NL-002 Free Fall Simulation Kinematics Engine', () => {
  it('Case A: h = 5 m, g = 9.81 m/s^2 -> t ≈ 1.010 s, v ≈ 9.905 m/s', () => {
    const start = stepFreeFallKinematics(5, 9.81, 1.0, 0);
    expect(start.y).toBeCloseTo(5.0, 5);
    expect(start.vDownward).toBeCloseTo(0.0, 5);
    expect(start.impacted).toBe(false);
    expect(start.tImpact).toBeCloseTo(1.0096, 3);
    expect(start.vImpact).toBeCloseTo(9.9045, 3);

    // Mid-drop position & speed: y(0.5) = 5 - 0.5*9.81*0.25 = 3.77375 m, v(0.5) = 4.905 m/s
    const mid = stepFreeFallKinematics(5, 9.81, 2.0, 0.5);
    expect(mid.y).toBeCloseTo(3.77375, 4);
    expect(mid.vDownward).toBeCloseTo(4.905, 4);
    expect(mid.pe + mid.ke).toBeCloseTo(2.0 * 9.81 * 5.0, 3);

    // Terminates cleanly at ground impact
    const postImpact = stepFreeFallKinematics(5, 9.81, 1.0, 5.0);
    expect(postImpact.impacted).toBe(true);
    expect(postImpact.y).toBe(0);
    expect(postImpact.tEval).toBeCloseTo(postImpact.tImpact, 6);
    expect(postImpact.vDownward).toBeCloseTo(9.9045, 3);
  });

  it('Case B: h = 10 m, g = 9.81 m/s^2 -> t ≈ 1.428 s, v ≈ 14.007 m/s', () => {
    const st = stepFreeFallKinematics(10, 9.81, 1.0, 10.0);
    expect(st.tImpact).toBeCloseTo(1.4278, 3);
    expect(st.vImpact).toBeCloseTo(14.0071, 3);
    expect(st.y).toBe(0);
    expect(st.impacted).toBe(true);
  });

  it('Case C: Moon g = 1.62 m/s^2, h = 5 m -> t ≈ 2.485 s, v ≈ 4.025 m/s', () => {
    const st = stepFreeFallKinematics(5, 1.62, 1.0, 10.0);
    expect(st.tImpact).toBeCloseTo(2.4845, 3);
    expect(st.vImpact).toBeCloseTo(4.0249, 3);
    expect(st.y).toBe(0);
    expect(st.impacted).toBe(true);
  });
});

describe('NL-002 Free Fall & Cross-Experiment UI Integration', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    useExperimentSessionStore.getState().resetSession();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const installFetchMock = () => {
    const calcCalls: Array<{ expId: string; parameters: Record<string, unknown> }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};

      const metaMatch = url.match(/\/api\/experiments\/metadata\/([^/?]+)/);
      if (metaMatch) {
        const eid = metaMatch[1];
        const def = getExperimentDefinition(eid);
        return new Response(
          JSON.stringify({
            metadata: {
              id: eid,
              title: def.displayTitle,
              category: 'Physics',
              tier: 'Beginner',
              time_estimate: '15 min',
              learning_objectives: ['Verify physics laws accurately'],
              required_materials: ['Virtual apparatus'],
              instructions: ['Configure parameters', 'Measure trials'],
              theoretical_model_summary: `${def.displayTitle} theoretical model`,
              governing_equations: eid === 'free_fall'
                ? ['y(t) = h - ½gt²', 'v(t) = gt', 't = √(2h/g)', 'v = √(2gh)']
                : ['Primary law'],
              assumptions: ['Ideal vacuum'],
              units: {},
            },
          }),
          { status: 200 },
        );
      }

      const calcMatch = url.match(/\/api\/experiments\/calculate\/([^/?]+)/);
      if (calcMatch) {
        const eid = calcMatch[1];
        const def = getExperimentDefinition(eid);
        const params = body?.parameters || {};
        calcCalls.push({ expId: eid, parameters: params });

        let primary = 1.0;
        if (eid === 'free_fall') {
          const h = Number(params.height ?? 10);
          const g = Number(params.gravity ?? 9.81);
          primary = Math.sqrt((2 * h) / g);
        }
        return new Response(
          JSON.stringify({
            experiment_type: eid,
            primary_metric_name: def.measurement.primaryMetricName,
            primary_theoretical_value: Number(primary.toFixed(4)),
            primary_metric_unit: def.measurement.trialUnit.trim(),
            computed_metrics: {},
            governing_formula: 'Analytical model',
            assumptions_applied: ['Ideal'],
            theoretical_series: [
              { time: 0, position: Number(params.height ?? 10), velocity: 0, kinetic_energy: 0, potential_energy: 98.1, total_energy: 98.1 },
              { time: primary, position: 0, velocity: 9.9, kinetic_energy: 98.1, potential_energy: 0, total_energy: 98.1 },
            ],
            units: {},
          }),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, calcCalls };
  };

  const renderExperiment = (routeExpId: string) =>
    render(
      <MemoryRouter initialEntries={[`/dashboard/experiments/${routeExpId}`]}>
        <Routes>
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );

  it('displays Free Fall controls, equations, and visualizer (never Pendulum controls or formulas)', async () => {
    const { calcCalls } = installFetchMock();
    renderExperiment('free_fall');

    // Open Tab 2 (Setup Parameters)
    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));

    expect(screen.getByText('Configure Free Fall Parameters')).toBeTruthy();
    expect(screen.getByLabelText('Drop Height h (m)')).toBeTruthy();
    expect(screen.getByText('Gravitational Acceleration g (m/s²)')).toBeTruthy();
    expect(screen.getByLabelText('Object Mass m (kg)')).toBeTruthy();
    expect(screen.getByText('√(2h/g), √(2gh)')).toBeTruthy();

    // Must NOT contain Pendulum setup controls, metrics, or formulas
    expect(screen.queryByText('Configure Pendulum Parameters')).toBeNull();
    expect(screen.queryByText('String Length L (m)')).toBeNull();
    expect(screen.queryByText('Initial Release Angle θ₀ (degrees)')).toBeNull();
    expect(screen.queryByText('Bob Mass m (kg)')).toBeNull();
    expect(screen.queryByText('Period T₀')).toBeNull();
    expect(screen.queryByText('Frequency f')).toBeNull();
    expect(screen.queryByText('Angular Speed ω')).toBeNull();
    expect(screen.queryByText('2π√(L/g)')).toBeNull();

    // Case B default h=10m, g=9.81 -> t=1.428s, v=14.007 m/s
    await waitFor(() => {
      expect(screen.getByText('1.428s')).toBeTruthy();
      expect(screen.getAllByText('14.007 m/s').length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.getByText('DROP h=10.0m')).toBeTruthy();

    // Case A: Switch height to 5 m at Earth gravity -> t=1.010s, v=9.905 m/s + visualizer moves to 5.0m
    fireEvent.click(screen.getByRole('button', { name: '5 m' }));
    await waitFor(() => {
      expect(screen.getByText('1.010s')).toBeTruthy();
      expect(screen.getAllByText('9.905 m/s').length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText('DROP h=5.0m')).toBeTruthy();
    });
    expect(calcCalls.some((c) => c.expId === 'free_fall' && c.parameters.height === 5)).toBe(true);

    // Case C: Switch gravity to Moon (1.62) at h=5 m -> t=2.485s, v=4.025 m/s
    fireEvent.click(screen.getByRole('button', { name: /Moon \(1\.62\)/i }));
    await waitFor(() => {
      expect(screen.getByText('2.485s')).toBeTruthy();
      expect(screen.getAllByText('4.025 m/s').length).toBeGreaterThanOrEqual(2);
    });

    // Reset simulation restores initial position y = 5.00m, v = 0.00 m/s, t = 0.00s
    fireEvent.click(screen.getByRole('button', { name: /Reset simulation/i }));
    expect(screen.getByText(/y=5\.00m • v=0\.00 m\/s • t=0\.00s/)).toBeTruthy();

    // Check Tab 3 Measurement labels (no Pendulum terminology)
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    expect(screen.getByText(/Recorded Drop-Time Trials/i)).toBeTruthy();
    expect(screen.getByText(/Drop-Timer Stopwatch/i)).toBeTruthy();

    // Check Tab 4 Graphs & Analysis labels
    fireEvent.click(screen.getByRole('button', { name: /4\. Graphs & Analysis/i }));
    const theoCard = screen.getByText('Theoretical Time to Impact').closest('div')!;
    expect(within(theoCard).getByText('2.485s')).toBeTruthy();
    expect(screen.getByText('Theoretical Model: Vertical Position y(t) vs Time (Vacuum Ideal)')).toBeTruthy();
    expect(screen.queryByText('Theoretical Period')).toBeNull();
  });

  it.each([
    ['projectile_motion', 'Configure Projectile Launch Parameters'],
    ['circular_motion', 'Configure Circular Motion Parameters'],
    ['harmonic_motion', 'Configure Spring-Mass Parameters'],
    ['collision_momentum', 'Configure Collision Carts & Velocities'],
  ])('audits %s to ensure zero Pendulum parameter leakage', async (routeExpId, expectedHeading) => {
    installFetchMock();
    renderExperiment(routeExpId);

    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    expect(screen.getByText(expectedHeading)).toBeTruthy();
    expect(screen.queryByText('Configure Pendulum Parameters')).toBeNull();
    expect(screen.queryByText('String Length L (m)')).toBeNull();
    expect(screen.queryByText('Bob Mass m (kg)')).toBeNull();
  });
});
