import { hasUsableMeasurements } from "./analysis-presentation";
import { fazGeometry } from "./faz-geometry";
import type { CaseRecord } from "./types";

export const REPORT_IMAGE_KEYS = ["source", "mask", "overlay", "faz"] as const;
export type ReportImages = Partial<Record<(typeof REPORT_IMAGE_KEYS)[number], string>>;

/** The four pictures of "Image and Segmentation" as JPEG data URLs. A picture that cannot be drawn is left out, never the whole report. */
export async function drawReportImages(caseRecord: CaseRecord): Promise<ReportImages> {
  const result = hasUsableMeasurements(caseRecord) ? caseRecord.analysisMetrics?.visionResult : undefined;
  const [source, mask] = await Promise.all([caseRecord.uploadedImageUrl, result?.segmentationMaskDataUrl].map((url) => (url ? loadImage(url).catch(() => null) : null)));
  const outline = result?.fazAreaMm2 != null ? result.fazOutlinePath : null;
  const images: ReportImages = {};
  if (source) images.source = toJpeg(source);
  if (mask) images.mask = toJpeg(mask);
  if (source && mask) images.overlay = toJpeg(source, (ctx, width, height) => {
    ctx.drawImage(vesselTint(mask, width, height), 0, 0);
    if (outline) { ctx.scale(width / 1000, height / 1000); drawOutline(ctx, outline, 5); }
  });
  if (source && outline && result?.fazAreaMm2 != null) images.faz = drawFaz(source, outline, result.fazAreaMm2, result.scanSizeMm ?? 3);
  return images;
}

export async function loadImage(url: string) {
  // Loaded by an image element, not fetch(): the CSP allows data: and blob: for images only.
  const image = document.createElement("img");
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The uploaded scan could not be decoded."));
    image.src = url;
  });
  return image;
}

export function toJpeg(image: HTMLImageElement, draw?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void, maxDimension = 900) {
  const sourceWidth = image.naturalWidth || 1200, sourceHeight = image.naturalHeight || 900;
  const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
  const [ctx, width, height] = canvas(Math.max(1, Math.round(sourceWidth * scale)), Math.max(1, Math.round(sourceHeight * scale)));
  ctx.drawImage(image, 0, 0, width, height);
  draw?.(ctx, width, height);
  return ctx.canvas.toDataURL("image/jpeg", 0.88);
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width; element.height = height;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("The uploaded scan could not be prepared for the PDF.");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
  return [ctx, width, height] as const;
}

/** Cyan where the mask is white, as on the analysis page. */
function vesselTint(mask: HTMLImageElement, width: number, height: number) {
  const [ctx] = canvas(width, height);
  ctx.drawImage(mask, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const white = pixels.data[i];
    pixels.data.set([34, 211, 238, white * 0.72], i);
  }
  ctx.putImageData(pixels, 0, 0);
  return ctx.canvas;
}

function drawOutline(ctx: CanvasRenderingContext2D, outline: string, lineWidth: number) {
  const path = new Path2D(outline);
  ctx.fillStyle = "rgba(255, 74, 28, 0.16)"; ctx.fill(path);
  ctx.strokeStyle = "#ff4a1c"; ctx.lineWidth = lineWidth; ctx.lineJoin = "round"; ctx.stroke(path);
}

function drawFaz(source: HTMLImageElement, outline: string, areaMm2: number, scanMm: number) {
  const { cx, cy, r, angle, w, vx, vy } = fazGeometry(outline, areaMm2, scanMm);
  const [ctx, size] = canvas(900, 900);
  const px = w / size; // one output pixel in scan units
  ctx.scale(1 / px, 1 / px); ctx.translate(-vx, -vy);
  ctx.drawImage(source, 0, 0, 1000, 1000);
  drawOutline(ctx, outline, 6 * px);
  ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 3 * px; ctx.setLineDash([10 * px, 8 * px]);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  for (const a of [angle, angle + Math.PI / 2]) { ctx.moveTo(cx - r * Math.cos(a), cy - r * Math.sin(a)); ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  ctx.stroke();
  return ctx.canvas.toDataURL("image/jpeg", 0.88);
}
