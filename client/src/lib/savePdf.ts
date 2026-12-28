import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { FileOpener } from "@capacitor-community/file-opener";

/**
 * Saving a generated file (a jsPDF document, or text such as a JSON export)
 * on the website and in the phone app.
 *
 * A browser download (`doc.save()`, an `<a download>` link) does nothing in
 * the Android app's WebView. In the app the file is written to the cache and
 * opened in the phone's viewer (as certificates already were), with the share
 * sheet as the fallback when no app can open it, or straight away when asked.
 */

/** The part of a jsPDF document this needs. jsPDF itself stays loaded on demand by each caller. */
export interface PdfDocument {
  save(fileName: string): unknown;
  output(type: "datauristring"): string;
}

export interface SavePdfOptions {
  /** In the app, go straight to the share sheet instead of opening the file. */
  share?: boolean;
  /** Share sheet subject. */
  title?: string;
  /** Message shared along with the file. */
  text?: string;
  /** Heading of the Android share chooser. */
  dialogTitle?: string;
}

export type SaveFileOptions = SavePdfOptions;

/**
 * A file name that is safe as a path in the app's cache, ending in `.ext`:
 * ("check-in-qr-Staff Open/2026.pdf", "pdf") -> "check-in-qr-Staff-Open-2026.pdf".
 */
export function safeFileName(fileName: string, ext: string): string {
  const extension = ext.replace(/^\.+/, "").toLowerCase() || "txt";
  const base = fileName
    .trim()
    .replace(new RegExp(`\\.${extension.replace(/[^a-z0-9]/g, "")}$`, "i"), "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .slice(0, 120)
    .replace(/^[-.]+|[-.]+$/g, "");
  return `${base || "document"}.${extension}`;
}

/**
 * A file name that is safe as a path in the app's cache:
 * "check-in-qr-Staff Open/2026.pdf" -> "check-in-qr-Staff-Open-2026.pdf".
 */
export function pdfFileName(fileName: string): string {
  return safeFileName(fileName, "pdf");
}

/** The share sheet rejects when the person closes it without picking an app; that isn't a failure. */
function isShareCancelled(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel/i.test(message);
}

/** In the app: open the cached file in the phone's viewer (unless `share`), else offer the share sheet. */
async function openOrShare(uri: string, contentType: string, opts: SaveFileOptions, fallbackDialogTitle: string): Promise<void> {
  if (!opts.share) {
    try {
      await FileOpener.open({ filePath: uri, contentType, openWithDefault: true });
      return;
    } catch (error) {
      // Usually no viewer for this type on the phone: let them save or send it instead.
      console.warn("Couldn't open the file, offering the share sheet", error);
    }
  }

  try {
    await Share.share({
      title: opts.title,
      text: opts.text,
      files: [uri],
      dialogTitle: opts.dialogTitle ?? opts.title ?? fallbackDialogTitle,
    });
  } catch (error) {
    if (isShareCancelled(error)) return;
    throw error;
  }
}

/**
 * Downloads the PDF on the website; in the app, opens it (or shares it).
 * Rejects when the PDF couldn't be written or shared, so callers' error toasts still show.
 */
export async function savePdf(doc: PdfDocument, fileName: string, opts: SavePdfOptions = {}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    doc.save(fileName);
    return;
  }

  const dataUri = doc.output("datauristring");
  const data = dataUri.slice(dataUri.indexOf(",") + 1);
  const { uri } = await Filesystem.writeFile({ path: pdfFileName(fileName), data, directory: Directory.Cache });
  await openOrShare(uri, "application/pdf", opts, "Save or share the PDF");
}

/** Starts a browser download of in-memory text. */
function downloadText(text: string, fileName: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked a moment later: some browsers start reading the blob after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Saves text (a JSON export, a CSV…) as a file: a normal download on the
 * website; in the app it is written to the cache as UTF-8 and opened, or put
 * on the share sheet with `share: true` (where "Save to Files" / Drive are).
 * Rejects when the file couldn't be written or shared.
 */
export async function saveTextFile(
  text: string,
  fileName: string,
  mimeType: string,
  opts: SaveFileOptions = {},
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    downloadText(text, fileName, mimeType);
    return;
  }

  const ext = /\.([A-Za-z0-9]+)$/.exec(fileName)?.[1] ?? "txt";
  const { uri } = await Filesystem.writeFile({
    path: safeFileName(fileName, ext),
    data: text,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  await openOrShare(uri, mimeType, opts, "Save or share the file");
}
