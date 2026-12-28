import { formatPercent, getCaseClassification, getClinicalResultLabel } from "../clinical-analysis";
import { analysisProvenance, hasUsableMeasurements } from "../analysis-presentation";
import type { CaseRecord, ClinicalClassification, ReviewRecord } from "../types";
import type { ReportImages } from "../report-images";
import { picturePage, scorePage } from "./report-pages";
import { createResearchPdf } from "./research-pdf";

export function buildReportPdf({ caseRecord, review, images = {} }: {
  caseRecord: CaseRecord; classification: ClinicalClassification; review: ReviewRecord; images?: ReportImages;
}) {
  const classification = getCaseClassification(caseRecord);
  const metrics = caseRecord.analysisMetrics;
  const measured = hasUsableMeasurements(caseRecord);
  const reportNumber = `TE-RPT-${caseRecord.id.replace(/[^A-Z0-9-]/gi, "")}`;
  const lines = [
    `Report number: ${reportNumber}`,
    "Purpose: research image measurements only; not a disease diagnosis",
    "Disease classification: Indeterminate",
    "Disease risk: N/A (no disease classifier exists; any estimate on page 1 comes from published averages only)",
    "Disease confidence: N/A",
    `Acquisition status: ${getClinicalResultLabel(classification.kind)}`,
    `Review status: ${review.decision}`,
    "Reviewer approval does not establish clinical validity.",
    `Case: ${caseRecord.id}`,
    `Patient context: ${caseRecord.context}`,
    `Scan: ${caseRecord.scanType} / ${caseRecord.eye} / ${caseRecord.qualityLabel}`,
    `Image quality: ${formatPercent(metrics?.qualityScore)}`,
    `Vessel density proxy: ${formatPercent(measured ? metrics?.vesselDensity : null)}`,
    `Central non-vessel fraction (research proxy): ${formatPercent(measured ? metrics?.fazRiskProxy : null)}`,
    `Perfusion density proxy: ${formatPercent(measured ? metrics?.perfusionDensityProxy : null)}`,
    metrics?.visionResult?.scanSizeSource === "too_wide" ? "FAZ area: N/A, the scan looks wider than 6 mm and its size was not given" : `FAZ area (${metrics?.visionResult?.scanSizeMm ?? 3} mm scan, size ${metrics?.visionResult?.scanSizeSource ?? "assumed"}): ${measured && metrics?.visionResult?.fazAreaMm2 != null ? `${metrics.visionResult.fazAreaMm2.toFixed(3)} mm2` : "N/A"}`,
    `Alzheimer FAZ index (literature-based, 0-1): ${measured && metrics?.visionResult?.alzheimerFazIndex != null ? metrics.visionResult.alzheimerFazIndex.toFixed(2) : "N/A"}`,
    "The index compares FAZ area with published healthy eyes (0.266 +/- 0.097 mm2, Samara 2015) and a 2025 meta-analysis of Alzheimer studies (0.33 SD, p = 0.06). Not a validated classifier; accuracy not measured; not a diagnosis.",
    "",
    "Research interpretation",
    classification.finding,
    classification.recommendation,
    ...classification.evidence,
    "",
    "Analysis provenance",
    ...analysisProvenance(caseRecord).map(([key, value]) => `${key}: ${value}`),
    "",
    "Review record",
    `Reviewer: ${review.reviewer}`,
    `Follow-up: ${review.followUpWindow}`,
    `Updated: ${review.updatedAt}`,
    `Reviewer note (user entered): ${review.note}`,
    "",
    "De-identification and consent are not independently verified by this report.",
    "Synthetic fixtures have no patient disease ground truth.",
  ];
  return { bytes: createResearchPdf("Report details", lines, { first: [scorePage(caseRecord, review, reportNumber), ...picturePage(images)] }), fileName: `${reportNumber}.pdf`, reportNumber };
}
