import { formatPercent, getCaseClassification, getClinicalResultLabel } from "../clinical-analysis";
import { engineLabel, isSyntheticCase, scanSizeLabel } from "../analysis-presentation";
import { demoCases, demoOps, type DemoCase } from "../demo-data";
import { buildTasks, caseStage, pct, reviewFor } from "../tasks";
import type { CaseRecord, ReviewDecision, ReviewRecord, ViewId } from "../types";
import { AiOverlayPanel, ScanPanel } from "./analysis-view";
import { ChartCard, HBars, Histogram, LegendItem, StackedBars, chartColor } from "./demo-charts";
import { DataTable, FactList, PanelHeader, SectionHeading, SummaryStrip } from "./shared";

export function DashboardView({
  cases,
  reviews,
  selectedCase,
  selectedReview,
  onCaseSelect,
  onNavigate,
  reviewer,
  onReviewSubmit,
  onPreviewReport,
  demo = false,
}: {
  demo?: boolean;
  cases: CaseRecord[];
  reviews: Record<string, ReviewRecord>;
  selectedCase: CaseRecord;
  selectedReview: ReviewRecord;
  onCaseSelect: (caseId: string) => void;
  onNavigate: (viewId: ViewId) => void;
  reviewer: string;
  onReviewSubmit: (review: ReviewRecord) => void;
  onPreviewReport: () => void;
}) {
  const realMeasured = cases.filter((item) => caseStage(item) === "measured");
  const realBlocked = cases.filter((item) => caseStage(item) === "blocked").length;
  // Demo mode swaps in simulated aggregates for the whole workspace; the recent-cases table stays real.
  const total = demo ? demoOps.total : cases.length;
  const blocked = demo ? demoOps.blocked : realBlocked;
  const notEvaluated = demo ? demoOps.notEvaluated : cases.length - realMeasured.length - realBlocked;
  const measuredCases = demo ? { length: demoOps.measured } : realMeasured;
  const synthetic = cases.filter(isSyntheticCase).length;
  const decisions = cases.map((item) => reviewFor(item, reviews, reviewer).decision);
  const approved = demo ? demoOps.approved : decisions.filter((d) => d === "Approved for release").length;
  const rescans = demo ? demoOps.rescans : decisions.filter((d) => d === "Rescan requested").length;
  const tasks = buildTasks(cases, reviews, reviewer);
  const waitingReview = demo ? demoOps.waitingReview : tasks.filter((t) => t.kind === "review").length;
  const densities = realMeasured
    .map((item) => item.analysisMetrics?.vesselDensity)
    .filter((value): value is number => typeof value === "number");
  const meanDensity = demo ? demoOps.meanDensity : densities.length ? densities.reduce((a, b) => a + b, 0) / densities.length : null;
  const evaluated = measuredCases.length + blocked;
  // Real work first, so the dashboard stays short; the full list lives in Patients.
  const recent = [...cases].filter((item) => !demo || caseStage(item) !== "not-evaluated").sort((a, b) => Number(caseStage(a) === "not-evaluated") - Number(caseStage(b) === "not-evaluated")).slice(0, 6);
  const need = Math.max(0, 6 - recent.length);
  const simulatedRows = demo && need > 0 ? demoCases.slice(-need).reverse() : [];

  const metrics = [
    { label: "Cases in workspace", value: String(total), note: demo ? "Simulated workspace totals" : `${synthetic} synthetic reference cases` },
    { label: "Measured cases", value: String(measuredCases.length), note: "Vessel segmentation completed" },
    { label: "Mean vessel density", value: meanDensity == null ? "N/A" : formatPercent(meanDensity), note: "Across measured cases" },
    { label: "Quality pass rate", value: evaluated ? `${pct(measuredCases.length, evaluated)}%` : "N/A", note: `${blocked} of ${evaluated} blocked` },
    { label: "Reviews waiting", value: String(waitingReview), note: `No decision yet; ${rescans} ${rescans === 1 ? "rescan" : "rescans"} requested` },
  ];

  return (
    <section className="view active" aria-labelledby="dashboard-title">
      <SectionHeading
        id="dashboard-title"
        title="Dashboard"
        note="Vessel-segmentation research view. Disease classification is not available; every report needs a reviewer decision."
        actions={<button className="ghost-button" type="button" onClick={() => onNavigate("tasks")}>Open Task Manager</button>}
      />

      <SummaryStrip label="Workspace summary" items={metrics} />

      <div className={selectedCase.uploadedImageUrl ? "dashboard-top" : undefined}>
      {selectedCase.uploadedImageUrl ? <SelectedScan selectedCase={selectedCase} onOpenAnalysis={() => onNavigate("analysis")} /> : null}
      <StatusDashboard
        total={total}
        measured={measuredCases.length}
        blocked={blocked}
        notEvaluated={notEvaluated}
        approved={approved}
        densities={demo ? demoCases.slice(0, demoOps.measured).map((c) => c.vesselDensity) : densities}
        beside={Boolean(selectedCase.uploadedImageUrl)}
        cases={cases}
        eyes={demo ? demoOps.eyes : undefined}
        demo={demo}
      />
      </div>

      <div className="dashboard-work">
      <section className="panel">
        <PanelHeader title="Recent Analyses" badge={`${recent.length + simulatedRows.length} of ${total}`} />
        <CaseTable cases={recent} simulated={simulatedRows} selectedCaseId={selectedCase.id} onCaseSelect={onCaseSelect} />
        <div className="actions-row">
          <button className="ghost-button" type="button" onClick={() => onNavigate("analysis")}>Go to Analysis Results</button>
          <button className="ghost-button" type="button" onClick={() => onNavigate("patients")}>View all {total} cases</button>
        </div>
      </section>

      <ActiveCasePanel
            selectedCase={selectedCase}
            selectedReview={selectedReview}
            reviewer={reviewer}
            onReviewSubmit={onReviewSubmit}
            onOpenAnalysis={() => onNavigate("analysis")}
            onPreviewReport={onPreviewReport}
          />
      </div>
    </section>
  );
}

function StatusDashboard({
  total,
  measured,
  blocked,
  notEvaluated,
  approved,
  densities,
  beside,
  cases,
  eyes: eyesOverride,
  demo = false,
}: {
  eyes?: { eye: string; n: number; measured: number; blocked: number }[];
  demo?: boolean;
  total: number;
  measured: number;
  blocked: number;
  notEvaluated: number;
  approved: number;
  densities: number[];
  /** True when the selected scan takes the left third, so the density chart gets its own row. */
  beside: boolean;
  cases: CaseRecord[];
}) {
  const pipeline: Array<[string, number]> = [
    ["In workspace", total],
    ["Image evaluated", measured + blocked],
    ["Vessels measured", measured],
    ["Review approved", approved],
  ];
  const eyes = eyesOverride ?? (["OD", "OS", "OU"] as const)
    .map((eye) => {
      const group = cases.filter((item) => item.eye === eye);
      return {
        eye,
        n: group.length,
        measured: group.filter((item) => caseStage(item) === "measured").length,
        blocked: group.filter((item) => caseStage(item) === "blocked").length,
      };
    })
    .filter((row) => row.n > 0);
  const blockRate = (row: { measured: number; blocked: number }) => row.blocked / Math.max(row.measured + row.blocked, 1);
  const mostBlocked = eyes.reduce((worst, row) => blockRate(row) > blockRate(worst) ? row : worst, { eye: "", measured: 0, blocked: 0 });

  return (
    <section className="panel">
      <PanelHeader title="Research Operations Status" badge={demo ? "Simulated" : undefined} warning />
      <div className="ec-grid">
        <ChartCard title="Case pipeline" takeaway={`${pct(measured, Math.max(total, 1))}% of cases reach a measured result.`}>
          <HBars label="Case pipeline" rows={pipeline} max={Math.max(total, 1)} />
        </ChartCard>
        <ChartCard title="Outcome by eye" takeaway={mostBlocked.blocked ? `${mostBlocked.eye} scans are blocked most often (${mostBlocked.blocked} of ${mostBlocked.measured + mostBlocked.blocked}).` : "No scan has been blocked."}
          legend={<><LegendItem color={chartColor.deep} label="Measured" /><LegendItem color={chartColor.amber} label="Blocked" /><LegendItem color="#b9c3cc" label="Not evaluated" /></>}>
          <StackedBars label="Analysis outcome by eye" rows={eyes.map((r) => ({ name: r.eye, segs: [
            { n: r.measured, color: chartColor.deep, title: "Measured" },
            { n: r.blocked, color: chartColor.amber, title: "Blocked" },
            { n: Math.max(0, r.n - r.measured - r.blocked), color: "#b9c3cc", title: "Not evaluated" },
          ] }))} />
        </ChartCard>
        <ChartCard wide={beside} title="Vessel density" takeaway={densities.length ? "Number of measured cases at each density." : "No scan has been measured yet."}>
          <Histogram values={densities} unit="%" label="Vessel density of measured cases" />
        </ChartCard>
      </div>
      {notEvaluated > 0 && !demo ? (
        <p className="panel-footnote">
          {notEvaluated} synthetic reference {notEvaluated === 1 ? "case is" : "cases are"} listed for the workflow demo and not yet analysed.
        </p>
      ) : null}
    </section>
  );
}

/** The scan itself first: the AI drawing when there is one, otherwise the source picture. */
function SelectedScan({ selectedCase, onOpenAnalysis }: { selectedCase: CaseRecord; onOpenAnalysis: () => void }) {
  const metrics = selectedCase.analysisMetrics, result = metrics?.visionResult;
  const measured = caseStage(selectedCase) === "measured", src = selectedCase.uploadedImageUrl, mask = result?.segmentationMaskDataUrl;
  const faz = measured ? result?.fazAreaMm2 : null, index = measured ? result?.alzheimerFazIndex : null;
  return (
    <section className="panel scan-dark" aria-labelledby="selected-scan-title">
      <div className="panel-header"><h2 id="selected-scan-title">Selected scan</h2><span className="badge">{isSyntheticCase(selectedCase) ? "Synthetic image" : scanSizeLabel(result)}</span></div>
      {measured && src && mask ? <AiOverlayPanel src={src} mask={mask} outline={faz != null ? result?.fazOutlinePath : null} caseId={selectedCase.id} />
        : <ScanPanel title="Source image" src={src} alt={`Source scan for ${selectedCase.id}`} />}
      <dl className="scan-figures">
        <div><dt>Vessel density</dt><dd>{measured && metrics?.vesselDensity != null ? formatPercent(metrics.vesselDensity) : "N/A"}</dd></div>
        <div><dt>FAZ area</dt><dd>{faz != null ? <>{faz.toFixed(3)} <small>mm²</small></> : "N/A"}</dd></div>
        <div><dt>FAZ index</dt><dd>{index != null ? <>{index.toFixed(2)} <small>of 1</small></> : "N/A"}</dd></div>
      </dl>
      <button className="ghost-button" type="button" onClick={onOpenAnalysis}>{measured ? "Open full analysis" : "Open case"}</button>
    </section>
  );
}

function CaseTable({
  cases,
  simulated = [],
  selectedCaseId,
  onCaseSelect,
}: {
  simulated?: DemoCase[];
  cases: CaseRecord[];
  selectedCaseId: string;
  onCaseSelect: (caseId: string) => void;
}) {
  return (
    <DataTable caption="Recent Eyezheimer cases" head={["Case ID", "Vessel density", "Quality", "Status"]}>
        {cases.map((caseRecord) => (
          <tr className={selectedCaseId === caseRecord.id ? "mine" : undefined} key={caseRecord.id}>
            <td>
              <button
                className={caseRecord.uploadedImageUrl ? "case-select-button with-thumb" : "case-select-button"}
                type="button"
                onClick={() => onCaseSelect(caseRecord.id)}
                aria-pressed={selectedCaseId === caseRecord.id}
              >
                {/* Local object URL or private image route: no image optimisation. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {caseRecord.uploadedImageUrl ? <img src={caseRecord.uploadedImageUrl} alt="" /> : null}
                <strong>{caseRecord.id}</strong>
                <small>
                  {isSyntheticCase(caseRecord) ? "Synthetic, " : ""}{caseRecord.scanType} {caseRecord.eye}
                </small>
              </button>
            </td>
            <td>{caseRecord.analysisMetrics?.vesselDensity != null ? formatPercent(caseRecord.analysisMetrics.vesselDensity) : "N/A"}</td>
            <td>{caseRecord.qualityLabel}</td>
            <td>{caseRecord.status}</td>
          </tr>
        ))}
        {simulated.map((c) => (
          <tr key={c.id}>
            <td><strong>{c.id}</strong><small>Simulated, OCTA {c.eye}</small></td>
            <td>{c.vesselDensity}%</td>
            <td>Passed {Math.round(c.confidence * 100)}%</td>
            <td>{c.status}</td>
          </tr>
        ))}
    </DataTable>
  );
}

function ActiveCasePanel({
  selectedCase,
  selectedReview,
  reviewer,
  onReviewSubmit,
  onOpenAnalysis,
  onPreviewReport,
}: {
  selectedCase: CaseRecord;
  selectedReview: ReviewRecord;
  reviewer: string;
  onReviewSubmit: (review: ReviewRecord) => void;
  onOpenAnalysis: () => void;
  onPreviewReport: () => void;
}) {
  const classification = getCaseClassification(selectedCase);

  return (
    <section className="panel">
      <PanelHeader title="Selected Case Review" />

      <p className={classification.kind === "quality_blocked" ? "case-alert" : undefined}>
        <strong>{classification.kind === "quality_blocked" ? "Acquisition blocked" : getClinicalResultLabel(classification.kind)}.</strong> {classification.finding}
      </p>

      <FactList rows={[
        ["Case code", selectedCase.id],
        ["Patient context", selectedCase.context],
        ["Measured by", engineLabel(selectedCase)],
        ["Decision", selectedReview.decision],
        ["Follow-up", selectedReview.followUpWindow],
      ]} />

      <DoctorReviewPanel
        currentReview={selectedReview}
        reviewer={reviewer}
        onSubmit={onReviewSubmit}
      />

      <div className="actions-row">
        <button className="ghost-button" type="button" onClick={onPreviewReport}>
          Preview report
        </button>
        <button className="ghost-button" type="button" onClick={onOpenAnalysis}>
          Open analysis
        </button>
      </div>
    </section>
  );
}

function DoctorReviewPanel({
  currentReview,
  reviewer,
  onSubmit,
}: {
  currentReview: ReviewRecord;
  reviewer: string;
  onSubmit: (review: ReviewRecord) => void;
}) {
  return (
    <form
      className="review-form"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        onSubmit({
          decision: formData.get("decision") as ReviewDecision,
          followUpWindow: formData.get("followUpWindow") as ReviewRecord["followUpWindow"],
          note: String(formData.get("note") || ""),
          reviewer,
          updatedAt: new Date().toLocaleString([], {
            dateStyle: "medium",
            timeStyle: "short",
          }),
        });
      }}
    >
      <div className="review-form-header">
        <h3>Clinical decision record</h3>
        <span className="badge">{currentReview.updatedAt}</span>
      </div>

      <div className="review-controls">
        <label>
          <span>Decision</span>
          <select name="decision" defaultValue={currentReview.decision} aria-label="Review decision">
            <option>Pending review</option>
            <option>Approved for release</option>
            <option>Follow-up required</option>
            <option>Rescan requested</option>
          </select>
        </label>
        <label>
          <span>Follow-up</span>
          <select name="followUpWindow" defaultValue={currentReview.followUpWindow} aria-label="Follow-up window">
            <option>Routine</option>
            <option>30 days</option>
            <option>90 days</option>
            <option>Rescan first</option>
          </select>
        </label>
      </div>

      <label className="review-note">
        <span>Clinical note</span>
        <textarea
          name="note"
          defaultValue={currentReview.note}
          rows={4}
          aria-label="Clinical review note"
        />
      </label>

      <button className="primary-button" type="submit">
        Save review decision
      </button>
    </form>
  );
}
