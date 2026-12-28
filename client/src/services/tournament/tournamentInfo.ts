/**
 * Tournament info and questions to the organisers (migration 20261222100000).
 * Everything goes through server functions, which check rights themselves:
 *   set_tournament_info            managers save tournaments.info
 *   get_tournament_questions       anyone (pinned Q&A), own questions, managers all
 *   ask_tournament_question        signed-in members
 *   withdraw_tournament_question   the asker, before an answer
 *   answer_tournament_question     managers (first answer alerts the asker)
 *   set_tournament_question_state  managers pin / hide
 *
 * The functions are newer than the generated types, so they're called
 * untyped. Until the migration is applied PostgREST answers PGRST202 ("no such
 * function"); readers then report `available: false` and the screens hide.
 */
import { supabase } from "@/lib/supabase";
import { EMPTY_QUESTIONS, parseQuestionsPayload, type TournamentQuestionsState } from "@/lib/tournamentQuestions";
import { parseTournamentInfo, type TournamentInfo } from "@/lib/tournamentInfo";

export type RpcError = { message: string; code?: string };
const untyped = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;
};

/** "Not applied yet": missing function, table or column. */
export function isFeatureOff(error: RpcError | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST204", "PGRST205", "42883", "42P01", "42703"].includes(error.code ?? "");
}

/** Server messages are written for people; a missing function gets a plain one. */
function fail(error: RpcError): never {
  if (isFeatureOff(error)) throw new Error("This isn't available yet. Try again after the next update.");
  throw new Error(error.message || "Something went wrong");
}

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await untyped.rpc(fn, args);
  if (error) fail(error);
  return data;
}

// ── Info ───────────────────────────────────────────────────────────────────

/** Saves the cleaned info; returns what the server stored. */
export async function saveTournamentInfo(tournamentId: string, info: TournamentInfo): Promise<TournamentInfo> {
  const data = await call("set_tournament_info", { p_tournament_id: tournamentId, p_info: parseTournamentInfo(info) });
  return parseTournamentInfo(data);
}

// ── Questions ──────────────────────────────────────────────────────────────

export async function fetchTournamentQuestions(tournamentId: string): Promise<TournamentQuestionsState> {
  const { data, error } = await untyped.rpc("get_tournament_questions", { p_tournament_id: tournamentId });
  if (isFeatureOff(error)) return EMPTY_QUESTIONS;
  if (error) throw new Error(error.message);
  return parseQuestionsPayload(data);
}

export async function askTournamentQuestion(tournamentId: string, question: string): Promise<void> {
  await call("ask_tournament_question", { p_tournament_id: tournamentId, p_question: question.trim() });
}

export async function withdrawTournamentQuestion(questionId: string): Promise<void> {
  await call("withdraw_tournament_question", { p_question_id: questionId });
}

export async function answerTournamentQuestion(questionId: string, answer: string, pin?: boolean): Promise<void> {
  await call("answer_tournament_question", { p_question_id: questionId, p_answer: answer.trim(), p_pin: pin ?? null });
}

export async function setTournamentQuestionState(
  questionId: string,
  patch: { pinned?: boolean; hidden?: boolean },
): Promise<void> {
  await call("set_tournament_question_state", {
    p_question_id: questionId,
    p_pinned: patch.pinned ?? null,
    p_hidden: patch.hidden ?? null,
  });
}
