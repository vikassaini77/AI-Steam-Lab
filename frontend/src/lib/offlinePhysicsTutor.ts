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

interface OfflineQuizQuestion {
  id: string;
  topicTitle: string;
  keywords: string[];
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  correct: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

const OFFLINE_QUIZ_BANK: OfflineQuizQuestion[] = [
  {
    id: 'momentum-1',
    topicTitle: 'Conservation of Linear Momentum',
    keywords: ['momentum', 'collision', 'collisions', 'elastic', 'inelastic', 'impulse', 'cart'],
    question: String.raw`Two carts on a frictionless linear track collide. Cart A ($m_A = 2.0\text{ kg}$) moves at $v_A = +3.0\text{ m/s}$ toward stationary Cart B ($m_B = 1.0\text{ kg}$, $v_B = 0\text{ m/s}$). Assuming an isolated system with no external friction, what is the total linear momentum $P_{\text{total}}$ of the two-cart system immediately **after** the collision?`,
    options: {
      A: String.raw`$2.0\text{ kg}\cdot\text{m/s}$`,
      B: String.raw`$3.0\text{ kg}\cdot\text{m/s}$`,
      C: String.raw`$6.0\text{ kg}\cdot\text{m/s}$`,
      D: String.raw`$9.0\text{ kg}\cdot\text{m/s}$`,
    },
    correct: 'C',
    explanation: String.raw`By the **Law of Conservation of Linear Momentum**, in an isolated system with zero net external force:
$$P_{\text{final}} = P_{\text{initial}} = m_A v_A + m_B v_B = (2.0\text{ kg})(3.0\text{ m/s}) + (1.0\text{ kg})(0\text{ m/s}) = 6.0\text{ kg}\cdot\text{m/s}$$
This total momentum stays $6.0\text{ kg}\cdot\text{m/s}$ whether the collision is elastic or inelastic.`,
  },
  {
    id: 'momentum-2',
    topicTitle: 'Conservation of Momentum & Kinetic Energy',
    keywords: ['momentum', 'collision', 'collisions', 'elastic', 'inelastic', 'impulse', 'cart'],
    question: String.raw`During a 1D perfectly **inelastic** collision on a frictionless track where two carts stick together after impact, which statement is physically true for the isolated two-cart system?`,
    options: {
      A: String.raw`Neither total momentum nor total kinetic energy is conserved.`,
      B: String.raw`Total linear momentum is conserved, while total kinetic energy decreases.`,
      C: String.raw`Total kinetic energy is conserved, while total linear momentum increases.`,
      D: String.raw`Both total linear momentum and total kinetic energy are always conserved.`,
    },
    correct: 'B',
    explanation: String.raw`Without external horizontal forces, total linear momentum $P = m_A v_A + m_B v_B$ is conserved in **all** isolated collisions, whereas in an inelastic collision part of the initial kinetic energy is converted into thermal energy, sound, and deformation.`,
  },
  {
    id: 'pendulum-1',
    topicTitle: 'Simple Pendulum Kinematics',
    keywords: ['pendulum', 'period', 'bob', 'swing', 'oscillation'],
    question: String.raw`A student moves a Simple Pendulum of fixed length $L = 1.00\text{ m}$ (small angle $\theta_0 = 10^\circ$) from Earth ($g = 9.81\text{ m/s}^2$, $T_0 \approx 2.006\text{ s}$) to the Moon ($g = 1.62\text{ m/s}^2$). How does the theoretical period $T_0 = 2\pi\sqrt{L/g}$ change?`,
    options: {
      A: String.raw`It decreases to about $0.81\text{ s}$ because gravity is weaker.`,
      B: String.raw`It stays unchanged at $2.006\text{ s}$ because mass does not change.`,
      C: String.raw`It increases by $\sqrt{9.81/1.62} \approx 2.46\times$ to about $4.936\text{ s}$.`,
      D: String.raw`It increases linearly by $9.81/1.62 \approx 6.06\times$ to about $12.15\text{ s}$.`,
    },
    correct: 'C',
    explanation: String.raw`Since $T_0 = 2\pi\sqrt{L/g} \propto \frac{1}{\sqrt{g}}$, weaker lunar gravity reduces restoring torque and lengthens the period by $\sqrt{9.81/1.62} \approx 2.46\times$, yielding $T_0 \approx 4.936\text{ s}$.`,
  },
  {
    id: 'free-fall-1',
    topicTitle: 'Free Fall & Uniform Gravity',
    keywords: ['free fall', 'fall', 'drop', 'height', 'impact', 'gravity'],
    question: String.raw`Neglecting air resistance, if an object is dropped from rest from $4\times$ the initial height ($h_2 = 4 h_1$) under constant gravity $g$, how does the time to impact $t = \sqrt{2h/g}$ change?`,
    options: {
      A: String.raw`It remains unchanged.`,
      B: String.raw`It doubles ($2 t_1$).`,
      C: String.raw`It quadruples ($4 t_1$).`,
      D: String.raw`It increases by $\sqrt{2} \approx 1.414\times$.`,
    },
    correct: 'B',
    explanation: String.raw`From $t = \sqrt{\frac{2h}{g}}$, impact time scales with $\sqrt{h}$. Multiplying height by $4$ multiplies impact time by $\sqrt{4} = 2$, while vacuum fall time remains independent of object mass.`,
  },
  {
    id: 'projectile-1',
    topicTitle: '2D Projectile Motion',
    keywords: ['projectile', 'trajectory', 'range', 'launch', 'parabolic'],
    question: String.raw`Ignoring air resistance, at the **highest point** (peak elevation) of a symmetric 2D projectile trajectory launched at $\theta_0 = 45^\circ$, which statement about its velocity vector is correct?`,
    options: {
      A: String.raw`Both horizontal ($v_x$) and vertical ($v_y$) components are zero.`,
      B: String.raw`The vertical velocity component is $v_y = 0$, while horizontal velocity remains $v_x = v_0\cos(\theta_0)$.`,
      C: String.raw`The horizontal velocity component is zero, while vertical velocity reaches maximum.`,
      D: String.raw`Both $v_x$ and $v_y$ equal $v_0$.`,
    },
    correct: 'B',
    explanation: String.raw`Under uniform downward gravity with no drag, $a_x = 0$ so $v_x = v_0\cos(\theta_0)$ stays constant throughout flight, while gravity decelerates upward motion until $v_y = 0$ at peak height.`,
  },
  {
    id: 'circular-1',
    topicTitle: 'Uniform Circular Motion',
    keywords: ['circular', 'centripetal', 'orbit', 'radius', 'tangential'],
    question: String.raw`An object moves in uniform circular motion of fixed radius $r$ and its tangential speed $v$ is **doubled** ($v' = 2v$). What happens to the required centripetal acceleration $a_c = \frac{v^2}{r}$?`,
    options: {
      A: String.raw`It is halved ($a_c/2$).`,
      B: String.raw`It stays constant.`,
      C: String.raw`It doubles ($2a_c$).`,
      D: String.raw`It quadruples ($4a_c$).`,
    },
    correct: 'D',
    explanation: String.raw`Because $a_c = \frac{v^2}{r}$ depends on the **square** of tangential speed, doubling $v$ gives $\frac{(2v)^2}{r} = 4\frac{v^2}{r} = 4a_c$.`,
  },
  {
    id: 'harmonic-1',
    topicTitle: 'Simple Harmonic Motion (Spring-Mass)',
    keywords: ['harmonic', 'spring', 'hooke', 'stiffness', 'shm'],
    question: String.raw`For an ideal undamped spring-mass oscillator with period $T_0 = 2\pi\sqrt{m/k}$, what happens if the spring constant $k$ is kept fixed and the attached mass $m$ is quadrupled ($m' = 4m$)?`,
    options: {
      A: String.raw`The oscillation period doubles ($2T_0$).`,
      B: String.raw`The oscillation period halves ($T_0/2$).`,
      C: String.raw`The oscillation period quadruples ($4T_0$).`,
      D: String.raw`The period depends only on initial amplitude $A$.`,
    },
    correct: 'A',
    explanation: String.raw`In $T_0 = 2\pi\sqrt{\frac{m}{k}}$, increasing mass increases inertia proportionally to $\sqrt{m}$, so $\sqrt{4} = 2$ doubles the period while ideal SHM period remains independent of amplitude.`,
  },
  {
    id: 'energy-1',
    topicTitle: 'Mechanical Energy Conservation',
    keywords: ['energy', 'kinetic', 'potential', 'work', 'joule'],
    question: String.raw`A $2.0\text{ kg}$ block is released from rest from a height $h = 5.0\text{ m}$ in a frictionless drop ($g = 9.81\text{ m/s}^2$). What is its kinetic energy $KE = \frac{1}{2}mv^2$ just as it reaches ground level ($y = 0$)?`,
    options: {
      A: String.raw`$19.62\text{ J}$`,
      B: String.raw`$49.05\text{ J}$`,
      C: String.raw`$98.10\text{ J}$`,
      D: String.raw`$196.20\text{ J}$`,
    },
    correct: 'C',
    explanation: String.raw`By conservation of mechanical energy ($KE_{\text{bottom}} = PE_{\text{top}} = mgh$):
$$KE = (2.0\text{ kg})(9.81\text{ m/s}^2)(5.0\text{ m}) = 98.10\text{ J}$$`,
  },
  {
    id: 'uncertainty-1',
    topicTitle: 'Scientific Measurement & Uncertainty',
    keywords: ['error', 'standard deviation', 'standard error', 'uncertainty', 'trial', 'sample'],
    question: String.raw`If a student records only **1 valid trial** ($n = 1$) for a pendulum experiment, which statistical quantities can legitimately be reported?`,
    options: {
      A: String.raw`Sample mean, sample standard deviation ($n-1$), and standard error.`,
      B: String.raw`Sample mean and percentage error (when theoretical reference is nonzero); SD and SE remain N/A.`,
      C: String.raw`Standard error equals $\pm 0.000\text{ s}$ by default.`,
      D: String.raw`Theoretical prediction should be copied into experimental mean.`,
    },
    correct: 'B',
    explanation: String.raw`Sample standard deviation $s = \sqrt{\frac{\sum(x_i - \bar{x})^2}{n - 1}}$ requires dividing by $n - 1$, which is undefined for $n = 1$. Therefore experimental mean and percentage error are valid for $n = 1$, while SD and SE remain unavailable (N/A) until $n \ge 2$.`,
  },
];

function selectOfflineQuizQuestion(
  prompt: string,
  experimentState: AnnaExperimentState | null | undefined,
  history: Array<{ role?: string; content?: string }> = [],
): OfflineQuizQuestion {
  const q = prompt.toLowerCase();
  const activeType = (experimentState?.experiment_type || '').toLowerCase();
  const recentAssistantTexts = history
    .filter((m) => m.role === 'assistant' && m.content)
    .map((m) => String(m.content))
    .join('\n');

  // Filter candidates matching prompt keywords first, then active experiment context
  let matches = OFFLINE_QUIZ_BANK.filter((item) => item.keywords.some((kw) => q.includes(kw)));
  if (matches.length === 0 && activeType) {
    matches = OFFLINE_QUIZ_BANK.filter(
      (item) =>
        item.keywords.some((kw) => activeType.includes(kw)) ||
        (activeType.includes('free') && item.id.startsWith('free-fall')) ||
        (activeType.includes('collision') && item.id.startsWith('momentum')),
    );
  }
  if (matches.length === 0) {
    matches = OFFLINE_QUIZ_BANK;
  }

  // Prefer a question not already asked recently in the thread
  const unasked = matches.find((item) => !recentAssistantTexts.includes(`[Quiz ID: ${item.id}]`));
  return unasked || matches[0];
}

function tryGradeOfflineQuizAnswer(
  prompt: string,
  history: Array<{ role?: string; content?: string }>,
): string | null {
  const trimmed = prompt.trim();
  const choiceMatch = trimmed.match(/^(?:option|answer|choice)?\s*(?:is|:)?\s*\(?([abcd])\)?[.!)]?$/i);
  if (!choiceMatch) return null;

  const chosen = choiceMatch[1].toUpperCase() as 'A' | 'B' | 'C' | 'D';
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant' && m.content);
  if (!lastAssistant?.content) return null;

  const idMatch = lastAssistant.content.match(/\[Quiz ID:\s*([a-z0-9-]+)\]/i);
  if (!idMatch) return null;

  const matchedQuestion = OFFLINE_QUIZ_BANK.find((q) => q.id === idMatch[1]);
  if (!matchedQuestion) return null;

  const isCorrect = chosen === matchedQuestion.correct;
  const verdict = isCorrect
    ? `✅ **Correct! Option ${chosen} is right.**`
    : `❌ **Not quite — you selected ${chosen}, while the correct answer is Option ${matchedQuestion.correct}.**`;

  return `### Quiz Answer Check — ${matchedQuestion.topicTitle}
${verdict}

- **Your Choice:** **${chosen})** ${matchedQuestion.options[chosen]}
- **Correct Answer:** **${matchedQuestion.correct})** ${matchedQuestion.options[matchedQuestion.correct]}

#### Physics Explanation
${matchedQuestion.explanation}

Ask for another question anytime (e.g., *"Give me another conservation of momentum question"* or choose **Explain** / **Guided** mode to explore derivations).

> _Offline Quiz Mode: Evaluated locally without cloud LLM connectivity._`;
}

export function buildLocalTutorChatReply(
  prompt: string,
  experimentState: AnnaExperimentState | null | undefined,
  mode: string,
  history: Array<{ role?: string; content?: string }> = [],
): string {
  const q = prompt.toLowerCase();
  const activeType = experimentState?.experiment_type || '';
  const metrics = experimentState?.current_metrics || {};
  const normalizedMode = (mode || 'guided_learning').toLowerCase();

  // 1. Check if the learner is answering a prior offline Quiz MCQ (e.g. "C" or "Option B")
  const gradedReply = tryGradeOfflineQuizAnswer(prompt, history);
  if (gradedReply) {
    return gradedReply;
  }

  // 2. Offline Quiz Mode (or explicit MCQ/quiz request): always return an actual question + A/B/C/D options
  const explicitlyAskedForQuiz =
    q.includes('multiple-choice') ||
    q.includes('multiple choice') ||
    q.includes('quiz') ||
    q.includes('mcq') ||
    q.includes('test me');

  if (normalizedMode === 'quiz' || explicitlyAskedForQuiz) {
    const item = selectOfflineQuizQuestion(prompt, experimentState, history);
    const contextNote = activeType ? ` • Active Lab: **${activeType}**` : '';
    return `### Physics Quiz (${item.topicTitle}) \`[Quiz ID: ${item.id}]\`

${item.question}

- **A)** ${item.options.A}
- **B)** ${item.options.B}
- **C)** ${item.options.C}
- **D)** ${item.options.D}

Reply with **A**, **B**, **C**, or **D** to check your answer and see the step-by-step derivation!

> _Offline Quiz Mode: Remote AI services were unreachable in this environment, so this multiple-choice question was generated from NeuroLab's local physics question bank${contextNote}._`;
  }

  let topicSection: string;

  if (q.includes('momentum') || q.includes('collision') || q.includes('impulse') || activeType.toLowerCase().includes('collision')) {
    topicSection = String.raw`### Conservation of Linear Momentum & 1D Collisions
For an isolated system with zero net external force, total linear momentum stays conserved before and after impact:
$$P_{\text{initial}} = m_A v_{A,i} + m_B v_{B,i} = m_A v_{A,f} + m_B v_{B,f} = P_{\text{final}}$$
- **Elastic Collisions:** Both total momentum $P$ and total kinetic energy $KE = \frac{1}{2}m_A v_A^2 + \frac{1}{2}m_B v_B^2$ are conserved.
- **Inelastic Collisions:** Total momentum $P$ remains conserved, while kinetic energy decreases ($KE_{\text{final}} < KE_{\text{initial}}$) due to deformation and heat.`;
  } else if (q.includes('pendulum') || (!q.includes('free fall') && activeType.toLowerCase().includes('pendulum'))) {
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
  } else if (q.includes('projectile') || q.includes('trajectory') || q.includes('range')) {
    topicSection = String.raw`### 2D Projectile Motion (Vacuum Baseline)
$$x(t) = v_0\cos(\theta_0)t, \quad y(t) = y_0 + v_0\sin(\theta_0)t - \frac{1}{2}gt^2$$
Horizontal motion moves at constant speed ($a_x = 0$), while vertical motion undergoes constant gravitational acceleration ($a_y = -g$).`;
  } else if (q.includes('circular') || q.includes('centripetal')) {
    topicSection = String.raw`### Uniform Circular Motion
$$T = \frac{2\pi r}{v}, \quad a_c = \frac{v^2}{r}, \quad F_c = \frac{mv^2}{r}$$`;
  } else if (q.includes('harmonic') || q.includes('spring') || q.includes('hooke')) {
    topicSection = String.raw`### Simple Harmonic Motion (Spring-Mass)
$$T_0 = 2\pi\sqrt{\frac{m}{k}}, \quad \omega_0 = \sqrt{\frac{k}{m}}, \quad F_s = -kx$$`;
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
- **Conservation of Momentum:** $P = m_A v_A + m_B v_B$
- **Uncertainty:** $s = \sqrt{\frac{\sum (x_i - \bar{x})^2}{n - 1}}$ ($n \ge 2$), $\text{SE} = \frac{s}{\sqrt{n}}$`;
  }

  const modeHintPrefix =
    normalizedMode === 'hint'
      ? `**Guided Hint:** Focus first on which variables appear directly in the governing equation and which parameters cancel out before substituting numbers.\n\n`
      : '';

  const contextLines: string[] = [];
  if (activeType) {
    contextLines.push(
      `Active Experiment Context: **${activeType}**` +
        (metrics.angle !== undefined ? ` | Angle: ${metrics.angle}°` : '') +
        (metrics.speed !== undefined ? ` | Speed: ${metrics.speed} m/s` : ''),
    );
  }
  contextLines.push(`Mode: \`${mode}\``);

  return `${modeHintPrefix}${topicSection}

${contextLines.join(' • ')}

> _Offline Physics Reference Mode: Both the Anna Host Agent and cloud LLM backend were unreachable in this environment, so this response was generated locally from NeuroLab's verified physics references._`;
}
