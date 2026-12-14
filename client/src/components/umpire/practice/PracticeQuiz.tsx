import { useState } from "react";
import { CheckCircle2, ListChecks, RotateCcw, XCircle } from "lucide-react";
import { PRACTICE_QUIZ, quizVerdict, scoreQuiz } from "@/lib/umpirePractice";

/** The 8-question rules quiz: one question at a time, each with its explanation. */
export function PracticeQuiz() {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() => PRACTICE_QUIZ.map(() => null));
  const total = PRACTICE_QUIZ.length;

  const restart = () => {
    setAnswers(PRACTICE_QUIZ.map(() => null));
    setIndex(0);
  };

  if (index >= total) {
    const { correct } = scoreQuiz(answers);
    return (
      <div className="space-y-3">
        <div className="rounded-2xl border border-border bg-card p-5 text-center">
          <ListChecks className="mx-auto h-8 w-8 text-primary" aria-hidden />
          <p className="mt-2 text-3xl font-black text-foreground" aria-live="polite">
            {correct} of {total}
          </p>
          <p className="mt-1 text-sm font-bold text-soft">{quizVerdict(correct, total)}</p>
          <button
            type="button"
            onClick={restart}
            className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground hover:bg-primary/90 transition"
          >
            <RotateCcw className="w-4 h-4" aria-hidden /> Try again
          </button>
        </div>
        <ol className="space-y-2">
          {PRACTICE_QUIZ.map((q, i) => {
            const right = answers[i] === q.answer;
            return (
              <li key={q.id} className="rounded-2xl border border-border bg-card p-3">
                <p className="flex items-start gap-2 text-sm font-bold text-foreground">
                  {right ? (
                    <CheckCircle2 className="mt-0.5 w-4 h-4 shrink-0 text-success" aria-label="Right" />
                  ) : (
                    <XCircle className="mt-0.5 w-4 h-4 shrink-0 text-danger" aria-label="Wrong" />
                  )}
                  {q.question}
                </p>
                {!right && (
                  <p className="mt-1 pl-6 text-xs font-bold text-success">Answer: {q.options[q.answer]}</p>
                )}
                <p className="mt-1 pl-6 text-xs text-muted-foreground">{q.explanation}</p>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  const q = PRACTICE_QUIZ[index];
  const chosen = answers[index];
  const answered = chosen !== null;

  const choose = (option: number) => {
    if (answered) return;
    setAnswers((prev) => prev.map((a, i) => (i === index ? option : a)));
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
          Question {index + 1} of {total}
        </p>
        <p className="text-[11px] font-bold text-muted-foreground">{scoreQuiz(answers).correct} right so far</p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${((index + (answered ? 1 : 0)) / total) * 100}%` }} />
      </div>
      <h3 className="mt-4 text-base font-black leading-snug text-foreground">{q.question}</h3>
      <div className="mt-3 space-y-2" role="group" aria-label="Answers">
        {q.options.map((option, i) => {
          const isRight = i === q.answer;
          const isChosen = i === chosen;
          const tone = !answered
            ? "border-border-strong bg-background/40 text-foreground hover:border-primary/60"
            : isRight
              ? "border-success bg-success/10 text-success"
              : isChosen
                ? "border-danger bg-danger/10 text-danger"
                : "border-border bg-background/40 text-muted-foreground";
          return (
            <button
              key={option}
              type="button"
              onClick={() => choose(i)}
              disabled={answered}
              aria-pressed={isChosen}
              className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-bold transition disabled:cursor-default ${tone}`}
            >
              {answered && isRight && <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden />}
              {answered && isChosen && !isRight && <XCircle className="w-4 h-4 shrink-0" aria-hidden />}
              <span>{option}</span>
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="mt-3 space-y-3" aria-live="polite">
          <p className={`text-sm font-black ${chosen === q.answer ? "text-success" : "text-danger"}`}>
            {chosen === q.answer ? "Right." : "Not quite."}
          </p>
          <p className="text-sm leading-relaxed text-soft">{q.explanation}</p>
          <button
            type="button"
            onClick={() => setIndex((i) => i + 1)}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-black text-primary-foreground hover:bg-primary/90 transition sm:w-auto"
          >
            {index + 1 < total ? "Next question" : "See your score"}
          </button>
        </div>
      )}
    </div>
  );
}
