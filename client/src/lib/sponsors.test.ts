import { describe, expect, it } from "vitest";
import {
  checkSponsorDraft,
  moveSponsor,
  nextSortOrder,
  normaliseWebsite,
  sortSponsors,
  sponsorLogoPath,
  sponsorNames,
  websiteHost,
} from "@/lib/sponsors";

const s = (id: string, sort_order: number, name = id) => ({ id, sort_order, name });

describe("normaliseWebsite", () => {
  it("adds https to a bare domain and keeps http(s) links", () => {
    expect(normaliseWebsite("acme.in")).toBe("https://acme.in/");
    expect(normaliseWebsite("  https://www.acme.in/shop  ")).toBe("https://www.acme.in/shop");
    expect(normaliseWebsite("http://acme.in")).toBe("http://acme.in/");
  });

  it("treats empty as no website", () => {
    expect(normaliseWebsite("")).toBeNull();
    expect(normaliseWebsite("   ")).toBeNull();
    expect(normaliseWebsite(null)).toBeNull();
  });

  it("refuses things that aren't web addresses", () => {
    expect(normaliseWebsite("javascript:alert(1)")).toBeUndefined();
    expect(normaliseWebsite("mailto:a@b.in")).toBeUndefined();
    expect(normaliseWebsite("acme")).toBeUndefined();
    expect(normaliseWebsite("acme .in")).toBeUndefined();
    expect(normaliseWebsite("https://user:pw@acme.in")).toBeUndefined();
    expect(normaliseWebsite(`https://acme.in/${"x".repeat(400)}`)).toBeUndefined();
  });
});

describe("checkSponsorDraft", () => {
  it("needs a name and tidies spaces", () => {
    expect(checkSponsorDraft({ name: "  ", label: "", website: "" }).errors.name).toBeTruthy();
    const ok = checkSponsorDraft({ name: "  Acme   Sports ", label: " Title  sponsor ", website: "acme.in" });
    expect(ok.ok).toBe(true);
    expect(ok.value).toEqual({ name: "Acme Sports", label: "Title sponsor", website_url: "https://acme.in/" });
  });

  it("stores empty optional fields as null", () => {
    expect(checkSponsorDraft({ name: "Acme", label: "", website: "" }).value).toEqual({
      name: "Acme",
      label: null,
      website_url: null,
    });
  });

  it("flags long fields and bad links", () => {
    const bad = checkSponsorDraft({ name: "x".repeat(81), label: "y".repeat(41), website: "ftp://acme.in" });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors).sort()).toEqual(["label", "name", "website"]);
  });
});

describe("order", () => {
  it("sorts by the organiser's order, then name", () => {
    expect(sortSponsors([s("b", 1), s("c", 0, "Zed"), s("a", 0, "Amp")]).map((x) => x.id)).toEqual(["a", "c", "b"]);
  });

  it("moves a sponsor and reports only the rows that changed", () => {
    const list = [s("a", 0), s("b", 1), s("c", 2)];
    const down = moveSponsor(list, "a", 1);
    expect(down.order.map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(down.changed).toEqual([
      { id: "b", sort_order: 0 },
      { id: "a", sort_order: 1 },
    ]);
    expect(moveSponsor(list, "a", -1).changed).toEqual([]);
    expect(moveSponsor(list, "c", 1).changed).toEqual([]);
    expect(moveSponsor(list, "nope", 1).changed).toEqual([]);
  });

  it("renumbers gaps and ties when moving", () => {
    const { order, changed } = moveSponsor([s("a", 5), s("b", 5, "b"), s("c", 9)], "c", -1);
    expect(order.map((x) => [x.id, x.sort_order])).toEqual([
      ["a", 0],
      ["c", 1],
      ["b", 2],
    ]);
    expect(changed.map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("puts a new sponsor last", () => {
    expect(nextSortOrder([])).toBe(0);
    expect(nextSortOrder([s("a", 0), s("b", 4)])).toBe(5);
  });
});

describe("text helpers", () => {
  it("joins names in plain English", () => {
    expect(sponsorNames([])).toBe("");
    expect(sponsorNames([{ name: "Acme" }])).toBe("Acme");
    expect(sponsorNames([{ name: "Acme" }, { name: "Yonex" }])).toBe("Acme and Yonex");
    expect(sponsorNames([{ name: "A" }, { name: "B" }, { name: "C" }])).toBe("A, B and C");
  });

  it("keeps logos in the tournament's own folder", () => {
    expect(sponsorLogoPath("t1", "u1", "logo.webp")).toBe("t1/u1.webp");
    expect(sponsorLogoPath("t1", "u1", "Logo.JPEG")).toBe("t1/u1.jpg");
    expect(sponsorLogoPath("t1", "u1", "../../evil.svg")).toBe("t1/u1.webp");
  });

  it("shows a short host for a website", () => {
    expect(websiteHost("https://www.acme.in/shop")).toBe("acme.in");
    expect(websiteHost(null)).toBe("");
    expect(websiteHost("not a url")).toBe("");
  });
});
