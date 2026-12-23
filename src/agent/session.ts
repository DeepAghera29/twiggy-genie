import { one, run } from '../db.js';
import { newId } from '../util.js';

export interface PendingConfirmation {
  kind: 'confirm_order' | 'extra_confirm';
  confirmationId: string;
  subtotal: number;
  total: number;
}

export interface Suggestion {
  dishId: string;
  quantity: number;
  name: string;
}

export interface ClarifyState {
  question: string;
  quantityTarget?: number | null;
  suggestion?: Suggestion;
  groupTarget?: boolean;
}

export interface AgentState {
  pending?: PendingConfirmation;
  clarify?: ClarifyState;
  lastOrderId?: string;
  turns: number;
}

interface SessionRow {
  id: string;
  user_id: string;
  state: string;
  created_at: string;
  updated_at: string;
}

export function createSession(userId: string): string {
  const id = newId('cht');
  const now = new Date().toISOString();
  run(
    'INSERT INTO chat_sessions (id,user_id,state,created_at,updated_at) VALUES (?,?,?,?,?)',
    id,
    userId,
    JSON.stringify({ turns: 0 }),
    now,
    now,
  );
  return id;
}

export function loadSession(
  sessionId: string | undefined,
  userId: string,
): { id: string; state: AgentState } {
  if (sessionId) {
    const row = one<SessionRow>('SELECT * FROM chat_sessions WHERE id = ?', sessionId);
    if (row && row.user_id === userId) {
      let state: AgentState;
      try {
        state = JSON.parse(row.state) as AgentState;
      } catch {
        state = { turns: 0 };
      }
      return { id: row.id, state: { ...state, turns: state.turns ?? 0 } };
    }
    if (row && row.user_id !== userId) {
      throw new Error('SESSION_FORBIDDEN');
    }
  }
  const id = createSession(userId);
  return { id, state: { turns: 0 } };
}

export function saveSession(sessionId: string, state: AgentState): void {
  run(
    'UPDATE chat_sessions SET state = ?, updated_at = ? WHERE id = ?',
    JSON.stringify(state),
    new Date().toISOString(),
    sessionId,
  );
}
