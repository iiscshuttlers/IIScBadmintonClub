import { describe, expect, it } from "vitest";
import { NOTICE_DAYS, isCurrentNotice } from "./noticeExpiry";

const TODAY = "2026-12-14";

describe("isCurrentNotice", () => {
  it("drops May's notices from Home in December", () => {
    expect(isCurrentNotice({ date: "2026-05-19", startDate: "2026-06-01", endDate: "2026-06-10" }, "announcement", TODAY)).toBe(false);
    expect(isCurrentNotice({ date: "2026-05-05" }, "announcement", TODAY)).toBe(false);
  });

  it("keeps a recent notice for a few weeks", () => {
    expect(isCurrentNotice({ date: "2026-12-05" }, "announcement", TODAY)).toBe(true);
    expect(isCurrentNotice({ date: "2026-11-23" }, "announcement", TODAY)).toBe(NOTICE_DAYS >= 21);
  });

  it("keeps an older notice until its event is over", () => {
    expect(isCurrentNotice({ date: "2026-10-01", endDate: "2026-12-20" }, "announcement", TODAY)).toBe(true);
    expect(isCurrentNotice({ date: "2026-10-01", startDate: "2026-12-14" }, "announcement", TODAY)).toBe(true);
  });

  it("uses a month for lost & found and market posts", () => {
    expect(isCurrentNotice({ date: "2026-11-20T10:00:00Z" }, "post", TODAY)).toBe(true);
    expect(isCurrentNotice({ date: "2026-10-20T10:00:00Z" }, "post", TODAY)).toBe(false);
  });

  it("treats a missing date as not current", () => {
    expect(isCurrentNotice({}, "announcement", TODAY)).toBe(false);
  });
});
