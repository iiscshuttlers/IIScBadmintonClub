import { describe, expect, it } from "vitest";
import { FEATURE_FLAGS, FEATURE_FLAG_KEYS, readFlagValues } from "./featureFlags";

describe("feature flags", () => {
  it("keeps the club_settings keys Settings used to write", () => {
    expect(FEATURE_FLAG_KEYS).toEqual(["showTournamentStandings", "showPlayerDirectory", "matchAnnouncementPush"]);
  });

  it("reads saved values and falls back to the old defaults", () => {
    expect(readFlagValues(null)).toEqual({ showTournamentStandings: false, showPlayerDirectory: false, matchAnnouncementPush: true });
    expect(readFlagValues({ showPlayerDirectory: true, matchAnnouncementPush: false, maintenanceMode: true })).toEqual({
      showTournamentStandings: false, showPlayerDirectory: true, matchAnnouncementPush: false,
    });
  });

  it("marks the switch nothing reads yet", () => {
    expect(FEATURE_FLAGS.filter((f) => !f.connected).map((f) => f.key)).toEqual(["matchAnnouncementPush"]);
  });
});
