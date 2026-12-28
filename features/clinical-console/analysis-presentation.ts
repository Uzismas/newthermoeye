import type { CaseRecord, VisionResult } from "./types";

export function isSyntheticCase(caseRecord: CaseRecord) {
  return caseRecord.id.startsWith("TE-REF-") || caseRecord.context.toLowerCase().includes("synthetic");
}

export function hasUsableMeasurements(caseRecord: CaseRecord) {
  const result = caseRecord.analysisMetrics?.visionResult;
  return result?.analysisStatus === "measured";
}

/** The engine in plain words; the provenance list keeps the recorded id. */
export function engineLabel(caseRecord: CaseRecord) {
  const engine = caseRecord.analysisMetrics?.visionResult?.engine;
  if (engine === "onnx_vessel_unet") return "AI vessel model (U-Net)";
  if (engine === "heuristic_research_baseline") return "Brightness baseline, not the AI";
  return engine ?? (isSyntheticCase(caseRecord) ? "Synthetic fixture" : "Unavailable");
}

export function analysisProvenance(caseRecord: CaseRecord): Array<[string, string]> {
  const result = caseRecord.analysisMetrics?.visionResult;
  return [
    ["Data source", isSyntheticCase(caseRecord) ? "Synthetic demonstration / research only" : "Uploaded image / research only"],
    ["Analysis status", result?.analysisStatus ?? "Unavailable"],
    ["Engine", result?.engine ?? (isSyntheticCase(caseRecord) ? "ruleset (synthetic fixture)" : "none")],
    ["Model version", result?.modelVersion ?? "N/A"],
    ["Model task", result?.modelTask ?? "N/A"],
    ["Trained segmentation connected", result?.trainedModelConnected === true ? "Yes (vessel segmentation only)" : "No"],
    ["Disease classifier", "Unavailable"],
    ["Preprocessing version", result?.preprocessingVersion ?? "N/A"],
    ["Input mode", result?.inputMode ?? "N/A"],
    ["Input dimensions", result?.imageWidth && result?.imageHeight ? `${result.imageWidth} x ${result.imageHeight}` : "N/A"],
    ["Color conversion", result?.colorConversion ?? "N/A"],
    ["Segmentation threshold", result?.threshold == null ? "N/A" : String(result.threshold)],
    ["Metric unit", result?.metricUnit ?? "percent_0_100"],
    ["Quality gate", result?.qualityStatus ?? "Not evaluated"],
    ["Modality gate", result?.modalityGateStatus ?? "Not evaluated"],
    ["Modality reason", result?.modalityGateReason ?? "N/A"],
    ["Failure reason", result?.failureReason ?? "N/A"],
    ["Request ID", result?.requestId ?? "N/A"],
    ["File SHA-256", result?.fileHash ?? "N/A"],
    ["Analysis timestamp", result?.timestamp ?? "N/A"],
  ];
}

/** Records saved before scan-size support assumed 3 mm. */
export function scanSizeLabel(result: VisionResult | undefined) {
  if (result?.scanSizeSource === "too_wide") return "Wider than 6 mm, not known";
  const mm = result?.scanSizeMm ?? 3;
  const source = result?.scanSizeSource === "operator" ? "entered by operator"
    : result?.scanSizeSource === "model" ? `estimated by AI, ${Math.round((result.scanSizeConfidence ?? 0) * 100)}% sure` : "assumed";
  return `${mm} × ${mm} mm (${source})`;
}
