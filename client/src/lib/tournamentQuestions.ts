/**
 * Questions to the organisers (tournament_questions, migration 20261222100000).
 * Limits match the server: a question is 3 to 500 characters, an answer up to
 * 1000, and a member may have at most 5 waiting for an answer per tournament.
 */

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;
export const ANSWER_MAX = 1000;
export const MAX_OPEN_QUESTIONS = 5;

export interface TournamentQuestion {
  id: string;
  question: string;
  answer: string | null;
  answered_at: string | null;
  pinned: boolean;
  hidden: boolean;
  created_at: string;
  /** Asked by the viewer. */
  mine: boolean;
  /** Managers only. */
  asker_name?: string | null;
}

export interface TournamentQuestionsState {
  /** false until the migration is applied (the section hides). */
  available: boolean;
  canManage: boolean;
  canAsk: boolean;
  /** The viewer's questions still waiting for an answer. */
  openMine: number;
  questions: TournamentQuestion[];
}

export const EMPTY_QUESTIONS: TournamentQuestionsState = {
  available: false,
  canManage: false,
  canAsk: false,
  openMine: 0,
  questions: [],
};

/** Why a question can't be sent yet, or null when it can. */
export function questionError(text: string, openMine = 0): string | null {
  const len = text.trim().length;
  if (openMine >= MAX_OPEN_QUESTIONS) {
    return `You have ${MAX_OPEN_QUESTIONS} questions waiting for an answer. Ask more once the organisers reply.`;
  }
  if (len < QUESTION_MIN) return "Write your question first.";
  if (len > QUESTION_MAX) return `Keep it under ${QUESTION_MAX} characters.`;
  return null;
}

export function answerError(text: string): string | null {
  const len = text.trim().length;
  if (len === 0) return "Write an answer first.";
  if (len > ANSWER_MAX) return `Keep it under ${ANSWER_MAX} characters.`;
  return null;
}

/** Public Q&A: pinned, answered and not hidden; newest answer first. */
export function pinnedQuestions(list: readonly TournamentQuestion[]): TournamentQuestion[] {
  return list
    .filter((q) => q.pinned && !q.hidden && !!q.answer)
    .sort((a, b) => (b.answered_at ?? b.created_at).localeCompare(a.answered_at ?? a.created_at));
}

/** The viewer's own questions that aren't already shown in the public Q&A; newest first. */
export function myOtherQuestions(list: readonly TournamentQuestion[]): TournamentQuestion[] {
  return list
    .filter((q) => q.mine && !(q.pinned && !q.hidden && q.answer))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export interface ManagerQuestionGroups {
  /** Waiting for an answer, oldest first (answer those first). */
  waiting: TournamentQuestion[];
  /** Answered, newest answer first. */
  answered: TournamentQuestion[];
  hidden: TournamentQuestion[];
}

export function groupForManager(list: readonly TournamentQuestion[]): ManagerQuestionGroups {
  const waiting = list.filter((q) => !q.hidden && !q.answer).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const answered = list
    .filter((q) => !q.hidden && !!q.answer)
    .sort((a, b) => (b.answered_at ?? b.created_at).localeCompare(a.answered_at ?? a.created_at));
  const hidden = list.filter((q) => q.hidden).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { waiting, answered, hidden };
}

/** Normalises the get_tournament_questions payload (plain objects only: the query cache is persisted). */
export function parseQuestionsPayload(data: unknown): TournamentQuestionsState {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const rows = Array.isArray(d.questions) ? d.questions : [];
  const questions: TournamentQuestion[] = rows
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && typeof (r as { id?: unknown }).id === "string")
    .map((r) => ({
      id: String(r.id),
      question: typeof r.question === "string" ? r.question : "",
      answer: typeof r.answer === "string" && r.answer.trim() ? r.answer : null,
      answered_at: typeof r.answered_at === "string" ? r.answered_at : null,
      pinned: r.pinned === true,
      hidden: r.hidden === true,
      created_at: typeof r.created_at === "string" ? r.created_at : "",
      mine: r.mine === true,
      asker_name: typeof r.asker_name === "string" ? r.asker_name : null,
    }));
  return {
    available: true,
    canManage: d.can_manage === true,
    canAsk: d.can_ask === true,
    openMine: typeof d.open_mine === "number" ? d.open_mine : 0,
    questions,
  };
}
