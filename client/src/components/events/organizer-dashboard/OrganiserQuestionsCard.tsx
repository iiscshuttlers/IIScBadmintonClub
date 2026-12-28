import { useState } from "react";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, MessageCircleQuestion, Pin, PinOff } from "lucide-react";
import { useRefreshTournamentQuestions, useTournamentQuestions } from "@/hooks/queries/useTournamentQuestions";
import { formatRelative } from "@/lib/dates";
import { ANSWER_MAX, answerError, groupForManager, type TournamentQuestion } from "@/lib/tournamentQuestions";
import { answerTournamentQuestion, setTournamentQuestionState } from "@/services/tournament/tournamentInfo";

/**
 * Organiser view: questions players asked about the tournament. Answer one
 * (the asker gets an in-app + push alert), pin an answer to show it to
 * everyone as Q&A on the Overview tab, or hide a question. Hidden when there
 * are no questions (or the feature isn't on yet).
 */
export function OrganiserQuestionsCard({ tournamentId }: { tournamentId: string }) {
  const { data } = useTournamentQuestions(tournamentId);
  const [showAnswered, setShowAnswered] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  if (!data?.available || !data.canManage) return null;
  const list = Array.isArray(data.questions) ? data.questions : [];
  if (list.length === 0) return null;
  const { waiting, answered, hidden } = groupForManager(list);

  return (
    <section
      aria-labelledby="organiser-questions-heading"
      data-testid="organiser-questions"
      className={`rounded-2xl border bg-card p-4 space-y-3 ${waiting.length ? "border-primary/40" : "border-border"}`}
    >
      <h3 id="organiser-questions-heading" className="flex items-center gap-2 text-sm font-black text-foreground">
        <MessageCircleQuestion className="w-4 h-4 text-primary" aria-hidden /> Questions from players
        {waiting.length > 0 && (
          <span className="ml-auto rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-black text-primary">
            {waiting.length} to answer
          </span>
        )}
      </h3>

      {waiting.length > 0 && (
        <ul className="space-y-2">
          {waiting.map((q) => (
            <QuestionRow key={q.id} q={q} />
          ))}
        </ul>
      )}

      {answered.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showAnswered}
            onClick={() => setShowAnswered((v) => !v)}
            className="min-h-[36px] text-xs font-bold text-primary"
          >
            {showAnswered ? "Hide answered" : `Answered (${answered.length})`}
          </button>
          {showAnswered && (
            <ul className="mt-2 space-y-2">
              {answered.map((q) => (
                <QuestionRow key={q.id} q={q} />
              ))}
            </ul>
          )}
        </div>
      )}

      {hidden.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showHidden}
            onClick={() => setShowHidden((v) => !v)}
            className="min-h-[36px] text-xs font-bold text-muted-foreground"
          >
            {showHidden ? "Hide hidden questions" : `Hidden (${hidden.length})`}
          </button>
          {showHidden && (
            <ul className="mt-2 space-y-2">
              {hidden.map((q) => (
                <QuestionRow key={q.id} q={q} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function QuestionRow({ q }: { q: TournamentQuestion }) {
  const refresh = useRefreshTournamentQuestions();
  const [editing, setEditing] = useState(!q.answer && !q.hidden);
  const [text, setText] = useState(q.answer ?? "");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const answer = (pin: boolean) => {
    const err = answerError(text);
    if (err) return void toast.error(err);
    void run(async () => {
      await answerTournamentQuestion(q.id, text, pin ? true : undefined);
      setEditing(false);
    }, q.answer ? "Answer updated" : pin ? "Answered and pinned for everyone" : "Answered: the player was notified");
  };

  return (
    <li className={`rounded-xl border border-border p-3 ${q.hidden ? "opacity-70" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[11px] text-muted-foreground">
        <span className="font-bold text-soft">{q.asker_name ?? "A player"}</span>
        <span>
          {formatRelative(q.created_at)}
          {q.pinned && " · pinned"}
          {q.hidden && " · hidden"}
        </span>
      </div>
      <p className="mt-1 text-sm font-bold text-foreground whitespace-pre-wrap break-words">{q.question}</p>

      {editing ? (
        <div className="mt-2 space-y-2">
          <label htmlFor={`answer-${q.id}`} className="sr-only">
            Answer
          </label>
          <textarea
            id={`answer-${q.id}`}
            value={text}
            maxLength={ANSWER_MAX}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            placeholder="Your answer"
            className="w-full rounded-xl border border-border-strong bg-muted px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/40"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={() => answer(false)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-primary px-3 text-xs font-black text-primary-foreground disabled:opacity-50"
            >
              {busy && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
              {q.answer ? "Save answer" : "Answer"}
            </button>
            {!q.answer && (
              <button
                type="button"
                disabled={busy || !text.trim()}
                onClick={() => answer(true)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-primary/40 px-3 text-xs font-bold text-primary disabled:opacity-50"
              >
                <Pin className="w-3 h-3" aria-hidden /> Answer and pin
              </button>
            )}
            {q.answer && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setText(q.answer ?? "");
                  setEditing(false);
                }}
                className="min-h-[36px] rounded-lg border border-border px-3 text-xs font-bold text-soft"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        q.answer && <p className="mt-1 text-sm text-soft whitespace-pre-wrap break-words">{q.answer}</p>
      )}

      <div className="mt-2 flex flex-wrap gap-3 text-xs">
        {q.answer && !editing && !q.hidden && (
          <button type="button" disabled={busy} onClick={() => setEditing(true)} className="min-h-[32px] font-bold text-primary">
            Edit answer
          </button>
        )}
        {q.answer && !q.hidden && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => setTournamentQuestionState(q.id, { pinned: !q.pinned }),
                q.pinned ? "Unpinned: only the asker sees it now" : "Pinned: everyone sees it on the Overview tab",
              )
            }
            className="inline-flex min-h-[32px] items-center gap-1 font-bold text-primary"
          >
            {q.pinned ? <PinOff className="w-3 h-3" aria-hidden /> : <Pin className="w-3 h-3" aria-hidden />}
            {q.pinned ? "Unpin" : "Pin for everyone"}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => setTournamentQuestionState(q.id, { hidden: !q.hidden }), q.hidden ? "Question shown again" : "Question hidden")}
          className="inline-flex min-h-[32px] items-center gap-1 font-bold text-muted-foreground"
        >
          {q.hidden ? <Eye className="w-3 h-3" aria-hidden /> : <EyeOff className="w-3 h-3" aria-hidden />}
          {q.hidden ? "Unhide" : "Hide"}
        </button>
      </div>
    </li>
  );
}
