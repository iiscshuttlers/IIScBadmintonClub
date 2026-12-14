/**
 * Practice mode for new umpires: the sample match, the rule tips, the tip for
 * the score on the board and the rules quiz. Pure: no React, no Supabase.
 *
 * The practice match runs on the real scoring engine with its network writes
 * switched off (UmpireEngine `practice`), so nothing here is ever saved.
 */
import { defaultCap, gamesToWin } from "@/lib/badmintonScore";
import type { BwfMatchState } from "@/types/umpire";

export const PRACTICE_POINTS_TO_WIN = 21;
/** The club's cap: at 29-all the next point wins, 30-29 (lib/badmintonScore). */
export const PRACTICE_CAP = defaultCap(PRACTICE_POINTS_TO_WIN);
/** Leading score that calls the interval in a 21-point game. */
export const PRACTICE_INTERVAL_AT = 11;

/** Every practice match id starts with this, so it can't be mistaken for a real one. */
export const PRACTICE_ID_PREFIX = "practice-";

export function isPracticeMatchId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(PRACTICE_ID_PREFIX);
}

/** BWF 10.1 / 11.1: serve from the right court on an even score, the left on an odd one. */
export function serviceCourt(serverScore: number): "right" | "left" {
  return serverScore % 2 === 0 ? "right" : "left";
}

/** A sample match already in play: Asha (and Meera) against Ravi (and Kiran). */
export function buildPracticeMatch({
  doubles,
  userId,
  userName,
  newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)),
}: {
  doubles: boolean;
  userId: string;
  userName: string;
  newId?: () => string;
}): BwfMatchState {
  return {
    id: `${PRACTICE_ID_PREFIX}${newId()}`,
    umpireId: userId,
    umpireName: userName,
    isFriendly: true,
    isTournamentMatch: false,
    tournament: "Practice match",
    matchNumber: "Practice",
    category: doubles ? "Doubles" : "Singles",
    pointsToWin: PRACTICE_POINTS_TO_WIN,
    bestOfSets: 3,
    goldenPoint: PRACTICE_CAP,
    t1: doubles
      ? { p1Id: "practice-asha", p1Name: "Asha", p2Id: "practice-meera", p2Name: "Meera", score: 0, games: 0 }
      : { p1Id: "practice-asha", p1Name: "Asha", score: 0, games: 0 },
    t2: doubles
      ? { p1Id: "practice-ravi", p1Name: "Ravi", p2Id: "practice-kiran", p2Name: "Kiran", score: 0, games: 0 }
      : { p1Id: "practice-ravi", p1Name: "Ravi", score: 0, games: 0 },
    serverTeam: 1,
    serverPlayerIndex: 0,
    receiverPlayerIndex: 0,
    t1LastServedBy: 1,
    t2LastServedBy: 1,
    // At 0-0 the server and the receiver both stand in their right courts.
    t1RightCourt: 0,
    t2RightCourt: 0,
    endsSwapped: false,
    pointLog: [],
    status: "playing",
    setsHistory: [],
  };
}

// ── Tips ────────────────────────────────────────────────────────────────────

export interface PracticeTip {
  id: string;
  title: string;
  body: string;
}

export const PRACTICE_TIPS: readonly PracticeTip[] = [
  {
    id: "service-court",
    title: "Which service court",
    body:
      "The server serves from the right service court when their side's score is even (0, 2, 4…) and from the left when it is odd. " +
      "In doubles, only the serving side swaps courts, and only when it wins the rally. The court picture in the app follows this for you.",
  },
  {
    id: "interval",
    title: "Interval at 11",
    body:
      "When the leading score reaches 11, call \"Interval\": up to 60 seconds. Between games there is an interval of up to 2 minutes, and the players change ends.",
  },
  {
    id: "deciding-game",
    title: "Change ends in the deciding game",
    body:
      "In the deciding game (the third), the players also change ends when the leading score reaches 11. The app shows the Change Ends screen at that point.",
  },
  {
    id: "deuce",
    title: "Deuce at 20-all",
    body: "At 20-all, a side must lead by 2 points to win the game: 22-20, 23-21 and so on.",
  },
  {
    id: "golden-point",
    title: "Golden point at 29-all",
    body: `At 29-all the next point wins the game, 30-29. The club caps games at ${PRACTICE_CAP}, so no game goes past ${PRACTICE_CAP}.`,
  },
  {
    id: "lets",
    title: "Lets",
    body:
      "A let replays the rally and the score does not change. Typical lets: the receiver was not ready and did not try to return, " +
      "the shuttle got caught on the net after the serve passed it, or something came onto the court. Tap Let.",
  },
  {
    id: "service-faults",
    title: "Service faults",
    body:
      "Common service faults: hitting the shuttle above 1.15 m, a foot off the floor or touching a line, a delayed or broken serve. " +
      "The point and the serve go to the other side. Tap Service fault.",
  },
  {
    id: "cards",
    title: "Cards",
    body:
      "Yellow is a warning. Red is a fault: the point goes to the other side. Black means disqualification: the match ends and the other side wins. " +
      "Call the referee before showing a red or black card.",
  },
  {
    id: "retirement",
    title: "Retirement",
    body:
      "If a player cannot go on (injury or illness), record a retirement. The other side wins and the result shows \"ret.\" next to the score.",
  },
];

/** The board as the tip sees it (a slice of BwfMatchState). */
export interface PracticeBoard {
  status: BwfMatchState["status"];
  t1: { score: number; games: number; p1Name?: string; p2Name?: string };
  t2: { score: number; games: number; p1Name?: string; p2Name?: string };
  serverTeam: 1 | 2;
  pointsToWin: number;
  bestOfSets: number;
  goldenPoint: number;
  /** Who serves now, when known. */
  serverName?: string;
}

export interface BoardTip {
  /** The PRACTICE_TIPS entry it belongs to. */
  tipId: string;
  text: string;
}

/** The rule that matters at the score on the board. */
export function practiceTipFor(board: PracticeBoard): BoardTip {
  const { t1, t2 } = board;
  if (board.status === "finished") {
    return {
      tipId: "retirement",
      text: "Match over. In a real match you would check the score and save the result now. In practice nothing is saved.",
    };
  }
  const cap = board.goldenPoint || defaultCap(board.pointsToWin);
  const deuceAt = board.pointsToWin - 1;
  const high = Math.max(t1.score, t2.score);
  const low = Math.min(t1.score, t2.score);

  if (t1.score === t2.score && cap > board.pointsToWin && t1.score === cap - 1) {
    return { tipId: "golden-point", text: `${t1.score}-all: golden point. The next rally wins the game, ${cap}-${cap - 1}.` };
  }
  if (t1.score === t2.score && t1.score >= deuceAt && t1.score > 0) {
    return { tipId: "deuce", text: `${t1.score}-all (deuce): a side must now lead by 2 to win the game.` };
  }
  if (high >= board.pointsToWin && high - low === 1) {
    return { tipId: "deuce", text: "Game point with a 1-point lead: one more point and the game is won." };
  }
  const intervalAt = Math.ceil(board.pointsToWin / 2);
  if (high === intervalAt && low < intervalAt) {
    const need = gamesToWin(board.bestOfSets);
    const deciding = board.bestOfSets > 1 && t1.games === need - 1 && t2.games === need - 1;
    return deciding
      ? { tipId: "deciding-game", text: `Deciding game and the leading score is ${intervalAt}: interval, and the players change ends.` }
      : { tipId: "interval", text: `The leading score reached ${intervalAt}: call "Interval" (up to 60 seconds).` };
  }
  const serverScore = board.serverTeam === 1 ? t1.score : t2.score;
  const court = serviceCourt(serverScore);
  const who = board.serverName?.trim() || `Side ${board.serverTeam}`;
  return {
    tipId: "service-court",
    text: `${who} serves from the ${court} service court: their score, ${serverScore}, is ${serverScore % 2 === 0 ? "even" : "odd"}.`,
  };
}

// ── Quiz ────────────────────────────────────────────────────────────────────

export interface QuizQuestion {
  id: string;
  question: string;
  options: readonly string[];
  /** Index into options. */
  answer: number;
  explanation: string;
}

export const PRACTICE_QUIZ: readonly QuizQuestion[] = [
  {
    id: "serve-odd",
    question: "The serving side has 7 points. Which service court does the server serve from?",
    options: ["The right service court", "The left service court", "Either, the server chooses"],
    answer: 1,
    explanation: "An odd score serves from the left court; an even score (including 0) from the right.",
  },
  {
    id: "interval",
    question: "In the first game the score reaches 11-6. What do you call?",
    options: ["Nothing, play on", "Interval: up to 60 seconds", "Change ends"],
    answer: 1,
    explanation: "When the leading score reaches 11 there is an interval of up to 60 seconds. Ends change only in the deciding game.",
  },
  {
    id: "deciding-ends",
    question: "Games are one each. When do the players change ends in the third game?",
    options: ["They don't", "When the leading score reaches 11", "At 15 points"],
    answer: 1,
    explanation: "In the deciding game the players change ends when the leading score reaches 11, at the interval.",
  },
  {
    id: "deuce",
    question: "It is 20-all in a game to 21. What score wins the game?",
    options: ["21-20", "22-20", "The next point, whatever the score"],
    answer: 1,
    explanation: "From 20-all a side must lead by 2, so 22-20 (or 23-21 and so on) wins.",
  },
  {
    id: "golden-point",
    question: "It is 29-all. What happens next?",
    options: ["Play on until someone leads by 2", "The next point wins the game, 30-29", "The game is replayed"],
    answer: 1,
    explanation: `At 29-all the side that scores the 30th point wins the game. The club caps games at ${PRACTICE_CAP}.`,
  },
  {
    id: "let",
    question: "The receiver was not ready and did not try to return the serve. What do you call?",
    options: ["Point to the server", "Let: the rally is replayed", "Service fault"],
    answer: 1,
    explanation: "Serving before the receiver is ready is a let if the receiver makes no attempt to return. The score does not change.",
  },
  {
    id: "service-fault",
    question: "The server hits the shuttle above 1.15 m from the floor. What do you call?",
    options: ["Let", "Service fault: point and serve to the other side", "A warning only"],
    answer: 1,
    explanation: "The whole shuttle must be below 1.15 m when it is hit. It is a service fault, so the receiving side wins the rally.",
  },
  {
    id: "red-card",
    question: "A player is shown a red card. What does it mean?",
    options: ["A warning, no point", "A fault: the point goes to the other side", "Disqualification"],
    answer: 1,
    explanation: "Yellow is a warning, red is a fault (point to the opponents) and black is disqualification.",
  },
];

/** How many answers are right. `answers[i]` is the chosen option, or null. */
export function scoreQuiz(
  answers: readonly (number | null | undefined)[],
  questions: readonly QuizQuestion[] = PRACTICE_QUIZ,
): { correct: number; total: number } {
  const correct = questions.reduce((sum, q, i) => sum + (answers[i] === q.answer ? 1 : 0), 0);
  return { correct, total: questions.length };
}

/** A line under the final score. */
export function quizVerdict(correct: number, total: number): string {
  if (total > 0 && correct === total) return "Full marks. You're ready to umpire.";
  if (correct >= Math.ceil(total * 0.75)) return "Nearly there. Read the explanations for the ones you missed.";
  return "Read the tips, then try again.";
}
