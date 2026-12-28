import { formatPercent, getCaseClassification, getClinicalResultLabel } from "../clinical-analysis";
import { isSyntheticCase } from "../analysis-presentation";
import { demoCases, demoOps, type DemoCase } from "../demo-data";
import { buildTasks, caseStage, pct, reviewFor } from "../tasks";
import type { CaseRecord, ReviewDecision, ReviewRecord, ViewId } from "../types";
import { ChartCard, HBars, LegendItem, StackedBars, chartColor } from "./demo-charts";
import { PanelHeader, SectionHeading } from "./shared";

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
    { label: "Cases in workspace", value: String(total), caption: demo ? "Simulated workspace totals" : `${synthetic} synthetic reference cases` },
    { label: "Measured cases", value: String(measuredCases.length), caption: "Vessel segmentation completed" },
    { label: "Mean vessel density", value: meanDensity == null ? "N/A" : formatPercent(meanDensity), caption: "Across measured cases" },
    { label: "Quality pass rate", value: evaluated ? `${pct(measuredCases.length, evaluated)}%` : "N/A", caption: `${blocked} of ${evaluated} blocked` },
    { label: "Reviews waiting", value: String(waitingReview), caption: "Measured, no decision yet" },
  ];

  return (
    <section className="view active" aria-labelledby="dashboard-title">
      <SectionHeading
        title={<span id="dashboard-title">Dashboard</span>}
        note="Vessel-segmentation research view. Disease classification is not available; every report needs a reviewer decision."
        actions={<>
          <button className="ghost-button" type="button" onClick={() => onNavigate("tasks")}>Open Task Manager</button>
          <button className="primary-button" type="button" onClick={() => onNavigate("cases")}>New scan</button>
        </>}
      />

      <dl className="summary-strip" aria-label="Workspace summary">
        {metrics.map((metric) => (
          <div key={metric.label}>
            <dt>{metric.label}</dt>
            <dd>{metric.value}</dd>
            <small>{metric.caption}</small>
          </div>
        ))}
      </dl>

      <StatusDashboard
        total={total}
        measured={measuredCases.length}
        blocked={blocked}
        notEvaluated={notEvaluated}
        waitingReview={waitingReview}
        approved={approved}
        rescans={rescans}
        cases={cases}
        eyes={demo ? demoOps.eyes : undefined}
        demo={demo}
      />

      <section className="panel queue-panel" aria-labelledby="queue-title">
        <PanelHeader title="Recent Analyses" badge={`${recent.length + simulatedRows.length} of ${total}`} />
        <CaseTable cases={recent} simulated={simulatedRows} selectedCaseId={selectedCase.id} onCaseSelect={onCaseSelect} />
        <div className="panel-link-row">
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
    </section>
  );
}

function StatusDashboard({
  total,
  measured,
  blocked,
  notEvaluated,
  waitingReview,
  approved,
  rescans,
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
  waitingReview: number;
  approved: number;
  rescans: number;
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
  const queue: Array<[string, number, string]> = [
    ["Quality passed", pct(measured, measured + blocked), "good"],
    ["Review pending", pct(waitingReview, Math.max(measured, 1)), "warn"],
    ["Reports approved", pct(approved, Math.max(measured, 1)), "good"],
    ["Rescan requested", pct(rescans, Math.max(total, 1)), "risk"],
  ];

  return (
    <section className="panel status-dashboard" aria-labelledby="status-dashboard-title">
      <PanelHeader title="Research Operations Status" badge={demo ? "Simulated" : "Live data"} badgeTone={demo ? "warning" : "secure"} />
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
        <ChartCard title="Queue status" takeaway="Share of cases at each gate. Amber needs attention.">
          <HBars label="Current queue status" unit="%" max={100} rows={queue.map(([name, v, tone]) => [name, v, tone === "good" ? undefined : "warn"] as const)} />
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
    <table className="case-table">
      <caption className="visually-hidden">Recent Eyezheimer cases</caption>
      <thead>
          <tr className="case-row table-head">
          <th scope="col">Case ID</th>
          <th scope="col">Vessel Density</th>
          <th scope="col">Quality</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {cases.map((caseRecord) => (
          <tr className={`case-row ${selectedCaseId === caseRecord.id ? "active" : ""}`} key={caseRecord.id}>
            <td>
              <button
                className="case-select-button"
                type="button"
                onClick={() => onCaseSelect(caseRecord.id)}
                aria-pressed={selectedCaseId === caseRecord.id}
              >
                <strong>{caseRecord.id}</strong>
                <small>
                  {isSyntheticCase(caseRecord) ? "Synthetic, " : ""}{caseRecord.scanType} {caseRecord.eye}
                </small>
              </button>
            </td>
            <td>{caseRecord.analysisMetrics?.vesselDensity != null ? formatPercent(caseRecord.analysisMetrics.vesselDensity) : "N/A"}</td>
            <td>
              <span className={`status-pill ${caseRecord.analysisMetrics?.visionResult?.analysisStatus === "measured" ? "" : "pending"}`}>
                {caseRecord.qualityLabel ?? (caseRecord.analysisMetrics?.visionResult?.analysisStatus === "measured" ? "Pass" : "Blocked")}
              </span>
            </td>
            <td>
              <span className={`status-pill ${caseRecord.status === "Report ready" ? "" : "pending"}`}>
                {caseRecord.status}
              </span>
            </td>
          </tr>
        ))}
        {simulated.map((c) => (
          <tr className="case-row" key={c.id}>
            <td><strong>{c.id}</strong><small>Simulated, OCTA {c.eye}</small></td>
            <td>{c.vesselDensity}%</td>
            <td><span className="status-pill">Passed {Math.round(c.confidence * 100)}%</span></td>
            <td><span className={`status-pill ${c.status === "Report ready" ? "" : "pending"}`}>{c.status}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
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
    <section className="panel active-case" aria-labelledby="active-case-title">
      <PanelHeader title="Selected Case Review" badge="Research only" />

      <div className={`case-alert ${selectedCase.riskLevel}`}>
        <strong>
          {classification.kind === "quality_blocked" ? "Acquisition blocked" : getClinicalResultLabel(classification.kind)}
        </strong>
        <span>{classification.finding}</span>
      </div>

      <dl className="fact-list">
        <div><dt>Case code</dt><dd>{selectedCase.id}</dd></div>
        <div><dt>Patient context</dt><dd>{selectedCase.context}</dd></div>
        <div><dt>Vessel density</dt><dd>{selectedCase.analysisMetrics?.vesselDensity != null ? formatPercent(selectedCase.analysisMetrics.vesselDensity) : "N/A"}</dd></div>
        <div><dt>Measurement engine</dt><dd>{selectedCase.analysisMetrics?.visionResult?.engine ?? (isSyntheticCase(selectedCase) ? "Synthetic fixture" : "Unavailable")}</dd></div>
        <div><dt>Decision</dt><dd>{selectedReview.decision}</dd></div>
        <div><dt>Follow-up</dt><dd>{selectedReview.followUpWindow}</dd></div>
      </dl>

      <DoctorReviewPanel
        currentReview={selectedReview}
        reviewer={reviewer}
        onSubmit={onReviewSubmit}
      />

      <div className="actions-row">
        <button className="ghost-button" type="button" onClick={onPreviewReport}>
          Preview report
        </button>
        <button className="text-button" type="button" onClick={onOpenAnalysis}>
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
        <div>
          <h3>Clinical decision record</h3>
        </div>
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

      <button className="primary-button wide" type="submit">
        Save review decision
      </button>
    </form>
  );
}
