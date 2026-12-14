import { useEffect, useMemo, useState } from "react";
import { BookOpen, GraduationCap, Lightbulb, ListChecks, RotateCcw, ShieldOff, Swords } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useUmpireStore } from "@/store/umpireStore";
import { serveInfo } from "@/lib/umpire/umpireStateLogic";
import { buildPracticeMatch, isPracticeMatchId, practiceTipFor } from "@/lib/umpirePractice";
import { PRACTICE_NOTHING_SAVED } from "@/hooks/useUmpireState";
import { UmpireEngine } from "../UmpireEngine";
import { PracticeTips } from "./PracticeTips";
import { PracticeQuiz } from "./PracticeQuiz";

type Section = "match" | "tips" | "quiz";

const SECTIONS: { key: Section; label: string; icon: typeof Swords }[] = [
  { key: "match", label: "Sample match", icon: Swords },
  { key: "tips", label: "Tips", icon: BookOpen },
  { key: "quiz", label: "Quiz", icon: ListChecks },
];

/**
 * Practice for new umpires: a sample match on the real umpire screen (the
 * engine in practice mode, so nothing reaches the server), the rule that
 * matters at the score on the board, the rule tips and an 8-question quiz.
 */
export function PracticeScreen() {
  const { session, profile } = useAuth();
  const [section, setSection] = useState<Section>("match");
  const [doubles, setDoubles] = useState(true);
  const [round, setRound] = useState(0);
  const userId = session?.user?.id ?? "practice-umpire";
  const userName = profile?.full_name || "Practice umpire";
  const userEmail = session?.user?.email ?? "";

  // A fresh sample for each restart or format change.
  const sample = useMemo(
    () => buildPracticeMatch({ doubles, userId, userName }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doubles, round, userId],
  );

  // The engine keeps the running score in the umpire store (one match at a time).
  const live = useUmpireStore((s) => (s.matchKey === sample.id ? s.match : null));
  const board = live ?? sample;
  const tip = practiceTipFor({ ...board, serverName: serveInfo(board).serverName });

  // Leave nothing behind in the shared store for the next real match.
  useEffect(
    () => () => {
      if (isPracticeMatchId(useUmpireStore.getState().matchKey)) useUmpireStore.getState().reset();
    },
    [],
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div role="status" className="rounded-2xl border border-warning/40 bg-warning/10 p-4">
        <p className="flex items-center gap-2 text-sm font-black text-warning">
          <ShieldOff className="w-4 h-4 shrink-0" aria-hidden />
          {PRACTICE_NOTHING_SAVED}
        </p>
        <p className="mt-1 text-xs text-foreground">
          Score a sample match on the real umpire screen, read the tips, then try the quiz. No one sees this match and no notifications go out.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1" role="tablist" aria-label="Practice">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = section === s.key;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(s.key)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-black transition ${
                active ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden />
              {s.label}
            </button>
          );
        })}
      </div>

      {section === "match" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Format">
              {[
                { value: false, label: "Singles" },
                { value: true, label: "Doubles" },
              ].map((f) => (
                <button
                  key={f.label}
                  type="button"
                  role="radio"
                  aria-checked={doubles === f.value}
                  onClick={() => setDoubles(f.value)}
                  className={`min-h-[44px] rounded-lg px-3 text-xs font-black transition ${
                    doubles === f.value ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRound((r) => r + 1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-strong px-3 text-xs font-black text-soft hover:bg-muted transition"
            >
              <RotateCcw className="w-4 h-4" aria-hidden /> Start again
            </button>
          </div>

          <div className="rounded-2xl border border-primary/30 bg-primary/5 p-3" aria-live="polite">
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-primary">
              <Lightbulb className="w-3.5 h-3.5" aria-hidden /> At this score
            </p>
            <p className="mt-1 text-sm font-bold text-foreground">{tip.text}</p>
            <button
              type="button"
              onClick={() => setSection("tips")}
              className="mt-1 min-h-[44px] text-xs font-bold text-primary hover:underline"
            >
              Read the rule
            </button>
          </div>

          <div className="relative overflow-hidden rounded-[2rem] border border-border-strong bg-card shadow-xl">
            <UmpireEngine
              key={sample.id}
              practice
              userId={userId}
              userEmail={userEmail}
              userName={userName}
              initialMatchState={sample}
              onClose={() => setRound((r) => r + 1)}
            />
          </div>
        </div>
      )}

      {section === "tips" && <PracticeTips highlightId={tip.tipId} />}

      {section === "quiz" && <PracticeQuiz />}

      <p className="flex items-center justify-center gap-1.5 pb-4 text-center text-[11px] text-muted-foreground">
        <GraduationCap className="w-3.5 h-3.5" aria-hidden />
        Ready? Offer to help on a tournament's page, or ask its organiser to add you as an umpire.
      </p>
    </div>
  );
}
