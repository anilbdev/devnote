/** The longest side in pixels, the same limit that Excalidraw uses. */
const MAX_SIDE = 1440;
/** Keeps small text readable. Screenshots become several times smaller than as PNG. */
const QUALITY = 0.9;

/**
 * A smaller WebP copy of a picture, so that a note can hold many of them.
 * Returns nothing for pictures that are better left as they are.
 */
export async function shrinkImage(file: Blob): Promise<Blob | undefined> {
  // SVG is already small, and sharp at every size.
  if (file.type === "image/svg+xml") return undefined;
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, width, height);
  picture.close();
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
  return webp.size < file.size ? webp : undefined;
}

export function readDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
