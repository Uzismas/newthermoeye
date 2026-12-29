/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS loader compiles production TSX in memory for SSR regression checks. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

// Compile production components in memory so assertions exercise rendered output.
for (const ext of [".ts", ".tsx"]) {
  require.extensions[ext] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, filename);
}
const base = "../features/clinical-console/";
const { normalizeAnalysis } = require(base + "analysis-contract.ts");
const { metricsFromAnalysis, normalizeCaseRecord } = require(base + "clinical-analysis.ts");
const { AnalysisView } = require(base + "components/analysis-view.tsx");
const { ReportView } = require(base + "components/report-view.tsx");
const { DashboardView } = require(base + "components/dashboard-view.tsx");
const { InsightsView } = require(base + "components/insights-view.tsx");
const { PerformanceView } = require(base + "components/performance-view.tsx");
const { GovernanceView } = require(base + "components/governance-view.tsx");
const { buildReportPdf } = require(base + "server/report-pdf.ts");
const { buildInsightsPdf } = require(base + "server/insights-pdf.ts");
const { cases } = require(base + "mock-data.ts");
const review = { decision: "Approved for release", note: "Research review only", reviewer: "Test reviewer", followUpWindow: "Routine", updatedAt: "2026-09-19" };
const mask = "data:image/png;base64,iVBORw0KGgo=";
const result = normalizeAnalysis({
  analysisStatus: "measured", engine: "heuristic_research_baseline", metricUnit: "percent_0_100",
  vesselDensity: 16, fazRisk: 0.16, perfusion: null, qualityScore: 85,
  primaryDisease: "alzheimer_risk", riskScore: 92, confidence: 88,
  modelVersion: "baseline-1", modelTask: "vessel_segmentation", preprocessingVersion: "prep-2", threshold: 0.5,
  inputMode: "RGB", colorConversion: "luminance", qualityStatus: "passed", modalityGateStatus: "passed",
  imageWidth: 256, imageHeight: 256, segmentationMaskDataUrl: mask,
});
const measured = normalizeCaseRecord({ id: "TE-TEST-1", age: 60, sex: "F", scanType: "OCTA", eye: "OD", riskLevel: "high", riskScore: 92, confidence: 88, context: "Test upload", density: "High risk", heatmap: "Risk region", qualityLabel: "N/A", status: "Review pending", note: "old diagnosis", uploadedImageUrl: "data:image/png;base64,AAAA", analysisMetrics: metricsFromAnalysis(result) });
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const analysis = render(AnalysisView, { selectedCase: measured });
const report = render(ReportView, { selectedCase: measured, selectedReview: review, isDownloading: false, onBack() {}, onDownload() {} });
for (const html of [analysis, report]) {
  assert.match(html, /16%/);
  assert.match(html, /0\.16%/);
  assert.match(html, /N\/A/);
  assert.match(html, /Central non-vessel fraction/);
  assert.doesNotMatch(html, /arc-gauge|risk-meter|scan-hotspot|scan-density|Confidence 88|92%/);
  assert.match(html, /baseline-1/);
  assert.match(html, /prep-2/);
  assert.match(html, /data:image\/png;base64,iVBORw0KGgo=/);
}
for (const status of ["quality_blocked", "modality_blocked", "unavailable"]) {
  const blocked = normalizeCaseRecord({ ...measured, analysisMetrics: metricsFromAnalysis(normalizeAnalysis({ ...result, analysisStatus: status })) });
  for (const html of [render(AnalysisView, { selectedCase: blocked }), render(ReportView, { selectedCase: blocked, selectedReview: review, isDownloading: false, onBack() {}, onDownload() {} })]) {
    assert.doesNotMatch(html, /16%|scan-hotspot|arc-gauge|iVBORw0KGgo=/);
    assert.match(html, /N\/A/);
    // These can never be approved, so no screen may offer it, nor an export of nothing.
    assert.doesNotMatch(html, /Review and approve|until (doctor )?approval|\(blocked\)/);
    assert.doesNotMatch(html, /<button(?![^>]*disabled)[^>]*>Export DICOM/);
  }
}
// A scan wider than 6 mm without a known size: the page asks for the size and shows no FAZ number or index, real or simulated.
const tooWide = normalizeCaseRecord({ ...measured, analysisMetrics: metricsFromAnalysis(normalizeAnalysis({ ...result, engine: "onnx_vessel_unet", modelVersion: "unet-1", modelTask: "vessel_segmentation", trainedModelConnected: true, fazAreaMm2: 0.076, alzheimerFazIndex: 0.33, alzheimerFazZ: -1.96, scanSizeSource: "too_wide", scanSizeMm: null })) });
for (const demo of [false, true]) {
  const html = render(AnalysisView, { selectedCase: tooWide, demo });
  assert.match(html, /wider than 6 mm/);
  assert.doesNotMatch(html, /0\.076|0\.33 |Alzheimer Risk Index|AI Risk Assessment|Estimated Alzheimer Risk/);
}
assert.match(Buffer.from(require(base + "server/report-pdf.ts").buildReportPdf({ caseRecord: tooWide, review }).bytes).toString("utf8"), /FAZ area: N\/A, the scan looks wider than 6 mm/);
// The index has a floor and a ceiling, and the page says so.
const { FAZ_INDEX_RANGE } = require(base + "alzheimer-risk.ts");
assert.deepEqual(FAZ_INDEX_RANGE.map((v) => v.toFixed(2)), ["0.26", "0.72"]);
const indexed = normalizeCaseRecord({ ...measured, analysisMetrics: metricsFromAnalysis(normalizeAnalysis({ ...result, fazAreaMm2: 0.285, alzheimerFazIndex: 0.5, alzheimerFazZ: 0.2, scanSizeSource: "operator", scanSizeMm: 3 })) });
assert.match(render(AnalysisView, { selectedCase: indexed }), /only run from 0\.26 to 0\.72/);
// The score ring and the risk percentage come from the same FAZ, so both cards must name the same band.
for (const [z, level, name] of [[-1.87, "low", "Low"], [0.6, "moderate", "Moderate"], [3, "high", "High"]]) {
  const score = 1 / (1 + Math.exp(-(0.33 * z - 0.33 ** 2 / 2)));
  const html = render(AnalysisView, { selectedCase: normalizeCaseRecord({ ...indexed, age: 67, analysisMetrics: metricsFromAnalysis(normalizeAnalysis({ ...result, fazAreaMm2: 0.285, alzheimerFazIndex: score, alzheimerFazZ: z, scanSizeSource: "operator", scanSizeMm: 3 })) }) });
  assert.deepEqual([...html.matchAll(/score-level (\w+)/g)].map((m) => m[1]), [level, level]);
  assert.ok(html.includes(`${score.toFixed(2)} out of 1, ${name} band`));
  assert.match(html, /Not a validated classifier/);
}
// The public demo password is offered only while it is the one that works.
const { LoginGate } = require(base + "components/login-gate.tsx");
process.env.NEXT_PUBLIC_DEMO_PASSWORD = "pilot-access";
assert.match(render(LoginGate, { onLogin() {} }), /value="pilot-access"[\s\S]*\/ pilot-access/);
process.env.NEXT_PUBLIC_DEMO_PASSWORD = "";
assert.doesNotMatch(render(LoginGate, { onLogin() {} }), /pilot-access/);
// DICOM export: two cases never share a patient ID or UID, and every UID is valid (no leading zero, at most 64 characters).
const { buildDicomExport } = require(base + "server/dicom-export.ts");
const dicomUids = ["TE-ANNA-01", "TE-BOB-01"].map((id) => {
  const text = Buffer.from(buildDicomExport({ ...measured, id }).bytes).toString("latin1");
  assert.ok(text.includes(id), "the patient ID is the full case id");
  const uids = [...new Set(text.match(/2\.25\.[0-9.]+/g))].filter((uid) => uid !== "2.25.2408303001");
  assert.equal(uids.length, 3, "instance, study and series differ");
  for (const uid of uids) assert.match(uid, /^2\.25\.[1-9][0-9]{0,38}$/);
  return uids;
});
assert.equal(new Set(dicomUids.flat()).size, 6, "similar case ids give different UIDs");
const dashboard = render(DashboardView, { cases: [measured], reviews: {}, selectedCase: measured, selectedReview: review, reviewer: "Test", onCaseSelect() {}, onNavigate() {}, onReviewSubmit() {}, onPreviewReport() {} });
assert.doesNotMatch(dashboard, /risk-meter|1,248|High Risk|Confidence 88|92%/);
assert.match(dashboard, /Measured cases<\/dt><dd>1<\/dd>/);
// The chart sentence follows the data: it used to say "OU scans are blocked most often" with nothing blocked.
assert.match(dashboard, /No scan has been blocked/);
assert.doesNotMatch(dashboard, /blocked most often|not_evaluated/);
const blockedLeft = normalizeCaseRecord({ ...measured, id: "TE-TEST-2", eye: "OS", analysisMetrics: metricsFromAnalysis(normalizeAnalysis({ ...result, analysisStatus: "quality_blocked", qualityStatus: "blocked" })) });
assert.match(render(DashboardView, { cases: [measured, blockedLeft], reviews: {}, selectedCase: measured, selectedReview: review, reviewer: "Test", onCaseSelect() {}, onNavigate() {}, onReviewSubmit() {}, onPreviewReport() {} }), /OS scans are blocked most often \(1 of 1\)/);
// Every measured case lands in exactly one density column, also on the edges and with a single case.
const { binCounts } = require(base + "components/demo-charts.tsx");
for (const values of [[], [7.22], [0, 1.99, 2, 16, 27.4]]) assert.equal(binCounts(values).reduce((sum, bin) => sum + bin.n, 0), values.length);
assert.deepEqual(binCounts([7.22]).filter((bin) => bin.n), [{ from: 6, n: 1 }]);
assert.match(dashboard, /16 to 18%: 1/);
// The scan leads the dashboard with its real numbers; without a picture there is no empty frame.
const dashboardFor = (item) => render(DashboardView, { cases: [item], reviews: {}, selectedCase: item, selectedReview: review, reviewer: "Test", onCaseSelect() {}, onNavigate() {}, onReviewSubmit() {}, onPreviewReport() {} });
assert.match(dashboardFor(indexed), /Selected scan[^]*0\.285[^]*0\.50/);
assert.doesNotMatch(dashboardFor({ ...indexed, uploadedImageUrl: undefined }), /Selected scan|No source image/);
// The FAZ chart shows this scan's measured area and says where its curves come from.
assert.match(render(AnalysisView, { selectedCase: indexed }), /This scan: ?(<!-- -->)?0\.285[^]*Bell curves drawn from published averages/);
for (const html of [render(InsightsView, {}), render(GovernanceView, { auditEvents: [] })]) {
  assert.match(html, /N\/A/);
  assert.doesNotMatch(html, /28,541|0\.82|0\.47|0\.85|3,214|11\.3%/);
}
// Data Insights: aggregates come from the 9 real test scans and are labelled as literature-based estimates.
const insights = render(InsightsView, {});
const benchmark = require("../features/clinical-console/model-benchmark.json");
const inBand = (band) => benchmark.rose.perImage.filter((image) => image.band === band).length;
assert.ok(insights.includes(`${inBand("low")} / ${inBand("moderate")} / ${inBand("high")}`), "band counts come from the benchmark file");
assert.match(insights, /5\.\d%<\/dd>/);
assert.match(insights, /not a validated classifier/);
// Model Performance shows only measured segmentation/FAZ results, never a disease accuracy or simulated numbers.
const perf = render(PerformanceView, {});
for (const row of [...benchmark.vessel, ...benchmark.faz]) assert.ok(perf.includes(row.dice.toFixed(3)) && perf.includes(row.oldDice.toFixed(3)), `${row.dataset}: new and previous scores are both shown`);
assert.match(perf, /Real data/);
assert.match(perf, /not Alzheimer diagnosis accuracy/);
assert.doesNotMatch(perf, /Disease AUC|Simulated|28,541|3,214/);
for (const fixture of cases) {
  assert.equal(fixture.riskScore, null);
  assert.equal(fixture.confidence, null);
  assert.equal(fixture.riskLevel, "indeterminate");
  assert.equal(fixture.analysisMetrics.vesselDensity, null);
  assert.match(fixture.context, /synthetic/i);
  assert.doesNotMatch(fixture.qualityLabel, /Pass 9|Fail 42/);
}
const longReview = { ...review, note: "Long research note. ".repeat(400) + "PAGINATION_END_MARKER" };
const generated = buildReportPdf({ caseRecord: measured, classification: { kind: "alzheimer_risk", finding: "FORGED_DIAGNOSIS" }, review: longReview });
const insight = buildInsightsPdf({ caseRecord: measured });
for (const bytes of [generated.bytes, insight.bytes]) {
  const pdf = Buffer.from(bytes).toString("utf8");
  assert.match(pdf, /Disease risk: N\/A/);
  assert.match(pdf, /Vessel density proxy: 16%/);
  assert.match(pdf, /Central non-vessel fraction \\\(research proxy\\\): 0\.16%/);
  assert.match(pdf, /baseline-1/);
  assert.doesNotMatch(pdf, /FORGED_DIAGNOSIS|28,541|11\.3%|Threshold: 2026\.05/);
}
assert.match(Buffer.from(generated.bytes).toString("utf8"), /PAGINATION_END_MARKER/);
// The released report opens with the score, then the pictures; bad pictures are left out and a scan without a size gets no score.
const jpeg = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 40, 0, 40, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]).toString("base64");
const pdfText = (caseRecord, images) => Buffer.from(buildReportPdf({ caseRecord, review, images }).bytes).toString("latin1");
const illustrated = pdfText({ ...indexed, age: 67 }, { source: jpeg, mask: jpeg, overlay: "data:image/png;base64,AAAA", faz: "javascript:alert(1)" });
assert.equal(illustrated.match(/\/Subtype \/Image/g).length, 2);
assert.match(illustrated, /\(0\.50\) Tj[^]*\(Moderate\) Tj[^]*\(5\.3%\) Tj[^]*\(Vessels found by the AI\) Tj[^]*\(Report details\) Tj/);
assert.match(illustrated, /Not a diagnosis and not a validated classifier/);
assert.doesNotMatch(pdfText(indexed, {}), /Image and segmentation/);
assert.doesNotMatch(pdfText(tooWide, { source: jpeg }), /\(0\.33\)|out of 1\.00|estimated risk\)/);
if (process.argv.includes("--artifacts")) {
  const dir = path.resolve("tmp/pdfs");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "research-report-qa.pdf"), generated.bytes);
  fs.writeFileSync(path.join(dir, "research-insights-qa.pdf"), insight.bytes);
}
console.log("UI safety regression passed: rendered measured/blocked/unavailable states, synthetic fixtures, canonical units, provenance, and paginated PDFs.");
