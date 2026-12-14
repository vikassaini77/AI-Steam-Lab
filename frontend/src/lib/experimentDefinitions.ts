/**
 * Typed Experiment-Specific Configuration & Physics Definitions for NeuroLab AI.
 *
 * Eliminates Pendulum leakage across experiments by binding each supported
 * experiment to its own parameter schema, setup controls, governing equations,
 * measurement units, graph titles, API serializer, and theoretical kinematics.
 */

export type CanonicalExperimentId =
  | 'pendulum'
  | 'free_fall'
  | 'projectile_motion'
  | 'circular_motion'
  | 'harmonic_motion'
  | 'collision_momentum';

export interface ExperimentConfig {
  // Pendulum & shared gravity/mass/damping
  length: number;
  gravity: number;
  angleDeg: number;
  mass: number;
  damping: number;
  // Free Fall
  height: number;
  // Projectile Motion
  velocity: number;
  initialHeight: number;
  // Circular Motion
  radius: number;
  speed: number;
  // Harmonic Motion (Spring-Mass)
  springK: number;
  displacement: number;
  // Collision & Linear Momentum
  massA: number;
  massB: number;
  velA: number;
  velB: number;
  collisionType: 'Elastic' | 'Inelastic';
}

export const DEFAULT_EXPERIMENT_CONFIG: ExperimentConfig = {
  length: 1.0,
  gravity: 9.81,
  angleDeg: 15.0,
  mass: 1.0,
  damping: 0.0,
  height: 10.0,
  velocity: 20.0,
  initialHeight: 0.0,
  radius: 1.0,
  speed: 5.0,
  springK: 25.0,
  displacement: 0.5,
  massA: 1.0,
  massB: 1.0,
  velA: 3.0,
  velB: -2.0,
  collisionType: 'Elastic',
};

export interface GravityPreset {
  name: string;
  val: number;
}

export const GRAVITY_PRESETS: GravityPreset[] = [
  { name: 'Earth', val: 9.81 },
  { name: 'Moon', val: 1.62 },
  { name: 'Mars', val: 3.72 },
  { name: 'Jupiter', val: 24.79 },
];

export type NumericConfigKey = Exclude<keyof ExperimentConfig, 'collisionType'>;

export interface SliderControlSpec {
  kind: 'slider';
  key: NumericConfigKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  quickPresets?: Array<{ label: string; value: number }>;
  helperText?: (config: ExperimentConfig) => string;
}

export interface GravityControlSpec {
  kind: 'gravity_presets';
  key: 'gravity';
  label: string;
  unit: string;
}

export interface CollisionTypeControlSpec {
  kind: 'collision_type';
  key: 'collisionType';
  label: string;
}

export type ParameterControlSpec =
  | SliderControlSpec
  | GravityControlSpec
  | CollisionTypeControlSpec;

export interface TheoreticalMetricTile {
  label: string;
  value: string;
  accent?: boolean;
}

export interface FreeFallKinematicsState {
  height: number;
  gravity: number;
  mass: number;
  tImpact: number;
  vImpact: number;
  tEval: number;
  y: number;
  vDownward: number;
  pe: number;
  ke: number;
  impacted: boolean;
}

export interface ExperimentDefinition {
  id: CanonicalExperimentId;
  backendId: string;
  displayTitle: string;
  setupTitle: string;
  controls: ParameterControlSpec[];
  terminatesAtEnd: boolean;
  measurement: {
    observationKey: string;
    primaryMetricName: string;
    primaryMetricLabel: string;
    theoreticalMetricLabel: string;
    experimentalMetricLabel: string;
    meanMetricLabel: string;
    primaryConfigTileLabel: string;
    trialUnit: string;
    trialDecimals: number;
    trialsTitle: string;
    stopwatchTitle: string;
    inputLabel: string;
    inputPlaceholder: string;
    allowNonPositive: boolean;
  };
  graphs: {
    positionChartTitle: string;
    positionChartUnits: string;
    positionLineName: string;
    showEnergyChart: boolean;
  };
  quickBadges: (config: ExperimentConfig) => Array<{ label: string; value: string }>;
  serializeApiParams: (config: ExperimentConfig) => Record<string, unknown>;
  computeTheoreticalPrimary: (config: ExperimentConfig) => number;
  computeSummaryTiles: (
    config: ExperimentConfig,
    primaryTheoretical: number,
  ) => TheoreticalMetricTile[];
  buildLocalFallbackSeries: (
    config: ExperimentConfig,
    steps?: number,
  ) => Array<{
    time: number;
    position: number;
    velocity: number;
    kinetic_energy: number;
    potential_energy: number;
    total_energy: number;
  }>;
  getSimulationDuration: (config: ExperimentConfig) => number;
  buildSaveSummaryNote: (
    config: ExperimentConfig,
    theoreticalPrimary: number,
    experimentalValue: number | null,
    sampleSize: number,
    pctErr: number | null,
    provenanceLabel: string,
  ) => {
    primaryDisplacementLabel: string;
    gravityLabel: string;
    roundtable: string;
  };
}

export function normalizeExperimentId(rawId?: string): CanonicalExperimentId {
  const clean = (rawId || 'pendulum').toLowerCase().trim().replace(/[-\s]+/g, '_');
  switch (clean) {
    case 'free_fall':
    case 'freefall':
      return 'free_fall';
    case 'projectile_motion':
    case 'projectile':
      return 'projectile_motion';
    case 'circular_motion':
    case 'circular':
    case 'uniform_circular_motion':
      return 'circular_motion';
    case 'harmonic_motion':
    case 'harmonic':
    case 'shm':
      return 'harmonic_motion';
    case 'collision_momentum':
    case 'collision':
    case 'momentum':
    case 'collision_and_momentum':
      return 'collision_momentum';
    case 'pendulum':
    case 'simple_pendulum':
    default:
      return 'pendulum';
  }
}

export function computePendulumTheoreticalPeriod(
  length: number,
  gravity: number,
  angleDeg = 15,
): number {
  if (!Number.isFinite(length) || !Number.isFinite(gravity) || length <= 0 || gravity <= 0) {
    return NaN;
  }
  const tSmallAngle = 2 * Math.PI * Math.sqrt(length / gravity);
  if (Math.abs(angleDeg) > 15) {
    const thetaRad = (Math.abs(angleDeg) * Math.PI) / 180;
    const finiteFactor = 1 + (1 / 16) * thetaRad ** 2 + (11 / 3072) * thetaRad ** 4;
    return tSmallAngle * finiteFactor;
  }
  return tSmallAngle;
}

/**
 * Pure Free Fall ideal vacuum kinematics from rest:
 * - Position: y(t) = h - 0.5 * g * t^2  (clamped to ground y = 0)
 * - Downward speed: v(t) = g * t        (clamped at tImpact)
 * - Time to impact: t = sqrt(2h / g)
 * - Impact speed: v = sqrt(2gh)
 * - Mechanical energy: PE = mgy, KE = 0.5*m*v^2
 */
export function stepFreeFallKinematics(
  height: number,
  gravity: number,
  mass: number,
  simTime: number,
): FreeFallKinematicsState {
  const h = Math.max(0.01, Number.isFinite(height) ? height : 10.0);
  const g = Math.max(0.1, Number.isFinite(gravity) ? gravity : 9.81);
  const m = Math.max(0.001, Number.isFinite(mass) ? mass : 1.0);
  const tImpact = Math.sqrt((2 * h) / g);
  const vImpact = Math.sqrt(2 * g * h);
  const tClampedInput = Math.max(0, Number.isFinite(simTime) ? simTime : 0);
  const impacted = tClampedInput >= tImpact;
  const tEval = impacted ? tImpact : tClampedInput;
  const y = impacted ? 0 : Math.max(0, h - 0.5 * g * tEval * tEval);
  const vDownward = g * tEval;
  const pe = Math.max(0, m * g * y);
  const ke = 0.5 * m * vDownward * vDownward;
  return {
    height: h,
    gravity: g,
    mass: m,
    tImpact,
    vImpact,
    tEval,
    y,
    vDownward,
    pe,
    ke,
    impacted,
  };
}

export const EXPERIMENT_DEFINITIONS: Record<CanonicalExperimentId, ExperimentDefinition> = {
  pendulum: {
    id: 'pendulum',
    backendId: 'pendulum',
    displayTitle: 'Simple Pendulum Harmonic Motion',
    setupTitle: 'Configure Pendulum Parameters',
    terminatesAtEnd: false,
    controls: [
      {
        kind: 'slider',
        key: 'length',
        label: 'String Length L (m)',
        unit: 'm',
        min: 0.1,
        max: 5.0,
        step: 0.05,
        decimals: 2,
        quickPresets: [
          { label: '0.5 m', value: 0.5 },
          { label: '1.0 m', value: 1.0 },
          { label: '2.0 m', value: 2.0 },
        ],
      },
      {
        kind: 'gravity_presets',
        key: 'gravity',
        label: 'Gravitational Acceleration g (m/s²)',
        unit: 'm/s²',
      },
      {
        kind: 'slider',
        key: 'angleDeg',
        label: 'Initial Release Angle θ₀ (degrees)',
        unit: '°',
        min: 2,
        max: 60,
        step: 1,
        decimals: 1,
        helperText: (c) => (c.angleDeg <= 15 ? 'Small Angle' : 'Non-linear'),
      },
      {
        kind: 'slider',
        key: 'mass',
        label: 'Bob Mass m (kg)',
        unit: 'kg',
        min: 0.1,
        max: 10.0,
        step: 0.1,
        decimals: 2,
        helperText: () => 'Zero effect on period',
      },
      {
        kind: 'slider',
        key: 'damping',
        label: 'Air Resistance / Damping γ (1/s)',
        unit: '1/s',
        min: 0.0,
        max: 1.0,
        step: 0.05,
        decimals: 2,
      },
    ],
    measurement: {
      observationKey: 'period_s',
      primaryMetricName: 'period_seconds',
      primaryMetricLabel: 'Period T₀',
      theoreticalMetricLabel: 'Theoretical Period',
      experimentalMetricLabel: 'Experimental Period',
      meanMetricLabel: 'Mean Period',
      primaryConfigTileLabel: 'Configured Length',
      trialUnit: 's',
      trialDecimals: 3,
      trialsTitle: 'Recorded Period Trials',
      stopwatchTitle: 'Swing Stopwatch',
      inputLabel: 'Or enter observed period directly (seconds > 0)',
      inputPlaceholder: 'e.g. 2.006',
      allowNonPositive: false,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Position vs Time (Displacement in Meters)',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Arc (m)',
      positionLineName: 'Theoretical x(t)',
      showEnergyChart: true,
    },
    quickBadges: (c) => [
      { label: 'Length L', value: `${c.length.toFixed(2)} m` },
      { label: 'Local Gravity g', value: `${c.gravity.toFixed(2)} m/s²` },
      { label: 'Release Angle θ₀', value: `${c.angleDeg}°` },
      { label: 'Mass m', value: `${c.mass.toFixed(1)} kg` },
    ],
    serializeApiParams: (c) => ({
      length: c.length,
      gravity: c.gravity,
      angle_deg: c.angleDeg,
      mass: c.mass,
      damping: c.damping,
    }),
    computeTheoreticalPrimary: (c) => computePendulumTheoreticalPeriod(c.length, c.gravity, c.angleDeg),
    computeSummaryTiles: (c, tPrimary) => [
      { label: 'Period T₀', value: Number.isFinite(tPrimary) ? `${tPrimary.toFixed(3)}s` : 'N/A' },
      {
        label: 'Frequency f',
        value: Number.isFinite(tPrimary) && tPrimary > 0 ? `${(1 / tPrimary).toFixed(3)} Hz` : 'N/A',
      },
      { label: 'Angular Speed ω', value: `${Math.sqrt(c.gravity / Math.max(0.01, c.length)).toFixed(2)} rad/s` },
      { label: 'Formula', value: '2π√(L/g)', accent: true },
    ],
    buildLocalFallbackSeries: (c, steps = 60) => {
      const omega = Math.sqrt(Math.max(0.1, c.gravity) / Math.max(0.01, c.length));
      const period = computePendulumTheoreticalPeriod(c.length, c.gravity, c.angleDeg);
      const dur = Math.max(2, period * 2);
      const theta0 = (c.angleDeg * Math.PI) / 180;
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * dur;
        const theta = theta0 * Math.cos(omega * t);
        const vel = -c.length * theta0 * omega * Math.sin(omega * t);
        const ke = 0.5 * c.mass * vel * vel;
        const pe = c.mass * c.gravity * c.length * (1 - Math.cos(theta));
        return {
          time: Number(t.toFixed(3)),
          position: Number((c.length * theta).toFixed(4)),
          velocity: Number(vel.toFixed(4)),
          kinetic_energy: Number(ke.toFixed(4)),
          potential_energy: Number(pe.toFixed(4)),
          total_energy: Number((ke + pe).toFixed(4)),
        };
      });
    },
    getSimulationDuration: (c) => computePendulumTheoreticalPeriod(c.length, c.gravity, c.angleDeg),
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => ({
      primaryDisplacementLabel: `${c.length} m`,
      gravityLabel: `${c.gravity} m/s²`,
        roundtable:
        exp !== null
          ? `**Professor Nova**: Simple Pendulum configured with length ${c.length} m and gravity ${c.gravity} m/s². Provenance: ${provLabel}.\n\n**Galileo**: Experimental mean period ${exp.toFixed(3)} s recorded across ${n} trial(s) (error: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
          : `**Professor Nova**: Theoretical pendulum baseline computed with length ${c.length} m and gravity ${c.gravity} m/s² (T_theo = ${theo.toFixed(3)} s).\n\n**Galileo**: Zero experimental trials recorded; archived as theoretical prediction only.`,
    }),
  },

  free_fall: {
    id: 'free_fall',
    backendId: 'free_fall',
    displayTitle: 'Gravitational Free Fall Kinematics',
    setupTitle: 'Configure Free Fall Parameters',
    terminatesAtEnd: true,
    controls: [
      {
        kind: 'slider',
        key: 'height',
        label: 'Drop Height h (m)',
        unit: 'm',
        min: 0.5,
        max: 100.0,
        step: 0.5,
        decimals: 2,
        quickPresets: [
          { label: '5 m', value: 5.0 },
          { label: '10 m', value: 10.0 },
          { label: '20 m', value: 20.0 },
          { label: '50 m', value: 50.0 },
        ],
        helperText: (c) => `y₀ = ${c.height.toFixed(1)} m`,
      },
      {
        kind: 'gravity_presets',
        key: 'gravity',
        label: 'Gravitational Acceleration g (m/s²)',
        unit: 'm/s²',
      },
      {
        kind: 'slider',
        key: 'mass',
        label: 'Object Mass m (kg)',
        unit: 'kg',
        min: 0.1,
        max: 20.0,
        step: 0.1,
        decimals: 2,
        helperText: () => 'Affects PE = mgh & KE = ½mv² (zero effect on vacuum fall time)',
      },
    ],
    measurement: {
      observationKey: 'time_of_flight_s',
      primaryMetricName: 'time_of_flight_s',
      primaryMetricLabel: 'Time to Impact t',
      theoreticalMetricLabel: 'Theoretical Time to Impact',
      experimentalMetricLabel: 'Experimental Time to Impact',
      meanMetricLabel: 'Mean Time to Impact',
      primaryConfigTileLabel: 'Drop Height',
      trialUnit: 's',
      trialDecimals: 3,
      trialsTitle: 'Recorded Drop-Time Trials',
      stopwatchTitle: 'Drop-Timer Stopwatch',
      inputLabel: 'Or enter observed time to impact directly (seconds > 0)',
      inputPlaceholder: 'e.g. 1.010',
      allowNonPositive: false,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Vertical Position y(t) vs Time (Vacuum Ideal)',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Height y (m)',
      positionLineName: 'Theoretical y(t) = h − ½gt²',
      showEnergyChart: true,
    },
    quickBadges: (c) => {
      const ff = stepFreeFallKinematics(c.height, c.gravity, c.mass, 0);
      return [
        { label: 'Drop Height h', value: `${c.height.toFixed(2)} m` },
        { label: 'Local Gravity g', value: `${c.gravity.toFixed(2)} m/s²` },
        { label: 'Theoretical Impact t', value: `${ff.tImpact.toFixed(3)} s` },
        { label: 'Impact Speed v', value: `${ff.vImpact.toFixed(3)} m/s` },
        { label: 'Object Mass m', value: `${c.mass.toFixed(2)} kg` },
      ];
    },
    serializeApiParams: (c) => ({
      height: c.height,
      gravity: c.gravity,
      mass: c.mass,
    }),
    computeTheoreticalPrimary: (c) => Math.sqrt((2 * Math.max(0.01, c.height)) / Math.max(0.1, c.gravity)),
    computeSummaryTiles: (c, tImpact) => {
      const vImpact = Math.sqrt(2 * Math.max(0.1, c.gravity) * Math.max(0.01, c.height));
      const initialPE = c.mass * Math.max(0.1, c.gravity) * Math.max(0.01, c.height);
      return [
        { label: 'Time to Impact t', value: Number.isFinite(tImpact) ? `${tImpact.toFixed(3)}s` : 'N/A' },
        { label: 'Impact Speed v', value: `${vImpact.toFixed(3)} m/s` },
        { label: 'PE₀ / KE_impact', value: `${initialPE.toFixed(2)} J` },
        { label: 'Equations', value: '√(2h/g), √(2gh)', accent: true },
      ];
    },
    buildLocalFallbackSeries: (c, steps = 80) => {
      const ff0 = stepFreeFallKinematics(c.height, c.gravity, c.mass, 0);
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * ff0.tImpact;
        const st = stepFreeFallKinematics(c.height, c.gravity, c.mass, t);
        return {
          time: Number(t.toFixed(4)),
          position: Number(st.y.toFixed(4)),
          velocity: Number(st.vDownward.toFixed(4)),
          kinetic_energy: Number(st.ke.toFixed(4)),
          potential_energy: Number(st.pe.toFixed(4)),
          total_energy: Number((st.pe + st.ke).toFixed(4)),
        };
      });
    },
    getSimulationDuration: (c) => Math.sqrt((2 * Math.max(0.01, c.height)) / Math.max(0.1, c.gravity)),
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => {
      const vImp = Math.sqrt(2 * c.gravity * c.height);
      return {
        primaryDisplacementLabel: `${c.height} m`,
        gravityLabel: `${c.gravity} m/s²`,
        roundtable:
          exp !== null
            ? `**Professor Nova**: Free Fall configured at drop height ${c.height} m and gravity ${c.gravity} m/s² (ideal v_impact = ${vImp.toFixed(3)} m/s). Provenance: ${provLabel}.\n\n**Galileo**: Experimental mean drop time ${exp.toFixed(3)} s recorded across ${n} trial(s) (error vs ideal ${theo.toFixed(3)} s: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
            : `**Professor Nova**: Theoretical ideal Free Fall prediction computed for drop height ${c.height} m and gravity ${c.gravity} m/s² (t_impact = ${theo.toFixed(3)} s, v_impact = ${vImp.toFixed(3)} m/s).\n\n**Galileo**: Zero experimental trials recorded; archived as theoretical prediction only.`,
      };
    },
  },

  projectile_motion: {
    id: 'projectile_motion',
    backendId: 'projectile_motion',
    displayTitle: '2D Projectile Motion Analysis',
    setupTitle: 'Configure Projectile Launch Parameters',
    terminatesAtEnd: true,
    controls: [
      {
        kind: 'slider',
        key: 'velocity',
        label: 'Initial Launch Speed v₀ (m/s)',
        unit: 'm/s',
        min: 1.0,
        max: 100.0,
        step: 1.0,
        decimals: 1,
      },
      {
        kind: 'slider',
        key: 'angleDeg',
        label: 'Launch Angle θ₀ (degrees)',
        unit: '°',
        min: 5,
        max: 85,
        step: 1,
        decimals: 1,
      },
      {
        kind: 'gravity_presets',
        key: 'gravity',
        label: 'Gravitational Acceleration g (m/s²)',
        unit: 'm/s²',
      },
      {
        kind: 'slider',
        key: 'initialHeight',
        label: 'Initial Launch Height y₀ (m)',
        unit: 'm',
        min: 0.0,
        max: 50.0,
        step: 0.5,
        decimals: 1,
      },
      {
        kind: 'slider',
        key: 'mass',
        label: 'Projectile Mass m (kg)',
        unit: 'kg',
        min: 0.1,
        max: 20.0,
        step: 0.1,
        decimals: 2,
      },
    ],
    measurement: {
      observationKey: 'range_meters',
      primaryMetricName: 'range_meters',
      primaryMetricLabel: 'Horizontal Range R',
      theoreticalMetricLabel: 'Theoretical Range',
      experimentalMetricLabel: 'Experimental Range',
      meanMetricLabel: 'Mean Range',
      primaryConfigTileLabel: 'Launch Speed',
      trialUnit: 'm',
      trialDecimals: 3,
      trialsTitle: 'Recorded Range Trials',
      stopwatchTitle: 'Measurement Entry',
      inputLabel: 'Enter observed horizontal landing range (meters > 0)',
      inputPlaceholder: 'e.g. 40.77',
      allowNonPositive: false,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Vertical Height y(t) vs Time',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Elevation (m)',
      positionLineName: 'Theoretical y(t)',
      showEnergyChart: true,
    },
    quickBadges: (c) => [
      { label: 'Launch Speed v₀', value: `${c.velocity.toFixed(1)} m/s` },
      { label: 'Launch Angle θ₀', value: `${c.angleDeg.toFixed(1)}°` },
      { label: 'Local Gravity g', value: `${c.gravity.toFixed(2)} m/s²` },
      { label: 'Elevation y₀', value: `${c.initialHeight.toFixed(1)} m` },
    ],
    serializeApiParams: (c) => ({
      velocity: c.velocity,
      angle_deg: c.angleDeg,
      gravity: c.gravity,
      initial_height: c.initialHeight,
      mass: c.mass,
    }),
    computeTheoreticalPrimary: (c) => {
      const th = (c.angleDeg * Math.PI) / 180;
      const vx0 = c.velocity * Math.cos(th);
      const vy0 = c.velocity * Math.sin(th);
      const g = Math.max(0.1, c.gravity);
      const tFlight = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * Math.max(0, c.initialHeight))) / g;
      return vx0 * tFlight;
    },
    computeSummaryTiles: (c, range) => {
      const th = (c.angleDeg * Math.PI) / 180;
      const vy0 = c.velocity * Math.sin(th);
      const g = Math.max(0.1, c.gravity);
      const tFlight = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * Math.max(0, c.initialHeight))) / g;
      const hMax = Math.max(0, c.initialHeight) + (vy0 * vy0) / (2 * g);
      return [
        { label: 'Horizontal Range R', value: `${range.toFixed(2)} m` },
        { label: 'Flight Time t', value: `${tFlight.toFixed(3)} s` },
        { label: 'Peak Height H', value: `${hMax.toFixed(2)} m` },
        { label: 'Formula', value: 'v₀²sin(2θ)/g', accent: true },
      ];
    },
    buildLocalFallbackSeries: (c, steps = 60) => {
      const th = (c.angleDeg * Math.PI) / 180;
      const vx0 = c.velocity * Math.cos(th);
      const vy0 = c.velocity * Math.sin(th);
      const g = Math.max(0.1, c.gravity);
      const y0 = Math.max(0, c.initialHeight);
      const tFlight = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * y0)) / g;
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * tFlight;
        const y = Math.max(0, y0 + vy0 * t - 0.5 * g * t * t);
        const vy = vy0 - g * t;
        const speed = Math.sqrt(vx0 * vx0 + vy * vy);
        const ke = 0.5 * c.mass * speed * speed;
        const pe = c.mass * g * y;
        return {
          time: Number(t.toFixed(3)),
          position: Number(y.toFixed(4)),
          velocity: Number(speed.toFixed(4)),
          kinetic_energy: Number(ke.toFixed(4)),
          potential_energy: Number(pe.toFixed(4)),
          total_energy: Number((ke + pe).toFixed(4)),
        };
      });
    },
    getSimulationDuration: (c) => {
      const th = (c.angleDeg * Math.PI) / 180;
      const vy0 = c.velocity * Math.sin(th);
      const g = Math.max(0.1, c.gravity);
      return (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * Math.max(0, c.initialHeight))) / g;
    },
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => ({
      primaryDisplacementLabel: `${theo.toFixed(2)} m`,
      gravityLabel: `${c.gravity} m/s²`,
      roundtable:
        exp !== null
          ? `**Professor Nova**: Projectile motion analyzed at v₀ = ${c.velocity} m/s, θ₀ = ${c.angleDeg}°, g = ${c.gravity} m/s². Provenance: ${provLabel}.\n\n**Galileo**: Mean observed range ${exp.toFixed(2)} m across ${n} trial(s) (error: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
          : `**Professor Nova**: Theoretical projectile range computed (${theo.toFixed(2)} m) at v₀ = ${c.velocity} m/s, θ₀ = ${c.angleDeg}°. Zero trials recorded.`,
    }),
  },

  circular_motion: {
    id: 'circular_motion',
    backendId: 'circular_motion',
    displayTitle: 'Uniform Circular Motion & Centripetal Acceleration',
    setupTitle: 'Configure Circular Motion Parameters',
    terminatesAtEnd: false,
    controls: [
      {
        kind: 'slider',
        key: 'radius',
        label: 'Orbit Radius r (m)',
        unit: 'm',
        min: 0.2,
        max: 10.0,
        step: 0.1,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'speed',
        label: 'Tangential Speed v (m/s)',
        unit: 'm/s',
        min: 0.5,
        max: 50.0,
        step: 0.5,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'mass',
        label: 'Rotating Mass m (kg)',
        unit: 'kg',
        min: 0.1,
        max: 20.0,
        step: 0.1,
        decimals: 2,
      },
    ],
    measurement: {
      observationKey: 'period_s',
      primaryMetricName: 'period_s',
      primaryMetricLabel: 'Orbital Period T',
      theoreticalMetricLabel: 'Theoretical Period',
      experimentalMetricLabel: 'Experimental Period',
      meanMetricLabel: 'Mean Orbital Period',
      primaryConfigTileLabel: 'Orbit Radius',
      trialUnit: 's',
      trialDecimals: 3,
      trialsTitle: 'Recorded Revolution Period Trials',
      stopwatchTitle: 'Revolution Stopwatch',
      inputLabel: 'Or enter observed revolution period directly (seconds > 0)',
      inputPlaceholder: 'e.g. 1.257',
      allowNonPositive: false,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Horizontal Projection x(t) = r·cos(ωt)',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Position (m)',
      positionLineName: 'Theoretical x(t)',
      showEnergyChart: false,
    },
    quickBadges: (c) => {
      const ac = (c.speed * c.speed) / Math.max(0.01, c.radius);
      const fc = c.mass * ac;
      return [
        { label: 'Orbit Radius r', value: `${c.radius.toFixed(2)} m` },
        { label: 'Tangential Speed v', value: `${c.speed.toFixed(2)} m/s` },
        { label: 'Centripetal a_c', value: `${ac.toFixed(2)} m/s²` },
        { label: 'Centripetal F_c', value: `${fc.toFixed(2)} N` },
      ];
    },
    serializeApiParams: (c) => ({
      radius: c.radius,
      speed: c.speed,
      mass: c.mass,
    }),
    computeTheoreticalPrimary: (c) => (2 * Math.PI * Math.max(0.01, c.radius)) / Math.max(0.01, c.speed),
    computeSummaryTiles: (c, period) => {
      const r = Math.max(0.01, c.radius);
      const v = Math.max(0.01, c.speed);
      const omega = v / r;
      const ac = (v * v) / r;
      return [
        { label: 'Orbital Period T', value: `${period.toFixed(3)}s` },
        { label: 'Angular Speed ω', value: `${omega.toFixed(2)} rad/s` },
        { label: 'Centripetal a_c', value: `${ac.toFixed(2)} m/s²` },
        { label: 'Formula', value: 'T = 2πr / v', accent: true },
      ];
    },
    buildLocalFallbackSeries: (c, steps = 60) => {
      const r = Math.max(0.01, c.radius);
      const v = Math.max(0.01, c.speed);
      const omega = v / r;
      const period = (2 * Math.PI * r) / v;
      const dur = Math.max(2, period * 2);
      const ke = 0.5 * c.mass * v * v;
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * dur;
        return {
          time: Number(t.toFixed(3)),
          position: Number((r * Math.cos(omega * t)).toFixed(4)),
          velocity: Number((-v * Math.sin(omega * t)).toFixed(4)),
          kinetic_energy: Number(ke.toFixed(4)),
          potential_energy: 0,
          total_energy: Number(ke.toFixed(4)),
        };
      });
    },
    getSimulationDuration: (c) => (2 * Math.PI * Math.max(0.01, c.radius)) / Math.max(0.01, c.speed),
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => ({
      primaryDisplacementLabel: `${c.radius} m`,
      gravityLabel: 'N/A (Centripetal)',
      roundtable:
        exp !== null
          ? `**Professor Nova**: Uniform circular motion configured with r = ${c.radius} m, v = ${c.speed} m/s. Provenance: ${provLabel}.\n\n**Galileo**: Experimental mean period ${exp.toFixed(3)} s recorded across ${n} trial(s) (error: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
          : `**Professor Nova**: Theoretical circular period computed (T = ${theo.toFixed(3)} s) for r = ${c.radius} m, v = ${c.speed} m/s. Zero trials recorded.`,
    }),
  },

  harmonic_motion: {
    id: 'harmonic_motion',
    backendId: 'harmonic_motion',
    displayTitle: 'Simple Harmonic Motion & Spring Oscillation',
    setupTitle: 'Configure Spring-Mass Parameters',
    terminatesAtEnd: false,
    controls: [
      {
        kind: 'slider',
        key: 'springK',
        label: 'Spring Constant k (N/m)',
        unit: 'N/m',
        min: 1.0,
        max: 200.0,
        step: 1.0,
        decimals: 1,
      },
      {
        kind: 'slider',
        key: 'mass',
        label: 'Attached Mass m (kg)',
        unit: 'kg',
        min: 0.1,
        max: 20.0,
        step: 0.1,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'displacement',
        label: 'Initial Amplitude A (m)',
        unit: 'm',
        min: 0.05,
        max: 3.0,
        step: 0.05,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'damping',
        label: 'Damping Coefficient b (N·s/m)',
        unit: 'N·s/m',
        min: 0.0,
        max: 5.0,
        step: 0.1,
        decimals: 2,
      },
    ],
    measurement: {
      observationKey: 'period_s',
      primaryMetricName: 'period_s',
      primaryMetricLabel: 'Period T₀',
      theoreticalMetricLabel: 'Theoretical Period',
      experimentalMetricLabel: 'Experimental Period',
      meanMetricLabel: 'Mean Period',
      primaryConfigTileLabel: 'Amplitude',
      trialUnit: 's',
      trialDecimals: 3,
      trialsTitle: 'Recorded Oscillation Period Trials',
      stopwatchTitle: 'Oscillation Stopwatch',
      inputLabel: 'Or enter observed oscillation period directly (seconds > 0)',
      inputPlaceholder: 'e.g. 1.257',
      allowNonPositive: false,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Spring Displacement x(t) vs Time',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Displacement (m)',
      positionLineName: 'Theoretical x(t)',
      showEnergyChart: true,
    },
    quickBadges: (c) => {
      const omega = Math.sqrt(Math.max(0.01, c.springK) / Math.max(0.001, c.mass));
      return [
        { label: 'Spring Stiffness k', value: `${c.springK.toFixed(1)} N/m` },
        { label: 'Mass m', value: `${c.mass.toFixed(2)} kg` },
        { label: 'Amplitude A', value: `${c.displacement.toFixed(2)} m` },
        { label: 'Natural ω₀', value: `${omega.toFixed(2)} rad/s` },
      ];
    },
    serializeApiParams: (c) => ({
      spring_k: c.springK,
      mass: c.mass,
      displacement: c.displacement,
      damping: c.damping,
    }),
    computeTheoreticalPrimary: (c) => {
      const k = Math.max(0.01, c.springK);
      const m = Math.max(0.001, c.mass);
      const omega0 = Math.sqrt(k / m);
      const gamma = c.damping / (2 * m);
      if (gamma > 0 && omega0 > gamma) {
        return (2 * Math.PI) / Math.sqrt(omega0 * omega0 - gamma * gamma);
      }
      return 2 * Math.PI * Math.sqrt(m / k);
    },
    computeSummaryTiles: (c, period) => {
      const omega0 = Math.sqrt(Math.max(0.01, c.springK) / Math.max(0.001, c.mass));
      return [
        { label: 'Period T₀', value: `${period.toFixed(3)}s` },
        { label: 'Frequency f', value: period > 0 ? `${(1 / period).toFixed(3)} Hz` : 'N/A' },
        { label: 'Angular ω₀', value: `${omega0.toFixed(2)} rad/s` },
        { label: 'Formula', value: '2π√(m/k)', accent: true },
      ];
    },
    buildLocalFallbackSeries: (c, steps = 60) => {
      const k = Math.max(0.01, c.springK);
      const m = Math.max(0.001, c.mass);
      const A = c.displacement;
      const omega0 = Math.sqrt(k / m);
      const period = 2 * Math.PI * Math.sqrt(m / k);
      const dur = Math.max(3, period * 2.5);
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * dur;
        const x = A * Math.cos(omega0 * t);
        const v = -A * omega0 * Math.sin(omega0 * t);
        const pe = 0.5 * k * x * x;
        const ke = 0.5 * m * v * v;
        return {
          time: Number(t.toFixed(3)),
          position: Number(x.toFixed(4)),
          velocity: Number(v.toFixed(4)),
          kinetic_energy: Number(ke.toFixed(4)),
          potential_energy: Number(pe.toFixed(4)),
          total_energy: Number((ke + pe).toFixed(4)),
        };
      });
    },
    getSimulationDuration: (c) => 2 * Math.PI * Math.sqrt(Math.max(0.001, c.mass) / Math.max(0.01, c.springK)),
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => ({
      primaryDisplacementLabel: `${c.displacement} m`,
      gravityLabel: 'N/A (Hooke SHM)',
      roundtable:
        exp !== null
          ? `**Professor Nova**: Spring-mass harmonic system configured with k = ${c.springK} N/m, m = ${c.mass} kg. Provenance: ${provLabel}.\n\n**Galileo**: Experimental mean period ${exp.toFixed(3)} s recorded across ${n} trial(s) (error: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
          : `**Professor Nova**: Theoretical spring oscillation period computed (T = ${theo.toFixed(3)} s) for k = ${c.springK} N/m, m = ${c.mass} kg. Zero trials recorded.`,
    }),
  },

  collision_momentum: {
    id: 'collision_momentum',
    backendId: 'collision',
    displayTitle: '1D Linear Collision & Momentum Conservation',
    setupTitle: 'Configure Collision Carts & Velocities',
    terminatesAtEnd: false,
    controls: [
      {
        kind: 'collision_type',
        key: 'collisionType',
        label: 'Collision Mode',
      },
      {
        kind: 'slider',
        key: 'massA',
        label: 'Cart A Mass m_A (kg)',
        unit: 'kg',
        min: 0.2,
        max: 20.0,
        step: 0.2,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'velA',
        label: 'Cart A Initial Velocity v_A (m/s)',
        unit: 'm/s',
        min: -20.0,
        max: 20.0,
        step: 0.5,
        decimals: 1,
      },
      {
        kind: 'slider',
        key: 'massB',
        label: 'Cart B Mass m_B (kg)',
        unit: 'kg',
        min: 0.2,
        max: 20.0,
        step: 0.2,
        decimals: 2,
      },
      {
        kind: 'slider',
        key: 'velB',
        label: 'Cart B Initial Velocity v_B (m/s)',
        unit: 'm/s',
        min: -20.0,
        max: 20.0,
        step: 0.5,
        decimals: 1,
      },
    ],
    measurement: {
      observationKey: 'total_momentum',
      primaryMetricName: 'total_momentum',
      primaryMetricLabel: 'Total Momentum P',
      theoreticalMetricLabel: 'Theoretical Total Momentum',
      experimentalMetricLabel: 'Experimental Total Momentum',
      meanMetricLabel: 'Mean Total Momentum',
      primaryConfigTileLabel: 'Mass A',
      trialUnit: ' kg·m/s',
      trialDecimals: 3,
      trialsTitle: 'Recorded Total Momentum Trials',
      stopwatchTitle: 'Photogate / Momentum Entry',
      inputLabel: 'Enter observed post-collision total momentum (kg·m/s)',
      inputPlaceholder: 'e.g. 1.000',
      allowNonPositive: true,
    },
    graphs: {
      positionChartTitle: 'Theoretical Model: Cart A Momentum Trajectory p(t)',
      positionChartUnits: 'Theoretical Prediction • SI: Time (s), Momentum (kg·m/s)',
      positionLineName: 'Theoretical p_total',
      showEnergyChart: true,
    },
    quickBadges: (c) => {
      const pTotal = c.massA * c.velA + c.massB * c.velB;
      return [
        { label: 'Cart A', value: `${c.massA.toFixed(1)} kg @ ${c.velA.toFixed(1)} m/s` },
        { label: 'Cart B', value: `${c.massB.toFixed(1)} kg @ ${c.velB.toFixed(1)} m/s` },
        { label: 'Mode', value: c.collisionType },
        { label: 'Total P', value: `${pTotal.toFixed(2)} kg·m/s` },
      ];
    },
    serializeApiParams: (c) => ({
      mass_a: c.massA,
      mass_b: c.massB,
      vel_a: c.velA,
      vel_b: c.velB,
      collision_type: c.collisionType,
    }),
    computeTheoreticalPrimary: (c) => c.massA * c.velA + c.massB * c.velB,
    computeSummaryTiles: (c, pTotal) => {
      const keInit = 0.5 * c.massA * c.velA * c.velA + 0.5 * c.massB * c.velB * c.velB;
      const vAPost =
        c.collisionType === 'Elastic'
          ? ((c.massA - c.massB) * c.velA + 2 * c.massB * c.velB) / (c.massA + c.massB)
          : pTotal / (c.massA + c.massB);
      return [
        { label: 'Total Momentum P', value: `${pTotal.toFixed(2)} kg·m/s` },
        { label: 'Initial KE', value: `${keInit.toFixed(2)} J` },
        { label: "Post Velocity v_A'", value: `${vAPost.toFixed(2)} m/s` },
        { label: 'Law', value: 'Σp_i = Σp_f', accent: true },
      ];
    },
    buildLocalFallbackSeries: (c, steps = 40) => {
      const pTotal = c.massA * c.velA + c.massB * c.velB;
      const keInit = 0.5 * c.massA * c.velA * c.velA + 0.5 * c.massB * c.velB * c.velB;
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * 4.0;
        const kePost =
          c.collisionType === 'Elastic'
            ? keInit
            : 0.5 * (c.massA + c.massB) * Math.pow(pTotal / (c.massA + c.massB), 2);
        const ke = t < 2.0 ? keInit : kePost;
        return {
          time: Number(t.toFixed(3)),
          position: Number(pTotal.toFixed(4)),
          velocity: Number((t < 2.0 ? c.velA : pTotal / (c.massA + c.massB)).toFixed(4)),
          kinetic_energy: Number(ke.toFixed(4)),
          potential_energy: 0,
          total_energy: Number(ke.toFixed(4)),
        };
      });
    },
    getSimulationDuration: () => 4.0,
    buildSaveSummaryNote: (c, theo, exp, n, pct, provLabel) => ({
      primaryDisplacementLabel: `${c.collisionType}`,
      gravityLabel: 'N/A (1D Track)',
      roundtable:
        exp !== null
          ? `**Professor Nova**: ${c.collisionType} collision configured with P_total = ${theo.toFixed(2)} kg·m/s. Provenance: ${provLabel}.\n\n**Galileo**: Observed mean momentum ${exp.toFixed(2)} kg·m/s across ${n} trial(s) (error: ${pct !== null ? pct.toFixed(2) + '%' : 'N/A'}).`
          : `**Professor Nova**: Theoretical momentum balance computed (P_total = ${theo.toFixed(2)} kg·m/s, ${c.collisionType}). Zero trials recorded.`,
    }),
  },
};

export function getExperimentDefinition(rawId?: string): ExperimentDefinition {
  return EXPERIMENT_DEFINITIONS[normalizeExperimentId(rawId)];
}

export interface DefaultExperimentMetadata {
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

const DEFAULT_METADATA_BY_ID: Record<CanonicalExperimentId, DefaultExperimentMetadata> = {
  pendulum: {
    id: 'pendulum',
    title: 'Simple Pendulum Harmonic Motion',
    category: 'Oscillations & Waves',
    tier: 'Beginner',
    time_estimate: '15 min',
    learning_objectives: [
      'Measure oscillation periods experimentally using the built-in stopwatch, manual entry, or webcam motion tracking.',
      'Compare measured period T against T₀ = 2π√(L/g) across string lengths and planetary gravity presets.',
      'Verify that small-angle oscillation period is independent of pendulum bob mass.',
    ],
    required_materials: ['Pendulum bob & light non-stretchable string', 'Ruler or tape measure', 'Stopwatch or webcam'],
    instructions: [
      'Review the governing equations and small-angle assumption below.',
      'Configure String Length L, Gravity g, and initial Release Angle θ₀ in Step 2.',
      'Record one or more oscillation period trials via Stopwatch, Manual Entry, or Webcam CV in Step 3.',
      'Compute Error Analysis in Step 4 and inspect Sample SD/SE (available when n ≥ 2 trials).',
    ],
    theoretical_model_summary: 'For small angles, a simple pendulum undergoes near-simple harmonic motion with period T₀ = 2π√(L/g).',
    governing_equations: [
      'T₀ = 2π√(L / g)',
      'T(θ₀) ≈ T₀ [1 + (1/16)θ₀² + (11/3072)θ₀⁴]',
    ],
    small_angle_approximation_note:
      'T₀ = 2π√(L/g) uses sin(θ) ≈ θ (accurate within ~0.5% for θ₀ ≤ 15°); larger angles apply Borda finite-amplitude correction.',
    assumptions: ['Massless inextensible string', 'Negligible air drag and pivot friction'],
    limitations: ['Timing reaction jitter or manual entry rounding affects short periods'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { length: 'm', gravity: 'm/s²', period: 's' },
  },
  free_fall: {
    id: 'free_fall',
    title: 'Free Fall & Gravitational Kinematics',
    category: 'Gravitation & Kinematics',
    tier: 'Beginner',
    time_estimate: '15 min',
    learning_objectives: [
      'Verify uniform gravitational acceleration from drop height h and measured time to impact t.',
      'Test the mass-independence of ideal vacuum free fall while observing PE = mgh and KE = ½mv² energy scaling.',
    ],
    required_materials: ['Object to drop from measured height h', 'Meter stick', 'Timer or webcam'],
    instructions: [
      'Select Drop Height h (m), Gravity g (m/s²), and Object Mass m (kg) in Step 2.',
      'Measure time to impact in Step 3 across repeated drop trials.',
      'Compute Error Analysis in Step 4 to compare observed fall duration against t = √(2h/g).',
    ],
    theoretical_model_summary: 'Vacuum free fall from rest under uniform gravity g obeys y(t) = h − ½gt², t = √(2h/g), and v = √(2gh).',
    governing_equations: [
      'y(t) = h − ½ g t²',
      'v(t) = g t',
      't = √(2h / g)',
      'v = √(2gh)',
    ],
    assumptions: ['Object released from rest (v₀ = 0)', 'Uniform gravity and zero air resistance'],
    limitations: ['Aerodynamic drag slows light/wide objects in air; human release latency adds ~0.1–0.2 s'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { height: 'm', gravity: 'm/s²', time: 's', velocity: 'm/s' },
  },
  projectile_motion: {
    id: 'projectile_motion',
    title: '2D Projectile Motion & Ballistic Range',
    category: 'Classical Mechanics',
    tier: 'Intermediate',
    time_estimate: '20 min',
    learning_objectives: [
      'Analyze independent horizontal uniform motion and vertical constant-gravity acceleration.',
      'Compare measured horizontal range R against vacuum trajectory predictions.',
    ],
    required_materials: ['Projectile launcher', 'Meter tape', 'Protractor or inclinometer'],
    instructions: [
      'Configure initial launch speed v₀, launch angle θ₀, elevation y₀, and gravity g in Step 2.',
      'Record measured landing range trials (m) in Step 3.',
      'Compare experimental mean range and percentage error against the ballistic trajectory in Step 4.',
    ],
    theoretical_model_summary: '2D motion under constant downward gravity without air drag produces a parabolic trajectory.',
    governing_equations: ['x(t) = v₀ cos(θ₀) t', 'y(t) = y₀ + v₀ sin(θ₀) t − ½ g t²'],
    assumptions: ['Flat horizontal landing plane (y = 0)', 'Zero aerodynamic drag or wind shear'],
    limitations: ['Air drag shortens range significantly at high speeds'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { velocity: 'm/s', angle: 'deg', range: 'm' },
  },
  circular_motion: {
    id: 'circular_motion',
    title: 'Uniform Circular Motion & Centripetal Force',
    category: 'Rotational Dynamics',
    tier: 'Intermediate',
    time_estimate: '15 min',
    learning_objectives: [
      'Relate orbital radius r and tangential speed v to centripetal acceleration a_c = v²/r.',
      'Measure revolution periods T and compare against T = 2πr/v.',
    ],
    required_materials: ['Rotating tether / turntable', 'Ruler', 'Stopwatch'],
    instructions: [
      'Set orbit radius r, tangential speed v, and rotating mass m in Step 2.',
      'Record one or more orbital period trials in Step 3.',
      'Compute error statistics in Step 4.',
    ],
    theoretical_model_summary: 'Uniform circular motion maintains constant speed while radially inward acceleration a_c = v²/r curves velocity.',
    governing_equations: ['T = 2πr / v', 'a_c = v² / r', 'F_c = m v² / r'],
    assumptions: ['Constant tangential speed and fixed radius'],
    limitations: ['Elastic string stretch increases effective radius at high rotation speeds'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { radius: 'm', speed: 'm/s', period: 's' },
  },
  harmonic_motion: {
    id: 'harmonic_motion',
    title: 'Simple Harmonic Motion (Spring-Mass)',
    category: 'Oscillations & Waves',
    tier: 'Intermediate',
    time_estimate: '15 min',
    learning_objectives: [
      'Verify Hooke’s Law restoring force F = −kx and spring-mass period T₀ = 2π√(m/k).',
      'Observe periodic energy exchange between elastic potential energy and kinetic energy.',
    ],
    required_materials: ['Helical spring', 'Calibrated masses', 'Stopwatch or motion sensor'],
    instructions: [
      'Configure spring stiffness k, attached mass m, amplitude A, and damping b in Step 2.',
      'Measure oscillation periods in Step 3.',
      'Review theoretical vs. experimental statistics in Step 4.',
    ],
    theoretical_model_summary: 'An ideal Hooke spring-mass system oscillates sinusoidally with period T₀ = 2π√(m/k).',
    governing_equations: ['F_s = −k x', 'T₀ = 2π√(m / k)'],
    assumptions: ['Linear spring obeying Hooke’s law', 'Massless spring'],
    limitations: ['Finite spring mass and coil internal damping slightly lengthen physical periods'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { springK: 'N/m', mass: 'kg', period: 's' },
  },
  collision_momentum: {
    id: 'collision_momentum',
    title: '1D Linear Collision & Momentum Conservation',
    category: 'Impulse & Momentum',
    tier: 'Advanced',
    time_estimate: '20 min',
    learning_objectives: [
      'Verify conservation of total linear momentum P = m_A v_A + m_B v_B across elastic and inelastic collisions.',
      'Compare kinetic energy outcomes between elastic and perfectly inelastic regimes.',
    ],
    required_materials: ['Low-friction air track & carts', 'Mass weights', 'Photogates or tracker'],
    instructions: [
      'Select Elastic or Inelastic mode alongside cart masses and initial velocities in Step 2.',
      'Record observed total post-collision momentum trials in Step 3.',
      'Evaluate momentum conservation agreement in Step 4.',
    ],
    theoretical_model_summary: 'Without external horizontal forces, total system linear momentum stays constant during impact.',
    governing_equations: ['P = m_A v_A + m_B v_B', 'KE = ½ m_A v_A² + ½ m_B v_B²'],
    assumptions: ['Isolated horizontal 1D track', 'Zero external friction during collision'],
    limitations: ['Track rolling resistance reduces measured post-collision momentum slightly'],
    measurement_modes: ['manual', 'cv_derived'],
    units: { momentum: 'kg·m/s', mass: 'kg', velocity: 'm/s' },
  },
};

export function getDefaultExperimentMetadata(rawId?: string): DefaultExperimentMetadata {
  return DEFAULT_METADATA_BY_ID[normalizeExperimentId(rawId)];
}
