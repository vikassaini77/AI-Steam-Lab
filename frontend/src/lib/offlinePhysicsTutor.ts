import {
  computeExperimentalStatistics,
  deriveAggregateProvenance,
  PROVENANCE_META,
  RecordedTrial,
} from './scientificAnalysis';
import {
  CanonicalExperimentId,
  ExperimentConfig,
  getExperimentDefinition,
  stepFreeFallKinematics,
} from './experimentDefinitions';
import { AnnaExperimentState } from './annaAgentService';
import { ExperimentResult, TutorExplanation } from '../store/useExperimentSessionStore';

function getEquationSummary(canonicalId: CanonicalExperimentId): string {
  switch (canonicalId) {
    case 'pendulum':
      return String.raw`$$T_0 = 2\pi\sqrt{\frac{L}{g}}$$ (independent of bob mass $m$ for small angles).`;
    case 'free_fall':
      return String.raw`$$y(t) = h - \frac{1}{2}gt^2, \quad t_{\text{impact}} = \sqrt{\frac{2h}{g}}, \quad v_{\text{impact}} = \sqrt{2gh}$$ (ideal vacuum free fall).`;
    case 'projectile_motion':
      return String.raw`$$x(t) = v_0 \cos(\theta_0) t, \quad y(t) = y_0 + v_0 \sin(\theta_0) t - \frac{1}{2}gt^2$$`;
    case 'circular_motion':
      return String.raw`$$T = \frac{2\pi r}{v}, \quad a_c = \frac{v^2}{r}, \quad F_c = \frac{mv^2}{r}$$`;
    case 'harmonic_motion':
      return String.raw`$$T_0 = 2\pi\sqrt{\frac{m}{k}}, \quad \omega_0 = \sqrt{\frac{k}{m}}$$`;
    case 'collision_momentum':
      return String.raw`$$P_{\text{total}} = m_A v_A + m_B v_B$$ (conserved in an isolated 1D collision).`;
  }
}

function getDiscrepancyExplanation(canonicalId: CanonicalExperimentId, pctError: number | null): string {
  const errNote =
    pctError !== null
      ? `Your recorded measurements show a **${pctError.toFixed(2)}%** percentage error relative to the idealized model.`
      : 'No discrepancy percentage could be computed.';

  switch (canonicalId) {
    case 'pendulum':
      return `${errNote} Common physical discrepancies arise from human timing or manual entry variation, pivot friction, aerodynamic drag, and finite release angles where $\\sin(\\theta) \\approx \\theta$ becomes approximate.`;
    case 'free_fall':
      return `${errNote} Common physical discrepancies arise from release reaction latency, aerodynamic drag on the falling object, and difficulty pinpointing exact ground-contact frames.`;
    case 'projectile_motion':
      return `${errNote} In physical launches, air resistance, launch angle uncertainty, and imprecise landing detection cause range $R$ to differ from the ideal vacuum formula.`;
    case 'circular_motion':
      return `${errNote} Variations typically stem from uneven tangential rotation speed, radial tether elasticity, and cycle-timing uncertainty.`;
    case 'harmonic_motion':
      return `${errNote} Spring internal damping, non-negligible spring mass, and cycle start/stop detection jitter explain small shifts from $T_0 = 2\\pi\\sqrt{m/k}$.`;
    case 'collision_momentum':
      return `${errNote} External track friction, slight cart alignment offsets, and tracker velocity estimation noise cause total measured momentum to drift slightly from exact conservation.`;
  }
}

function getParameterSensitivityText(canonicalId: CanonicalExperimentId, config: ExperimentConfig): string {
  switch (canonicalId) {
    case 'pendulum':
      return `With length $L = ${config.length.toFixed(2)}\\text{ m}$ and gravity $g = ${config.gravity.toFixed(2)}\\text{ m/s}^2$, quadrupling $L$ doubles $T$, while moving from Earth ($9.81\\text{ m/s}^2$) to the Moon ($1.62\\text{ m/s}^2$) increases period by $\\sqrt{9.81 / 1.62} \\approx 2.46\\times$. Bob mass ($${config.mass.toFixed(2)}\\text{ kg}$) does not alter ideal period.`;
    case 'free_fall':
      return `Drop time $t = \\sqrt{2h/g}$ scales with $\\sqrt{h}$ ($h = ${config.height.toFixed(2)}\\text{ m}$) and $1/\\sqrt{g}$ ($g = ${config.gravity.toFixed(2)}\\text{ m/s}^2$). Lowering gravity from Earth ($9.81\\text{ m/s}^2$) to the Moon ($1.62\\text{ m/s}^2$) lengthens drop duration by $2.46\\times$, while ideal fall time is independent of mass ($${config.mass.toFixed(2)}\\text{ kg}$).`;
    case 'projectile_motion':
      return `Horizontal range depends strongly on launch speed $v_0 = ${config.velocity.toFixed(2)}\\text{ m/s}$ (quadratically at flat elevation $y_0 = 0$) and launch angle $\\theta_0 = ${config.angleDeg.toFixed(1)}^\\circ$, while lower gravity increases flight time and range.`;
    case 'circular_motion':
      return `Orbital period $T = 2\\pi r / v$ grows linearly with radius $r = ${config.radius.toFixed(2)}\\text{ m}$ and shrinks inversely with speed $v = ${config.speed.toFixed(2)}\\text{ m/s}$, whereas centripetal acceleration $a_c = v^2/r$ scales quadratically with $v$.`;
    case 'harmonic_motion':
      return `Increasing attached mass ($m = ${config.mass.toFixed(2)}\\text{ kg}$) slows oscillation ($T \\propto \\sqrt{m}$), whereas stiffening the spring ($k = ${config.springK.toFixed(1)}\\text{ N/m}$) increases frequency ($f \\propto \\sqrt{k}$). Ideal period is independent of amplitude ($A = ${config.displacement.toFixed(2)}\\text{ m}$).`;
    case 'collision_momentum':
      return `Total momentum $P = m_A v_A + m_B v_B$ ($m_A = ${config.massA.toFixed(2)}\\text{ kg}, m_B = ${config.massB.toFixed(2)}\\text{ kg}$) stays conserved across both elastic and inelastic modes, while kinetic energy is only conserved in purely elastic ($\\text{KE}_{\\text{final}} = \\text{KE}_{\\text{initial}}$) collisions.`;
  }
}

export function buildLocalExperimentExplanation(params: {
  expId: string;
  config: ExperimentConfig;
  trials: RecordedTrial[];
  theoreticalPrimary: number;
  experimentResult: ExperimentResult | null;
  studentQuestion?: string;
}): TutorExplanation {
  const def = getExperimentDefinition(params.expId);
  const canonicalId = def.id;
  const trialValues = params.trials.map((t) => t.value);
  const stats = computeExperimentalStatistics(trialValues, params.theoreticalPrimary, {
    allowNonPositive: def.measurement.allowNonPositive,
  });

  const expMean =
    params.experimentResult?.experimental_value !== null &&
    params.experimentResult?.experimental_value !== undefined
      ? params.experimentResult.experimental_value
      : stats.mean;

  const pctErr =
    params.experimentResult?.error_analysis?.percentage_error !== null &&
    params.experimentResult?.error_analysis?.percentage_error !== undefined
      ? params.experimentResult.error_analysis.percentage_error
      : stats.percentageError;

  const sd =
    trialValues.length >= 2
      ? params.experimentResult?.error_analysis?.standard_deviation ?? stats.standardDeviation
      : null;

  const se =
    trialValues.length >= 2
      ? params.experimentResult?.error_analysis?.standard_error_of_mean ?? stats.standardError
      : null;

  const provenance = deriveAggregateProvenance(params.trials);
  const provLabel = PROVENANCE_META[provenance].label;
  const unit = def.measurement.trialUnit.trim();
  const unitSuffix = unit ? ` ${unit}` : '';

  const expText = expMean !== null ? `${expMean.toFixed(def.measurement.trialDecimals)}${unitSuffix}` : 'N/A';
  const theoText = Number.isFinite(params.theoreticalPrimary)
    ? `${params.theoreticalPrimary.toFixed(def.measurement.trialDecimals)}${unitSuffix}`
    : 'N/A';

  const spreadNote =
    trialValues.length >= 2 && sd !== null && se !== null
      ? ` Sample spread: $s = \\pm${sd.toFixed(3)}$${unitSuffix} and $\\mathrm{SE} = \\pm${se.toFixed(3)}$${unitSuffix} across $n = ${trialValues.length}$ trials.`
      : ' Only 1 trial was recorded, so sample standard deviation and standard error are N/A (requires $n \\ge 2$).';

  let answer: string | undefined;
  const q = (params.studentQuestion || '').trim();
  if (q) {
    const qLower = q.toLowerCase();
    if (qLower.includes('error') || qLower.includes('percent')) {
      answer = `Percentage error compares your observed mean (${expText}) to the analytical baseline (${theoText}) using $$\\frac{|\\text{Exp} - \\text{Theo}|}{|\\text{Theo}|} \\times 100\\% = ${pctErr !== null ? `${pctErr.toFixed(2)}\\%` : '\\text{N/A}'}$$`;
    } else if (qLower.includes('standard deviation') || qLower.includes('standard error') || qLower.includes('sd') || qLower.includes('se')) {
      answer =
        trialValues.length >= 2 && sd !== null && se !== null
          ? `Using Bessel's correction ($n - 1$), $s = ${sd.toFixed(4)}$${unitSuffix} and $\\mathrm{SE} = s / \\sqrt{n} = ${se.toFixed(4)}$${unitSuffix}.`
          : 'Sample standard deviation ($n - 1$) and standard error ($\\mathrm{SE} = s/\\sqrt{n}$) require at least 2 valid trials; for a single observation they are undefined (N/A).';
    } else if (canonicalId === 'free_fall' && (qLower.includes('speed') || qLower.includes('velocity') || qLower.includes('energy'))) {
      const ff = stepFreeFallKinematics(params.config.height, params.config.gravity, params.config.mass, 0);
      answer = `From drop height $h = ${params.config.height.toFixed(2)}\\text{ m}$ at $g = ${params.config.gravity.toFixed(2)}\\text{ m/s}^2$, ideal impact speed is $v = \\sqrt{2gh} = ${ff.vImpact.toFixed(3)}\\text{ m/s}$ and impact kinetic energy is $KE = \\frac{1}{2}mv^2 = ${(0.5 * params.config.mass * ff.vImpact * ff.vImpact).toFixed(2)}\\text{ J}$.`;
    } else {
      answer = `For "${q}": using **${def.displayTitle}** with theoretical baseline **${theoText}** vs. observed mean **${expText}** (${provLabel}), ${getEquationSummary(canonicalId)}`;
    }
  }

  return {
    what_it_demonstrates: `**[Offline Physics Analysis — Cloud AI Unavailable]** Your **${def.displayTitle}** session recorded **${trialValues.length} trial(s)** via **${provLabel}**, yielding an experimental mean of **${expText}** against a theoretical baseline of **${theoText}**.${spreadNote} Governing law: ${getEquationSummary(canonicalId)}`,
    why_observed_differs_from_theory: getDiscrepancyExplanation(canonicalId, pctErr),
    parameter_sensitivity: getParameterSensitivityText(canonicalId, params.config),
    graph_interpretation: `The **Theoretical Curve** visualizes continuous idealized kinematics for your current configuration, while recorded points represent discrete **${provLabel}** outcomes plotted against the theoretical reference line.`,
    student_question_answer: answer,
  };
}

export function buildLocalTutorChatReply(
  prompt: string,
  experimentState: AnnaExperimentState | null | undefined,
  mode: string,
): string {
  const q = prompt.toLowerCase();
  const activeType = experimentState?.experiment_type || '';
  const metrics = experimentState?.current_metrics || {};

  let topicSection: string;

  if (q.includes('pendulum') || (!q.includes('free fall') && activeType.toLowerCase().includes('pendulum'))) {
    topicSection = String.raw`### Simple Pendulum Harmonic Motion
For small release angles ($\theta_0 \le 15^\circ$), the theoretical period is:
$$T_0 = 2\pi\sqrt{\frac{L}{g}}$$
- **Length ($L$):** Longer strings swing slower ($T \propto \sqrt{L}$).
- **Gravity ($g$):** Stronger gravity increases restoring torque and shortens $T$ ($T \propto 1/\sqrt{g}$); on the Moon ($g = 1.62\text{ m/s}^2$), $L = 1.00\text{ m}$ gives $T_0 \approx 4.936\text{ s}$.
- **Bob Mass ($m$):** Ideal period is independent of mass.`;
  } else if (q.includes('free fall') || q.includes('drop') || activeType.toLowerCase().includes('free')) {
    topicSection = String.raw`### Ideal Free Fall Kinematics (No Air Drag)
Dropping from rest at initial height $h$ under uniform gravity $g$:
$$y(t) = h - \frac{1}{2}gt^2, \quad v(t) = gt, \quad t_{\text{impact}} = \sqrt{\frac{2h}{g}}, \quad v_{\text{impact}} = \sqrt{2gh}$$
At Earth gravity $g = 9.81\text{ m/s}^2$ and $h = 5.0\text{ m}$: $t \approx 1.010\text{ s}$ and $v \approx 9.905\text{ m/s}$.`;
  } else if (q.includes('error') || q.includes('standard deviation') || q.includes('standard error') || q.includes('mean')) {
    topicSection = String.raw`### Experimental Uncertainty & Error Formulas
- **Sample Mean ($n \ge 1$):** $\bar{x} = \frac{1}{n}\sum_{i=1}^n x_i$
- **Percentage Error:** $\%\text{Error} = \frac{|\bar{x} - x_{\text{theo}}|}{|x_{\text{theo}}|} \times 100\%$
- **Bessel-Corrected Sample SD ($n \ge 2$):** $s = \sqrt{\frac{\sum (x_i - \bar{x})^2}{n - 1}}$
- **Standard Error of the Mean ($n \ge 2$):** $\text{SE} = \frac{s}{\sqrt{n}}$
Note: When $n = 0$, all experimental statistics remain unavailable (N/A); when $n = 1$, SD and SE require at least 2 trials.`;
  } else if (q.includes('kinetic') || q.includes('potential') || q.includes('energy')) {
    topicSection = String.raw`### Mechanical Energy Conservation
$$PE = mgh, \qquad KE = \frac{1}{2}mv^2, \qquad E_{\text{total}} = PE + KE$$
In frictionless conservative systems, decreases in gravitational potential energy transform directly into increases in kinetic energy.`;
  } else {
    topicSection = String.raw`### Guided Physics Summary (${activeType || 'NeuroLab Workspace'})
Key experimental relationships available in NeuroLab AI:
- **Simple Pendulum:** $T_0 = 2\pi\sqrt{\frac{L}{g}}$
- **Free Fall:** $t = \sqrt{\frac{2h}{g}}, \quad v = \sqrt{2gh}$
- **2D Projectile Range:** $R = v_0 \cos(\theta_0) t_{\text{flight}}$
- **Uncertainty:** $s = \sqrt{\frac{\sum (x_i - \bar{x})^2}{n - 1}}$ ($n \ge 2$), $\text{SE} = \frac{s}{\sqrt{n}}$`;
  }

  const contextLines: string[] = [];
  if (activeType) {
    contextLines.push(
      `Active Experiment Context: **${activeType}**` +
        (metrics.angle !== undefined ? ` | Angle: ${metrics.angle}°` : '') +
        (metrics.speed !== undefined ? ` | Speed: ${metrics.speed} m/s` : ''),
    );
  }
  contextLines.push(`Mode: \`${mode}\``);

  return `${topicSection}

${contextLines.join(' • ')}

> _Offline Physics Reference Mode: Both the Anna Host Agent and cloud LLM backend were unreachable in this environment, so this explanation was generated locally from NeuroLab's verified physics formulas._`;
}
