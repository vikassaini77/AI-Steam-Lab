/**
 * Anna Agent Service for NeuroLab AI
 * 
 * Provides robust integration with the Anna Host Agent Runtime (`anna.agent`):
 * 1. Session Reuse: Only mints a new agent session when a user starts a new chat or resets.
 *    Subsequent turns reuse the same session instance via `session.run()`.
 * 2. Session Persistence & Restoration: Stores and restores `app_session_uuid` across page refreshes.
 *    Calls `attach(uuid)` followed by `session.refresh()` to validate TTL.
 * 3. Expiration & Error Handling: Gracefully catches expired tokens/sessions and notifies the user.
 * 4. Conversational Continuity: Supplies strict anti-reintroduction directives on follow-up turns.
 */

import { pushNotification } from './notificationStore';

export interface AnnaStreamChunkObject {
  delta?: string;
  content?: string;
  text?: string;
  [key: string]: unknown;
}

export type AnnaStreamChunk = string | AnnaStreamChunkObject;

export interface AnnaExperimentState {
  experiment_type?: string;
  current_metrics?: {
    speed?: number | string;
    angle?: number | string;
    energy?: number | string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface AnnaSession {
  uuid?: string;
  app_session_uuid?: string;
  id?: string;
  run: (
    payload: { content: string; systemPrompt?: string } | string
  ) => Promise<unknown> | AsyncIterable<AnnaStreamChunk> | ReadableStream<unknown>;
  refresh: () => Promise<unknown>;
}

export interface AnnaAgentRuntime {
  session: {
    (options?: { submode?: string; systemPrompt?: string; [key: string]: unknown }): Promise<AnnaSession> | AnnaSession;
    attach: (uuid: string) => Promise<AnnaSession> | AnnaSession;
  };
}

// In-memory cache of active session instances keyed by chatId
const activeSessionMap = new Map<string, AnnaSession>();

/**
 * Check if the host Anna runtime has agent capabilities
 */
export function getAnnaRuntime(): AnnaAgentRuntime | null {
  if (typeof window === 'undefined') return null;
  const anyWindow = window as unknown as { anna?: { agent?: AnnaAgentRuntime } };
  if (anyWindow.anna?.agent?.session) {
    return anyWindow.anna.agent;
  }
  return null;
}

export function isAnnaAgentAvailable(): boolean {
  return Boolean(getAnnaRuntime());
}

/**
 * System prompt baseline with strict continuity rules
 */
export const ANNA_SYSTEM_PROMPT = `You are Professor Nova, an inspiring AI STEM mentor and physics guide at NeuroLab AI.
Help learners understand physics, mathematics, science, and engineering through clear Socratic explanations and active guided exploration.
Crucial conversation rule: Maintain full context and continuity with prior messages and active experiment metrics. Do NOT repeat introductory greetings or re-introduce yourself on follow-up questions within the same thread.`;

/**
 * Get an existing active session or restore from app_session_uuid, or mint a new session
 */
export async function getOrCreateAnnaSession(
  chatId: string,
  savedUuid?: string,
  onUuidAssigned?: (uuid: string) => void
): Promise<AnnaSession | null> {
  const anna = getAnnaRuntime();
  if (!anna) return null;

  // 1. Check in-memory active session cache
  const cached = activeSessionMap.get(chatId);
  if (cached) {
    return cached;
  }

  // 2. Try restoring from stored app_session_uuid across page refreshes
  if (savedUuid) {
    try {
      const attached = await anna.session.attach(savedUuid);
      if (attached) {
        // Validate TTL and re-mint capability tokens
        await attached.refresh();
        activeSessionMap.set(chatId, attached);
        return attached;
      }
    } catch (err) {
      console.warn(`[AnnaAgent] Failed to restore session ${savedUuid} (expired or invalid):`, err);
      pushNotification('Previous AI session expired. Starting a fresh conversation thread.', 'info');
    }
  }

  // 3. Mint brand new session only when explicitly needed
  try {
    const newSession = await anna.session({
      submode: 'auto',
      systemPrompt: ANNA_SYSTEM_PROMPT,
    });

    const mintedUuid = newSession.uuid || newSession.app_session_uuid || newSession.id;
    if (mintedUuid && onUuidAssigned) {
      onUuidAssigned(mintedUuid);
    }

    activeSessionMap.set(chatId, newSession);
    return newSession;
  } catch (err) {
    console.error('[AnnaAgent] Error minting new Anna agent session:', err);
    return null;
  }
}

/**
 * Reset / clear session for a specific chat ID (e.g. when user clicks "New Chat")
 */
export function resetAnnaSession(chatId: string): void {
  activeSessionMap.delete(chatId);
}

/**
 * Run a conversational turn using session.run() with continuity directives and experiment anchoring
 */
export async function runAnnaTurn(
  session: AnnaSession,
  userMessage: string,
  isFollowUp: boolean,
  experimentState: AnnaExperimentState | null | undefined,
  onToken: (token: string) => void
): Promise<string> {
  // Build contextual turn prompt
  let experimentContext = '';
  if (experimentState) {
    const type = experimentState.experiment_type || 'Simple Pendulum';
    const metrics = experimentState.current_metrics || {};
    experimentContext = `\n[Active Experiment: ${type} | Speed: ${metrics.speed ?? 'N/A'} m/s | Angle: ${metrics.angle ?? 'N/A'}° | Energy: ${metrics.energy ?? 'N/A'} J]`;
  }

  // Prevent repetitive greetings on follow-up turns
  const perTurnDirective = isFollowUp
    ? `CRITICAL CONVERSATION CONTINUITY: This is an ongoing discussion. Do NOT repeat introductory greetings or re-introduce yourself. Answer directly and concisely, building on prior messages and active experiment context.`
    : `Introduce yourself briefly as Professor Nova and welcome the student to the active experiment.`;

  const payload = {
    content: `${userMessage}${experimentContext}`,
    systemPrompt: `${ANNA_SYSTEM_PROMPT}\n\n${perTurnDirective}`
  };

  let fullResponse = '';

  const runResult = await session.run(payload);

  const isAsyncIterable = (val: unknown): val is AsyncIterable<AnnaStreamChunk> =>
    typeof val === 'object' &&
    val !== null &&
    typeof (val as Record<symbol, unknown>)[Symbol.asyncIterator] === 'function';

  const isReadableStream = (val: unknown): val is ReadableStream<Uint8Array | string> =>
    typeof val === 'object' &&
    val !== null &&
    typeof (val as { getReader?: unknown }).getReader === 'function';

  // Handle AsyncIterable stream chunks
  if (isAsyncIterable(runResult)) {
    for await (const chunk of runResult) {
      const text = typeof chunk === 'string'
        ? chunk
        : (chunk.delta || chunk.content || chunk.text || '');
      if (text) {
        fullResponse += text;
        onToken(text);
      }
    }
  } else if (isReadableStream(runResult)) {
    const reader = runResult.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = typeof value === 'string' ? value : decoder.decode(value);
      if (text) {
        fullResponse += text;
        onToken(text);
      }
    }
  } else if (runResult) {
    const obj = typeof runResult === 'object' ? (runResult as AnnaStreamChunkObject) : null;
    const text = typeof runResult === 'string'
      ? runResult
      : (obj?.content || obj?.text || JSON.stringify(runResult));
    fullResponse = text;
    onToken(text);
  }

  return fullResponse;
}
