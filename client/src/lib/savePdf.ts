import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { FileOpener } from "@capacitor-community/file-opener";

/**
 * Saving a jsPDF document on the website and in the phone app.
 *
 * `doc.save()` starts a browser download, which the Android app's WebView
 * ignores: the button did nothing. In the app the PDF is written to the cache
 * and opened in the phone's PDF viewer instead (as certificates already were),
 * with the share sheet as the fallback when no app can open it.
 */

/** The part of a jsPDF document this needs. jsPDF itself stays loaded on demand by each caller. */
export interface PdfDocument {
  save(fileName: string): unknown;
  output(type: "datauristring"): string;
}

export interface SavePdfOptions {
  /** In the app, go straight to the share sheet instead of opening the PDF. */
  share?: boolean;
  /** Share sheet subject. */
  title?: string;
  /** Message shared along with the file. */
  text?: string;
  /** Heading of the Android share chooser. */
  dialogTitle?: string;
}

/**
 * A file name that is safe as a path in the app's cache:
 * "check-in-qr-Staff Open/2026.pdf" -> "check-in-qr-Staff-Open-2026.pdf".
 */
export function pdfFileName(fileName: string): string {
  const base = fileName
    .trim()
    .replace(/\.pdf$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .slice(0, 120)
    .replace(/^[-.]+|[-.]+$/g, "");
  return `${base || "document"}.pdf`;
}

/** The share sheet rejects when the person closes it without picking an app; that isn't a failure. */
function isShareCancelled(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel/i.test(message);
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

  if (!opts.share) {
    try {
      await FileOpener.open({ filePath: uri, contentType: "application/pdf", openWithDefault: true });
      return;
    } catch (error) {
      // Usually no PDF viewer on the phone: let them save or send it instead.
      console.warn("Couldn't open the PDF, offering the share sheet", error);
    }
  }

  try {
    await Share.share({
      title: opts.title,
      text: opts.text,
      files: [uri],
      dialogTitle: opts.dialogTitle ?? opts.title ?? "Save or share the PDF",
    });
  } catch (error) {
    if (isShareCancelled(error)) return;
    throw error;
  }
}
