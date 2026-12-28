import { clinicalEvidenceSources, formatPercent, getCaseClassification, getClinicalResultLabel } from "../clinical-analysis";
import type { CaseRecord, ReviewRecord, ViewId } from "../types";
import { analysisProvenance, engineLabel, hasUsableMeasurements, isSyntheticCase } from "../analysis-presentation";
import { FactList, SectionHeading } from "./shared";
import { canReleaseResearchReport } from "../case-state";
import { simulatedMetrics } from "../demo-data";

export function ReportView({
  selectedCase,
  selectedReview,
  isDownloading,
  onBack,
  onDownload,
  demo = false,
  onApproveDownload,
  onReview,
}: {
  onReview?: () => void;
  demo?: boolean;
  onApproveDownload?: () => void;
  selectedCase: CaseRecord;
  selectedReview: ReviewRecord;
  isDownloading: boolean;
  onBack: (viewId: ViewId) => void;
  onDownload: () => void;
}) {
  const classification = getCaseClassification(selectedCase);
  const releasable = canReleaseResearchReport(selectedCase);
  const isApproved = selectedReview.decision === "Approved for release" && releasable;
  const metrics = selectedCase.analysisMetrics;
  const measured = hasUsableMeasurements(selectedCase);
  const demoRelease = demo && !isApproved && releasable;
  const pdfEnabled = isApproved || demoRelease;
  const pdfLabel = isDownloading ? "Preparing PDF..." : demoRelease ? "Approve & download PDF" : "Download PDF";
  const pdfClick = isApproved ? onDownload : onApproveDownload;

  const vision = metrics?.visionResult;
  const simulated = simulatedMetrics(selectedCase.id);
  const facts: [string, string][] = [
    ["Case ID", selectedCase.id],
    ["Age and sex", `${selectedCase.age}, ${selectedCase.sex === "F" ? "female" : "male"}`],
    ["Scan", `${selectedCase.scanType} ${selectedCase.eye}`],
    ...(isSyntheticCase(selectedCase) ? [["Context", selectedCase.context] as [string, string]] : []),
    ["Image quality", selectedCase.qualityLabel],
    ["Analysis result", classification.kind === "quality_blocked" ? getClinicalResultLabel(classification.kind) : `${getClinicalResultLabel(classification.kind)}. No disease classifier is available.`],
    ["Vessel density", metrics && measured ? formatPercent(metrics.vesselDensity) : demo ? `${formatPercent(simulated.vesselDensity)} (simulated)` : "N/A"],
    ["Central non-vessel fraction", metrics && measured ? formatPercent(metrics.fazRiskProxy) : demo ? `${formatPercent(simulated.faz)} (simulated)` : "N/A"],
    ...(measured && vision?.alzheimerFazIndex != null && vision.fazAreaMm2 != null ? [
      ["FAZ area", `${vision.fazAreaMm2.toFixed(3)} mm²`],
      ["Alzheimer FAZ index", `${vision.alzheimerFazIndex.toFixed(2)}, from published averages. Not a validated classifier or a diagnosis.`],
    ] as [string, string][] : []),
    ["Measured by", engineLabel(selectedCase)],
    ["Doctor review", selectedReview.decision],
    ["Reviewer", selectedReview.reviewer],
    ["Follow-up", selectedReview.followUpWindow],
    ["Review updated", selectedReview.updatedAt],
  ];

  return (
    <section className="view active" aria-labelledby="report-title">
      <SectionHeading
        id="report-title"
        title="Research report preview"
        note={isApproved ? "Doctor approval is complete. The PDF is ready for download." : !releasable ? "Preview only. This image has no measured result, so there is no PDF to release. Upload a clearer scan." : demoRelease ? "Preview only. With demo data on, one click records the approval and downloads the PDF." : "Preview only. The download is locked until doctor approval."}
        actions={<>
          <button className="primary-button" type="button" onClick={pdfClick} disabled={isDownloading || !pdfEnabled}>{pdfLabel}</button>
          <button className="ghost-button" type="button" onClick={() => window.print()}>Print</button>
          {releasable && !isApproved ? <button className="ghost-button" type="button" onClick={() => (onReview ? onReview() : onBack("dashboard"))}>Review and approve case</button> : null}
        </>}
      />

      <article className="panel report-document" aria-labelledby="report-document-title">
        <h2 id="report-document-title">Eyezheimer research measurement report</h2>
        {demo ? <p className="print-only">Demo mode was on when this page was printed. Values marked (simulated) are made up for layout preview and are not measurements.</p> : null}
        <FactList rows={facts} />

        <div className="report-visuals">
          <ReportScanFrame
            alt={`Report source scan for ${selectedCase.uploadedFileName ?? selectedCase.id}`}
            label={isSyntheticCase(selectedCase) ? "Synthetic source image" : "Uploaded source image"}
            src={selectedCase.uploadedImageUrl}
          />
          <ReportScanFrame
            alt={`Returned vessel segmentation mask for ${selectedCase.id}`}
            label="Vessel segmentation mask"
            src={measured ? vision?.segmentationMaskDataUrl : undefined}
          />
        </div>

        <section className="report-section">
          <h3>Research interpretation</h3>
          <p>{classification.finding}</p>
          {classification.evidence.map((item) => <p key={item}>{item}</p>)}
        </section>

        <section className="report-section">
          <h3>Acquisition and review guidance</h3>
          <p>{classification.recommendation}</p>
        </section>

        <section className="report-section">
          <h3>Doctor note</h3>
          <p>{selectedReview.note}</p>
        </section>

        <section className="report-section">
          <h3>Analysis provenance</h3>
          <p>Research only. Reviewer approval does not validate a disease classifier. De-identification and consent are not independently verified by this report.</p>
          <FactList rows={analysisProvenance(selectedCase)} />
        </section>

        <section className="report-section">
          <h3>Evidence references</h3>
          <ul>
            {clinicalEvidenceSources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">{source.label}</a>
              </li>
            ))}
          </ul>
        </section>
      </article>
    </section>
  );
}

function ReportScanFrame({ alt, label, src }: { alt: string; label: string; src?: string }) {
  return (
    <figure className="report-scan-frame">
      <div className="retina-scan report-scan uploaded-scan-frame">
        {src ? (
          // Local object URLs and returned masks are displayed without image optimization.
          // eslint-disable-next-line @next/next/no-img-element
          <img alt={alt} src={src} />
        ) : <p>N/A, no image available</p>}
      </div>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
