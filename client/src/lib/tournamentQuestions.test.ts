import { describe, expect, it } from "vitest";
import {
  MAX_OPEN_QUESTIONS,
  answerError,
  groupForManager,
  myOtherQuestions,
  parseQuestionsPayload,
  pinnedQuestions,
  questionError,
  type TournamentQuestion,
} from "./tournamentQuestions";

const q = (over: Partial<TournamentQuestion>): TournamentQuestion => ({
  id: over.id ?? "q",
  question: "When do we report?",
  answer: null,
  answered_at: null,
  pinned: false,
  hidden: false,
  created_at: "2026-12-20T10:00:00.000Z",
  mine: false,
  ...over,
});

describe("questionError", () => {
  it("needs 3 to 500 characters", () => {
    expect(questionError("  ")).toMatch(/Write your question/);
    expect(questionError("ab")).toMatch(/Write your question/);
    expect(questionError("abc")).toBeNull();
    expect(questionError("x".repeat(501))).toMatch(/under 500/);
  });

  it("stops at 5 waiting questions", () => {
    expect(questionError("Is there parking?", MAX_OPEN_QUESTIONS - 1)).toBeNull();
    expect(questionError("Is there parking?", MAX_OPEN_QUESTIONS)).toMatch(/5 questions waiting/);
  });
});

describe("answerError", () => {
  it("needs text, up to 1000 characters", () => {
    expect(answerError(" ")).toMatch(/Write an answer/);
    expect(answerError("Yes")).toBeNull();
    expect(answerError("x".repeat(1001))).toMatch(/under 1000/);
  });
});

describe("viewer lists", () => {
  const list = [
    q({ id: "pinned-old", answer: "A1", pinned: true, answered_at: "2026-12-20T11:00:00.000Z" }),
    q({ id: "pinned-new", answer: "A2", pinned: true, answered_at: "2026-12-21T11:00:00.000Z" }),
    q({ id: "pinned-hidden", answer: "A3", pinned: true, hidden: true }),
    q({ id: "mine-waiting", mine: true, created_at: "2026-12-21T09:00:00.000Z" }),
    q({ id: "mine-pinned", mine: true, answer: "A4", pinned: true, answered_at: "2026-12-19T11:00:00.000Z" }),
    q({ id: "mine-hidden", mine: true, hidden: true, created_at: "2026-12-18T09:00:00.000Z" }),
  ];

  it("public Q&A shows pinned, answered, visible questions, newest answer first", () => {
    expect(pinnedQuestions(list).map((x) => x.id)).toEqual(["pinned-new", "pinned-old", "mine-pinned"]);
  });

  it("your questions leave out the ones already in the public Q&A", () => {
    expect(myOtherQuestions(list).map((x) => x.id)).toEqual(["mine-waiting", "mine-hidden"]);
  });
});

describe("groupForManager", () => {
  it("waiting oldest first, answered newest first, hidden apart", () => {
    const g = groupForManager([
      q({ id: "w2", created_at: "2026-12-21T10:00:00.000Z" }),
      q({ id: "w1", created_at: "2026-12-20T10:00:00.000Z" }),
      q({ id: "a1", answer: "x", answered_at: "2026-12-20T12:00:00.000Z" }),
      q({ id: "a2", answer: "y", answered_at: "2026-12-21T12:00:00.000Z" }),
      q({ id: "h", hidden: true }),
    ]);
    expect(g.waiting.map((x) => x.id)).toEqual(["w1", "w2"]);
    expect(g.answered.map((x) => x.id)).toEqual(["a2", "a1"]);
    expect(g.hidden.map((x) => x.id)).toEqual(["h"]);
  });
});

describe("parseQuestionsPayload", () => {
  it("normalises the server payload into plain objects", () => {
    const s = parseQuestionsPayload({
      can_manage: true,
      can_ask: false,
      open_mine: 2,
      questions: [
        { id: "1", question: "Q", answer: "  ", pinned: true, mine: true, asker_name: "Asha", created_at: "2026-12-21T00:00:00Z" },
        { question: "no id" },
        null,
      ],
    });
    expect(s).toMatchObject({ available: true, canManage: true, canAsk: false, openMine: 2 });
    expect(s.questions).toHaveLength(1);
    expect(s.questions[0]).toMatchObject({ id: "1", answer: null, pinned: true, hidden: false, mine: true, asker_name: "Asha" });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it("an empty answer is still available with nothing in it", () => {
    expect(parseQuestionsPayload(null)).toEqual({ available: true, canManage: false, canAsk: false, openMine: 0, questions: [] });
  });
});
