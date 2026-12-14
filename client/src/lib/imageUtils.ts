export async function optimizeImage(
  file: File,
  maxWidth = 1024,
  quality = 0.8,
): Promise<File> {
  let blob: Blob = file;

  // iPhone photos (HEIC/HEIF) can't be drawn on a canvas in most browsers:
  // convert them to JPEG first. The converter (~1.3 MB) loads only here.
  // It used to come from a CDN <script> in index.html pinned to a version
  // that never existed (heic2any@0.1.1), so it silently never loaded.
  if (isHeic(file)) {
    try {
      const { default: heic2any } = await import("heic2any");
      const result = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.8 });
      blob = Array.isArray(result) ? result[0] : result;
    } catch (e) {
      console.error("HEIC conversion failed, uploading the original file", e);
    }
  }

  // If it's a PDF or something that can't be drawn on canvas, skip
  if (!blob.type.startsWith("image/")) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);

    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;

      // Calculate aspect ratio
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(new File([blob], file.name, { type: blob.type }));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (newBlob) => {
          if (newBlob) {
            // Replace extension with .webp
            const newName = file.name.replace(/\.[^/.]+$/, "") + ".webp";
            resolve(new File([newBlob], newName, { type: "image/webp" }));
          } else {
            resolve(new File([blob], file.name, { type: blob.type }));
          }
        },
        "image/webp",
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file); // Fallback to original
    };

    img.src = url;
  });
}

/** HEIC/HEIF by extension or type (Android often reports an empty type). */
export function isHeic(file: Pick<File, "name" | "type">): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif") || file.type === "image/heic" || file.type === "image/heif";
}
