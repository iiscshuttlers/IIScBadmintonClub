import { describe, expect, it } from "vitest";
import { friendlySlotLabel as client } from "../../client/src/lib/slotLabel";
import { friendlySlotLabel as server } from "../../supabase/functions/_shared/slotLabel";

const SAMPLES = [
  "Loser of XD_RD1_09", "Winner of MS_REP_10", "Winner of XD_PI_07", "Winner of MS_KO32_01",
  "Winner of MS_QF_02", "Loser of MS_SF_01", "Winner of MS_R2_03", "Winner of SF 1",
  "Abhishek Sampath", "Midhun & Ranjitha", "TBD", "", null, undefined,
];

describe("slot labels: notifications match the app", () => {
  it("server copy behaves exactly like the client helper", () => {
    for (const s of SAMPLES) expect(server(s)).toBe(client(s));
  });
});
