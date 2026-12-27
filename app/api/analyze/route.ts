import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { noStoreHeaders, requireConsoleSession } from "@/features/clinical-console/server/store";
import { normalizeLocalResult, unavailableAnalysis } from "@/features/clinical-console/analysis-contract";
import { detectImageMime, mimeMatches, MAX_IMAGE_BYTES, NON_OCT_FILENAME } from "@/features/clinical-console/image-input";
import { fetchAiBackend } from "@/features/clinical-console/server/ai-backend";
import { signAnalysis } from "@/features/clinical-console/server/analysis-receipt";
import { rememberTransientAsset } from "@/features/clinical-console/server/persistence";

export const runtime = "nodejs";
// A sleeping free Render backend needs about a minute to wake; 60 s is the safe maximum on every Vercel plan.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const sessionError = requireConsoleSession(req);
  if (sessionError) return sessionError;
  const requestId = randomUUID(), timestamp = new Date().toISOString();
  let fileHash: string | null = null;
  const error = (message: string, status: number) => NextResponse.json({ error: message, requestId }, { status, headers: noStoreHeaders() });
  try {
    const form = await req.formData();
    const file = form.get("image");
    if (!(file instanceof File) || !file.size) return error("A non-empty image is required.", 400);
    if (file.size > MAX_IMAGE_BYTES) return error("Maximum image size is 4 MB.", 413);
    const bytes = await file.arrayBuffer();
    const mime = detectImageMime(new Uint8Array(bytes));
    if (!mime || !mimeMatches(file.type, mime)) return error("Image signature and MIME type must match JPEG, PNG, WebP, or TIFF.", 415);
    fileHash = createHash("sha256").update(Buffer.from(bytes)).digest("hex");
    if (NON_OCT_FILENAME.test(file.name)) return error("Explicit filename signal indicates a non-OCT photograph; OCT/OCTA retinal scan required.", 422);

    let analysis = unavailableAnalysis("AI service could not be reached, so no measurement was made. Connect the AI backend or run the local demo.");
    try {
      const upload = new FormData();
      upload.append("image", new Blob([bytes], { type: mime }), file.name);
      const scanMm = Number(form.get("scanMm"));
      if (scanMm >= 2 && scanMm <= 25) upload.append("scan_mm", String(scanMm)); // absent: the model estimates it
      const serviceKey = process.env.THERMOEYE_BACKEND_KEY?.trim();
      const response = await fetchAiBackend("/octa/analyze", { method: "POST", body: upload, headers: serviceKey ? { "X-Thermoeye-Key": serviceKey } : undefined }, 55_000);
      if ([400, 413, 415, 422].includes(response.status)) return error("Local decoder rejected this image. Check format, dimensions, and image integrity.", response.status);
      if (response.ok) {
        analysis = normalizeLocalResult(await response.json());
      } else analysis = unavailableAnalysis(`Local inference returned HTTP ${response.status}.`);
    } catch {
      // No inferred or browser fallback measurements are generated.
    }
    analysis = { ...analysis, requestId, timestamp, fileHash, mimeType: mime };
    console.info(JSON.stringify({ event: "octa_analysis", requestId, fileHash, timestamp, mimeType: mime,
      imageMode: analysis.inputMode, width: analysis.imageWidth, height: analysis.imageHeight, decodedFormat: analysis.decodedFormat,
      modalityStatus: analysis.modalityGateStatus, qualityStatus: analysis.qualityStatus, engine: analysis.engine,
      modelVersion: analysis.modelVersion, preprocessingVersion: analysis.preprocessingVersion, metricUnit: analysis.metricUnit,
      status: analysis.analysisStatus, failureReason: analysis.failureReason }));
    const analysisReceipt = signAnalysis(analysis);
    rememberTransientAsset({ fileHash, source: Buffer.from(bytes), sourceMime: mime, maskDataUrl: analysis.segmentationMaskDataUrl });
    return NextResponse.json({ ok: true, analysis, analysisReceipt }, { headers: noStoreHeaders() });
  } catch {
    console.error(JSON.stringify({ event: "octa_request_failed", requestId, fileHash, timestamp }));
    return error("Invalid image analysis request.", 400);
  }
}
