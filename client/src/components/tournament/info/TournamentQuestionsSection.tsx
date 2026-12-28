import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Loader2, LogIn, MessageCircleQuestion, Send } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { useRefreshTournamentQuestions, useTournamentQuestions } from "@/hooks/queries/useTournamentQuestions";
import { formatRelative } from "@/lib/dates";
import { rememberReturnUrl } from "@/lib/returnUrl";
import { tournamentPath } from "@/lib/tournamentRoutes";
import {
  MAX_OPEN_QUESTIONS,
  QUESTION_MAX,
  groupForManager,
  myOtherQuestions,
  pinnedQuestions,
  questionError,
  type TournamentQuestion,
} from "@/lib/tournamentQuestions";
import { askTournamentQuestion, withdrawTournamentQuestion } from "@/services/tournament/tournamentInfo";

/**
 * Overview tab: questions to the organisers.
 *  - Everyone (signed out too) sees answers the organisers pinned as Q&A.
 *  - Signed-in members ask (up to 5 waiting at a time) and see their own
 *    questions with the answers.
 *  - Managers get a pointer to the organiser view, where they answer.
 * Hidden until the migration is applied, and for signed-out visitors when
 * there's nothing pinned.
 */
export function TournamentQuestionsSection({ tournamentId, status }: { tournamentId: string; status: string | null }) {
  const { session } = useAuth();
  const { confirm } = useConfirm();
  const { data } = useTournamentQuestions(tournamentId);
  const refresh = useRefreshTournamentQuestions();
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  if (!data?.available) return null;
  const list = Array.isArray(data.questions) ? data.questions : [];
  const pinned = pinnedQuestions(list);
  const mine = myOtherQuestions(list);
  const waitingForManagers = data.canManage ? groupForManager(list).waiting.length : 0;
  const open = ["upcoming", "active"].includes((status ?? "").toLowerCase());

  if (!session) {
    if (pinned.length === 0) return null;
  } else if (!data.canAsk && !data.canManage && pinned.length === 0 && mine.length === 0) {
    return null;
  }

  const atLimit = data.openMine >= MAX_OPEN_QUESTIONS;
  const send = async () => {
    const err = questionError(text, data.openMine);
    if (err) return void toast.error(err);
    setBusy(true);
    try {
      await askTournamentQuestion(tournamentId, text);
      setText("");
      setAsking(false);
      toast.success("Sent to the organisers", { description: "You'll get a notification when they answer." });
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send your question");
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (q: TournamentQuestion) => {
    const ok = await confirm({
      title: "Withdraw this question?",
      description: "The organisers won't see it any more.",
      confirmLabel: "Withdraw",
      confirmVariant: "danger",
    });
    if (!ok) return;
    try {
      await withdrawTournamentQuestion(q.id);
      toast.success("Question withdrawn");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't withdraw it");
    }
  };

  return (
    <section
      aria-labelledby="tournament-questions-heading"
      data-testid="tournament-questions"
      className="bg-card rounded-3xl shadow-sm border border-border p-5 sm:p-6"
    >
      <h3 id="tournament-questions-heading" className="flex items-center gap-2 text-lg font-black text-foreground">
        <span className="p-2 bg-primary/15 rounded-xl">
          <MessageCircleQuestion className="w-4 h-4 text-primary" aria-hidden />
        </span>
        Questions and answers
      </h3>

      {data.canManage && (
        <p className="mt-3 rounded-2xl bg-muted/60 p-3 text-xs text-soft">
          {waitingForManagers > 0
            ? `${waitingForManagers} question${waitingForManagers === 1 ? "" : "s"} waiting for an answer. `
            : "You answer questions in the organiser view. "}
          <Link
            href={tournamentPath(tournamentId, null, { panel: "organizer" })}
            className="font-bold text-primary underline-offset-2 hover:underline"
          >
            Open the organiser view
          </Link>
        </p>
      )}

      {pinned.length > 0 && (
        <ul className="mt-4 space-y-4" aria-label="Answered questions">
          {pinned.map((q) => (
            <li key={q.id}>
              <p className="text-sm font-black text-foreground whitespace-pre-wrap break-words">{q.question}</p>
              <p className="mt-1 text-sm text-soft whitespace-pre-wrap break-words">{q.answer}</p>
            </li>
          ))}
        </ul>
      )}

      {session && mine.length > 0 && (
        <div className="mt-5">
          <h4 className="text-xs font-black uppercase tracking-wider text-muted-foreground">Your questions</h4>
          <ul className="mt-2 space-y-2">
            {mine.map((q) => (
              <li key={q.id} className="rounded-2xl border border-border p-3">
                <p className="text-sm font-bold text-foreground whitespace-pre-wrap break-words">{q.question}</p>
                {q.hidden ? (
                  <p className="mt-1 text-xs text-muted-foreground">The organisers hid this question.</p>
                ) : q.answer ? (
                  <p className="mt-1 text-sm text-soft whitespace-pre-wrap break-words">
                    <span className="font-black text-primary">Answer: </span>
                    {q.answer}
                  </p>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>Asked {formatRelative(q.created_at)} · waiting for an answer</span>
                    <button type="button" onClick={() => void withdraw(q)} className="min-h-[32px] font-bold text-danger">
                      Withdraw
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!session && open && (
        <Link
          href="/join"
          onClick={() => rememberReturnUrl(tournamentPath(tournamentId, "overview"))}
          className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-primary"
        >
          <LogIn className="w-4 h-4" aria-hidden /> Sign in to ask the organisers a question
        </Link>
      )}

      {session && data.canAsk && (
        <div className="mt-5">
          {atLimit ? (
            <p className="text-xs text-muted-foreground">
              You have {MAX_OPEN_QUESTIONS} questions waiting for an answer. You can ask more once the organisers reply.
            </p>
          ) : asking ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
              className="space-y-2"
            >
              <label htmlFor="tournament-question-text" className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
                Your question
              </label>
              <textarea
                id="tournament-question-text"
                value={text}
                maxLength={QUESTION_MAX}
                rows={3}
                onChange={(e) => setText(e.target.value)}
                placeholder="e.g. Can I play two doubles events?"
                className="w-full rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {text.trim().length}/{QUESTION_MAX} · only the organisers see it unless they pin the answer
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAsking(false);
                      setText("");
                    }}
                    className="min-h-[40px] rounded-xl border border-border px-3 text-xs font-bold text-soft"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || text.trim().length < 3}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-black text-primary-foreground disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Send className="w-3.5 h-3.5" aria-hidden />}
                    Send
                  </button>
                </span>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-primary/40 px-4 text-sm font-black text-primary hover:bg-primary/10"
            >
              <MessageCircleQuestion className="w-4 h-4" aria-hidden /> Ask the organisers
            </button>
          )}
        </div>
      )}
    </section>
  );
}
