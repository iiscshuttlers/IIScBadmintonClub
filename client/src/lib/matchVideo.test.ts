import { describe, expect, it } from "vitest";
import { toMatchView, type MatchRow } from "./matchView";
import { suggestVideosForMatch, youTubeId, youTubeStart, youTubeWatchUrl } from "./matchVideo";

const row = (over: Partial<MatchRow> = {}): MatchRow => ({
  id: "m1",
  tournament_id: "t1",
  category: "MD",
  match_code: "MD_F_1",
  round: 4,
  round_name: "Final",
  match_number: 1,
  team1_label: "Arjun Rao & Kiran S",
  team2_label: "Vivek M & Sameer K",
  player1_id: "a",
  player2_id: "b",
  player3_id: "c",
  player4_id: "d",
  court_number: "1",
  status: "completed",
  score: "21-18, 21-15",
  sets_history: null,
  scheduled_at: "2026-08-23T10:00:00Z",
  started_at: "2026-08-23T10:00:00Z",
  ended_at: "2026-08-23T10:40:00Z",
  winner_side: 1,
  advances_to_match: null,
  rubber_label: null,
  tie_id: null,
  ...over,
});

describe("youTubeId", () => {
  it("reads every link shape the club uses", () => {
    expect(youTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://youtu.be/dQw4w9WgXcQ?si=abc")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });

  it("rejects other sites and broken ids", () => {
    expect(youTubeId("https://vimeo.com/123")).toBeNull();
    expect(youTubeId("https://evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(youTubeId("https://youtu.be/short")).toBeNull();
    expect(youTubeId("")).toBeNull();
  });

  it("keeps a start time", () => {
    expect(youTubeStart("https://youtu.be/dQw4w9WgXcQ?t=1m30s")).toBe(90);
    expect(youTubeStart("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toBe(42);
    expect(youTubeStart("https://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(youTubeWatchUrl("dQw4w9WgXcQ", 90)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90s");
  });
});

describe("suggestVideosForMatch", () => {
  const match = toMatchView(row());
  const videos = [
    { videoId: "aaaaaaaaaaa", title: "Arjun & Kiran vs Vivek & Sameer", youtubeTitle: "Arjun & Kiran vs Vivek & Sameer | Men's Doubles Final | Open Tournament August 2026", publishedAt: "2026-08-25T00:00:00Z" },
    { videoId: "bbbbbbbbbbb", title: "Arjun vs Rahul", youtubeTitle: "Arjun vs Rahul | Men's Singles Semifinal | Open Tournament August 2026", publishedAt: "2026-08-25T00:00:00Z" },
    { videoId: "ccccccccccc", title: "Vivek & Sameer vs Arjun & Kiran", hidden: true },
    { videoId: "ddddddddddd", title: "Club day highlights" },
  ];

  it("puts the video naming both sides first and explains why", () => {
    const s = suggestVideosForMatch(match, "Open Tournament 2026", videos);
    expect(s.map((x) => x.video.videoId)).toEqual(["aaaaaaaaaaa"]);
    expect(s[0].why).toEqual(expect.arrayContaining(["both sides' names", "Men's Doubles", "Final", "tournament name", "uploaded soon after"]));
  });

  it("never suggests hidden videos", () => {
    const s = suggestVideosForMatch(match, "Open Tournament 2026", [videos[2]]);
    expect(s).toEqual([]);
  });
});
