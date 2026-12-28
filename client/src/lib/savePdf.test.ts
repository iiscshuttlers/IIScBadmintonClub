import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  isNative: false,
  writeFile: vi.fn(),
  open: vi.fn(),
  share: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.isNative },
}));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Encoding: { UTF8: "utf8" },
  Filesystem: { writeFile: native.writeFile },
}));
vi.mock("@capacitor/share", () => ({
  Share: { share: native.share },
}));
vi.mock("@capacitor-community/file-opener", () => ({
  FileOpener: { open: native.open },
}));

import { pdfFileName, safeFileName, savePdf, saveTextFile } from "./savePdf";

const URI = "file:///data/user/0/app/cache/standings_S.pdf";

function fakeDoc() {
  return {
    save: vi.fn(),
    output: vi.fn((_type: "datauristring") => "data:application/pdf;filename=generated.pdf;base64,JVBERi0xLjM="),
  };
}

beforeEach(() => {
  native.isNative = false;
  native.writeFile.mockReset().mockResolvedValue({ uri: URI });
  native.open.mockReset().mockResolvedValue(undefined);
  native.share.mockReset().mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("savePdf on the website", () => {
  it("downloads with jsPDF's save and touches no native plugin", async () => {
    const doc = fakeDoc();
    await savePdf(doc, "standings_S.pdf");
    expect(doc.save).toHaveBeenCalledWith("standings_S.pdf");
    expect(doc.output).not.toHaveBeenCalled();
    expect(native.writeFile).not.toHaveBeenCalled();
    expect(native.open).not.toHaveBeenCalled();
    expect(native.share).not.toHaveBeenCalled();
  });
});

describe("savePdf in the app", () => {
  beforeEach(() => {
    native.isNative = true;
  });

  it("writes the PDF to the cache as bare base64, then opens it", async () => {
    const doc = fakeDoc();
    await savePdf(doc, "standings_S.pdf");
    expect(doc.save).not.toHaveBeenCalled();
    expect(native.writeFile).toHaveBeenCalledWith({ path: "standings_S.pdf", data: "JVBERi0xLjM=", directory: "CACHE" });
    expect(native.open).toHaveBeenCalledWith({ filePath: URI, contentType: "application/pdf", openWithDefault: true });
    expect(native.share).not.toHaveBeenCalled();
    expect(native.writeFile.mock.invocationCallOrder[0]).toBeLessThan(native.open.mock.invocationCallOrder[0]);
  });

  it("offers the share sheet when no app can open the PDF", async () => {
    native.open.mockRejectedValue(new Error("Activity not found"));
    await savePdf(fakeDoc(), "standings_S.pdf");
    expect(native.share).toHaveBeenCalledWith(expect.objectContaining({ files: [URI], dialogTitle: "Save or share the PDF" }));
  });

  it("goes straight to the share sheet when asked, with the caller's text", async () => {
    await savePdf(fakeDoc(), "raja_profile.pdf", {
      share: true,
      title: "Player Profile",
      text: "Check out this profile",
      dialogTitle: "Save or Share Profile PDF",
    });
    expect(native.open).not.toHaveBeenCalled();
    expect(native.share).toHaveBeenCalledWith({
      title: "Player Profile",
      text: "Check out this profile",
      files: [URI],
      dialogTitle: "Save or Share Profile PDF",
    });
  });

  it("treats closing the share sheet as done, not as a failure", async () => {
    native.share.mockRejectedValue(new Error("Share canceled"));
    await expect(savePdf(fakeDoc(), "a.pdf", { share: true })).resolves.toBeUndefined();
  });

  it("rejects when the file can't be written, so the caller's error toast shows", async () => {
    native.writeFile.mockRejectedValue(new Error("Disk full"));
    await expect(savePdf(fakeDoc(), "a.pdf")).rejects.toThrow("Disk full");
    expect(native.open).not.toHaveBeenCalled();
  });

  it("rejects when both opening and sharing fail", async () => {
    native.open.mockRejectedValue(new Error("Activity not found"));
    native.share.mockRejectedValue(new Error("Share failed"));
    await expect(savePdf(fakeDoc(), "a.pdf")).rejects.toThrow("Share failed");
  });

  it("writes under a sanitised file name", async () => {
    await savePdf(fakeDoc(), "players-Staff Open/2026: MS.pdf");
    expect(native.writeFile).toHaveBeenCalledWith(expect.objectContaining({ path: "players-Staff-Open-2026-MS.pdf" }));
  });
});

describe("pdfFileName", () => {
  it("keeps safe names as they are", () => {
    expect(pdfFileName("standings_OVERALL.pdf")).toBe("standings_OVERALL.pdf");
    expect(pdfFileName("check-in-qr-Staff-Open.pdf")).toBe("check-in-qr-Staff-Open.pdf");
  });

  it("replaces slashes, spaces and other characters and adds .pdf", () => {
    expect(pdfFileName("../etc/passwd")).toBe("etc-passwd.pdf");
    expect(pdfFileName("Men's Singles — Final")).toBe("Men-s-Singles-Final.pdf");
    expect(pdfFileName("report.PDF")).toBe("report.pdf");
  });

  it("falls back to a name when nothing usable is left, and caps the length", () => {
    expect(pdfFileName("///")).toBe("document.pdf");
    expect(pdfFileName("")).toBe("document.pdf");
    expect(pdfFileName(`${"a".repeat(300)}.pdf`)).toBe(`${"a".repeat(120)}.pdf`);
  });
});

describe("safeFileName", () => {
  it("ends in the given extension, once", () => {
    expect(safeFileName("iisc-badminton-my-data-2026-12-21.json", "json")).toBe("iisc-badminton-my-data-2026-12-21.json");
    expect(safeFileName("my data", "json")).toBe("my-data.json");
    expect(safeFileName("export.JSON", ".json")).toBe("export.json");
    expect(safeFileName("", "csv")).toBe("document.csv");
  });
});

describe("saveTextFile on the website", () => {
  it("downloads a blob of the text under the given name and touches no native plugin", async () => {
    const created: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return "blob:fake";
    });
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: Array<{ href: string; download: string }> = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download });
    });

    await saveTextFile('{"a":1}', "iisc-badminton-my-data-2026-12-21.json", "application/json");

    expect(clicks).toEqual([{ href: "blob:fake", download: "iisc-badminton-my-data-2026-12-21.json" }]);
    expect(created[0].type).toBe("application/json");
    expect(await created[0].text()).toBe('{"a":1}');
    expect(document.querySelector("a[download]")).toBeNull();
    expect(native.writeFile).not.toHaveBeenCalled();
    expect(native.share).not.toHaveBeenCalled();
    click.mockRestore();
  });
});

describe("saveTextFile in the app", () => {
  beforeEach(() => {
    native.isNative = true;
    native.writeFile.mockResolvedValue({ uri: "file:///cache/my-data.json" });
  });

  it("writes UTF-8 text to the cache and goes to the share sheet when asked", async () => {
    await saveTextFile('{"név":"Ünal"}', "iisc-badminton-my-data-2026-12-21.json", "application/json", {
      share: true,
      dialogTitle: "Save your data",
    });
    expect(native.writeFile).toHaveBeenCalledWith({
      path: "iisc-badminton-my-data-2026-12-21.json",
      data: '{"név":"Ünal"}',
      directory: "CACHE",
      encoding: "utf8",
    });
    expect(native.open).not.toHaveBeenCalled();
    expect(native.share).toHaveBeenCalledWith(
      expect.objectContaining({ files: ["file:///cache/my-data.json"], dialogTitle: "Save your data" }),
    );
  });

  it("opens the file with its type when not asked to share, falling back to the share sheet", async () => {
    native.open.mockRejectedValue(new Error("No app for application/json"));
    await saveTextFile("[]", "list.json", "application/json");
    expect(native.open).toHaveBeenCalledWith({ filePath: "file:///cache/my-data.json", contentType: "application/json", openWithDefault: true });
    expect(native.share).toHaveBeenCalledWith(expect.objectContaining({ dialogTitle: "Save or share the file" }));
  });

  it("treats closing the share sheet as done and rejects real failures", async () => {
    native.share.mockRejectedValueOnce(new Error("Share canceled"));
    await expect(saveTextFile("[]", "a.json", "application/json", { share: true })).resolves.toBeUndefined();
    native.writeFile.mockRejectedValueOnce(new Error("Disk full"));
    await expect(saveTextFile("[]", "a.json", "application/json", { share: true })).rejects.toThrow("Disk full");
  });
});
