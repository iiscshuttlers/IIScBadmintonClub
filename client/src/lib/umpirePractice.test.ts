import { describe, expect, it } from "vitest";
import { computeAddPoint } from "@/lib/umpire/umpireMutations";
import {
  PRACTICE_CAP,
  PRACTICE_QUIZ,
  PRACTICE_TIPS,
  buildPracticeMatch,
  isPracticeMatchId,
  practiceTipFor,
  quizVerdict,
  scoreQuiz,
  serviceCourt,
  type PracticeBoard,
} from "./umpirePractice";

function board(p: Partial<PracticeBoard> & { s1?: number; s2?: number; g1?: number; g2?: number }): PracticeBoard {
  return {
    status: p.status ?? "playing",
    t1: { score: p.s1 ?? 0, games: p.g1 ?? 0 },
    t2: { score: p.s2 ?? 0, games: p.g2 ?? 0 },
    serverTeam: p.serverTeam ?? 1,
    pointsToWin: p.pointsToWin ?? 21,
    bestOfSets: p.bestOfSets ?? 3,
    goldenPoint: p.goldenPoint ?? 30,
    serverName: p.serverName,
  };
}

describe("the sample match", () => {
  it("starts in play with the club's rules and a practice id", () => {
    const m = buildPracticeMatch({ doubles: true, userId: "u1", userName: "Umpire", newId: () => "abc" });
    expect(m.id).toBe("practice-abc");
    expect(isPracticeMatchId(m.id)).toBe(true);
    expect(isPracticeMatchId("3f1e…")).toBe(false);
    expect(isPracticeMatchId(null)).toBe(false);
    expect(m.status).toBe("playing");
    expect(m.isFriendly).toBe(true);
    expect(m.pointsToWin).toBe(21);
    expect(m.goldenPoint).toBe(30);
    expect(PRACTICE_CAP).toBe(30);
    expect(m.t1.p2Name).toBe("Meera");
    expect(m.t2.p2Name).toBe("Kiran");
    const singles = buildPracticeMatch({ doubles: false, userId: "u1", userName: "Umpire", newId: () => "x" });
    expect(singles.t1.p2Name).toBeUndefined();
    expect(singles.category).toBe("Singles");
  });

  it("scores on the real engine", () => {
    const m = buildPracticeMatch({ doubles: true, userId: "u1", userName: "Umpire", newId: () => "abc" });
    const after = computeAddPoint(m, 2);
    expect(after?.t2?.score).toBe(1);
    expect(after?.serverTeam).toBe(2);
  });
});

describe("tips", () => {
  it("covers every rule the practice screen promises", () => {
    const ids = PRACTICE_TIPS.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining(["service-court", "interval", "deciding-game", "deuce", "golden-point", "lets", "service-faults", "cards", "retirement"]),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("serves from the right on even scores and the left on odd ones", () => {
    expect(serviceCourt(0)).toBe("right");
    expect(serviceCourt(7)).toBe("left");
    expect(serviceCourt(20)).toBe("right");
  });

  it("names the service court for the score on the board", () => {
    const tip = practiceTipFor(board({ s1: 3, s2: 5, serverTeam: 2, serverName: "Ravi" }));
    expect(tip.tipId).toBe("service-court");
    expect(tip.text).toBe("Ravi serves from the left service court: their score, 5, is odd.");
    expect(practiceTipFor(board({ s1: 4, s2: 1 })).text).toContain("Side 1 serves from the right");
  });

  it("calls the interval at 11, with a change of ends in the deciding game", () => {
    expect(practiceTipFor(board({ s1: 11, s2: 6 })).tipId).toBe("interval");
    expect(practiceTipFor(board({ s1: 11, s2: 6, g1: 1, g2: 1 })).tipId).toBe("deciding-game");
    expect(practiceTipFor(board({ s1: 11, s2: 11 })).tipId).toBe("service-court");
    expect(practiceTipFor(board({ s1: 12, s2: 6 })).tipId).toBe("service-court");
  });

  it("explains deuce and the golden point", () => {
    expect(practiceTipFor(board({ s1: 20, s2: 20 })).tipId).toBe("deuce");
    expect(practiceTipFor(board({ s1: 21, s2: 20 })).tipId).toBe("deuce");
    const golden = practiceTipFor(board({ s1: 29, s2: 29 }));
    expect(golden.tipId).toBe("golden-point");
    expect(golden.text).toContain("30-29");
  });

  it("says nothing is saved when the match is over", () => {
    expect(practiceTipFor(board({ status: "finished" })).text).toContain("nothing is saved");
  });
});

describe("the quiz", () => {
  it("has 8 well-formed questions", () => {
    expect(PRACTICE_QUIZ).toHaveLength(8);
    for (const q of PRACTICE_QUIZ) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(q.options.length);
      expect(q.explanation.length).toBeGreaterThan(10);
    }
    expect(new Set(PRACTICE_QUIZ.map((q) => q.id)).size).toBe(8);
  });

  it("scores answers and gives a verdict", () => {
    const allRight = PRACTICE_QUIZ.map((q) => q.answer);
    expect(scoreQuiz(allRight)).toEqual({ correct: 8, total: 8 });
    expect(scoreQuiz([])).toEqual({ correct: 0, total: 8 });
    const sixRight = allRight.map((a, i) => (i < 2 ? (a + 1) % PRACTICE_QUIZ[i].options.length : a));
    expect(scoreQuiz(sixRight).correct).toBe(6);
    expect(quizVerdict(8, 8)).toContain("ready");
    expect(quizVerdict(6, 8)).toContain("Nearly");
    expect(quizVerdict(3, 8)).toContain("try again");
  });
});
