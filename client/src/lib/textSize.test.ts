import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TEXT_SIZE_CHANGE_EVENT,
  TEXT_SIZE_STORAGE_KEY,
  appPath,
  applyTextSize,
  installTextSize,
  isFixedSizeScreen,
  isTextSizeId,
  readStoredTextSize,
  setTextSize,
  textSizeScale,
} from "./textSize";

const root = document.documentElement;

function reset() {
  localStorage.clear();
  root.removeAttribute("data-text-size");
  root.removeAttribute("data-text-scaled");
  root.style.removeProperty("--text-scale");
  window.history.replaceState(null, "", "/");
}

beforeEach(reset);
afterEach(reset);

describe("text sizes", () => {
  it("knows its three sizes and their scales", () => {
    expect(isTextSizeId("large")).toBe(true);
    expect(isTextSizeId("huge")).toBe(false);
    expect(textSizeScale("normal")).toBe(1);
    expect(textSizeScale("large")).toBe(1.125);
    expect(textSizeScale("xlarge")).toBe(1.25);
  });

  it("reads the saved size, ignoring junk", () => {
    expect(readStoredTextSize()).toBe("normal");
    localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "xlarge");
    expect(readStoredTextSize()).toBe("xlarge");
    localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "200%");
    expect(readStoredTextSize()).toBe("normal");
  });
});

describe("screens that keep their own size", () => {
  it("are the TV, venue, scoreboard, ceremony and print screens", () => {
    for (const p of ["/tv", "/tv/abc", "/tv/draw/t1", "/tv/overlay", "/tournaments/t1/venue", "/tournaments/t1/scoreboard", "/tournaments/t1/ceremony", "/tournaments/t1/print"]) {
      expect(isFixedSizeScreen(p, "/"), p).toBe(true);
    }
    for (const p of ["/", "/settings", "/tournaments/t1", "/tournaments/t1/matches/m1", "/tournaments/t1/recap", "/tvshows", "/player/p1"]) {
      expect(isFixedSizeScreen(p, "/"), p).toBe(false);
    }
  });

  it("are recognised under the GitHub Pages base path and the app's relative base", () => {
    expect(appPath("/IIScBadmintonClub/tv/m1", "/IIScBadmintonClub/")).toBe("/tv/m1");
    expect(appPath("/IIScBadmintonClub", "/IIScBadmintonClub/")).toBe("/");
    expect(isFixedSizeScreen("/IIScBadmintonClub/tournaments/x/venue", "/IIScBadmintonClub/")).toBe(true);
    expect(isFixedSizeScreen("/tv", "./")).toBe(true);
  });
});

describe("applyTextSize", () => {
  it("sets the scale on <html> for a larger size", () => {
    applyTextSize("xlarge", "/settings", root, "/");
    expect(root.getAttribute("data-text-size")).toBe("xlarge");
    expect(root.hasAttribute("data-text-scaled")).toBe(true);
    expect(root.style.getPropertyValue("--text-scale")).toBe("1.25");
  });

  it("clears it for Normal and on fixed-size screens", () => {
    applyTextSize("large", "/", root, "/");
    applyTextSize("large", "/tv/m1", root, "/");
    expect(root.getAttribute("data-text-size")).toBe("large");
    expect(root.hasAttribute("data-text-scaled")).toBe(false);
    expect(root.style.getPropertyValue("--text-scale")).toBe("");
    applyTextSize("xlarge", "/", root, "/");
    applyTextSize("normal", "/", root, "/");
    expect(root.hasAttribute("data-text-scaled")).toBe(false);
  });
});

describe("setTextSize and installTextSize", () => {
  it("saves the choice, applies it and tells pickers", () => {
    const seen: string[] = [];
    const onChange = (e: Event) => seen.push((e as CustomEvent<{ id: string }>).detail.id);
    window.addEventListener(TEXT_SIZE_CHANGE_EVENT, onChange);
    setTextSize("large");
    expect(localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBe("large");
    expect(root.style.getPropertyValue("--text-scale")).toBe("1.125");
    setTextSize("normal");
    expect(localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBeNull();
    expect(root.hasAttribute("data-text-scaled")).toBe(false);
    expect(seen).toEqual(["large", "normal"]);
    window.removeEventListener(TEXT_SIZE_CHANGE_EVENT, onChange);
  });

  it("turns the scale off on a TV screen and back on when leaving it", () => {
    localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "xlarge");
    const uninstall = installTextSize();
    try {
      expect(root.hasAttribute("data-text-scaled")).toBe(true);
      window.history.pushState(null, "", "/tv/m1");
      window.dispatchEvent(new Event("pushState"));
      expect(root.hasAttribute("data-text-scaled")).toBe(false);
      window.history.pushState(null, "", "/settings");
      window.dispatchEvent(new Event("pushState"));
      expect(root.style.getPropertyValue("--text-scale")).toBe("1.25");
    } finally {
      uninstall();
    }
  });

  it("follows a change made in another tab", () => {
    const uninstall = installTextSize();
    try {
      expect(root.hasAttribute("data-text-scaled")).toBe(false);
      localStorage.setItem(TEXT_SIZE_STORAGE_KEY, "large");
      window.dispatchEvent(new StorageEvent("storage", { key: TEXT_SIZE_STORAGE_KEY }));
      expect(root.style.getPropertyValue("--text-scale")).toBe("1.125");
    } finally {
      uninstall();
    }
  });
});
