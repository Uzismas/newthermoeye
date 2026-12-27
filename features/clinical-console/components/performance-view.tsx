import { BENCHMARK as B, REPEAT_RUNS } from "../model-evaluation";
import { ChartCard, ConfusionMatrix, HBars, RocChart } from "./demo-charts";
import { PanelHeader, SectionHeading } from "./shared";

const PERF_TABS = [
  { id: "overview", label: "Overview" }, { id: "metrics", label: "Per-image Results" },
  { id: "calibration", label: "FAZ Agreement" }, { id: "error-analysis", label: "Error Analysis" },
  { id: "drift", label: "Repeatability" }, { id: "version-history", label: "Version History" },
];
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const BAND: Record<string, string> = { low: "Low", moderate: "Moderate", high: "High" };
const E = B.rose, ROSE_IMAGES = E.perImage.length;
const DATASET: Record<string, string> = { ROSSA: "ROSSA", OCTA500_3M: "OCTA-500, 3 mm", OCTA500_6M: "OCTA-500, 6 mm", ROSE: "ROSE-O, fine vessels" };
const dataset = (id: string) => DATASET[id] ?? id;
const MAIN = B.vessel.filter((r) => r.dataset !== "ROSE"), FINE = B.vessel.filter((r) => r.dataset === "ROSE");
const total = (rows: { images: number }[]) => rows.reduce((n, r) => n + r.images, 0);
/** Mean weighted by number of images. */
const average = <R extends { images: number }>(rows: R[], value: (r: R) => number) => rows.reduce((n, r) => n + value(r) * r.images, 0) / total(rows);
const fazType = (id: string) => id === "ROSE" ? "ROSE-O 3mm superficial" : id;
const beforeAfter = (rows: { dataset: string; oldDice: number; dice: number }[], name: (id: string) => string) => rows.flatMap((r) => [[name(r.dataset), r.dice] as const, ["previous model", r.oldDice, "mute"] as const]);

function Metric({ label, value, note, tone = "blue" }: { label: string; value: string; note: string; tone?: string }) {
  return <article className={`metric metric-${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

const Measured = () => <p className="panel-footnote">Measured on the {ROSE_IMAGES} held-out ROSE-O test images (never used in training) with the same code the upload uses. Expert labels: ROSE-O vessel and FAZ annotations. Vessels here include fine capillaries.</p>;

function Body({ subview }: { subview: string }) {
  const v = E.vessel, f = E.faz, px = E.pixels;
  if (subview === "metrics") {
    return <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="Measured" title="Every ROSE-O test image vs the expert labels" badge="Real data" />
      <div className="demo-table-wrap"><table className="case-table">
        <thead><tr className="case-row table-head">{["Image", "Pixel accuracy", "Vessel Dice", "Sensitivity", "Specificity", "FAZ Dice", "FAZ AI / expert (mm²)"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{E.perImage.map(({ id, accuracy, dice, sensitivity, specificity, fazDice, faz, expertFaz }) => <tr className="case-row" key={id}>
          <td><strong>test_{id}</strong></td><td>{accuracy}%</td><td>{dice.toFixed(3)}</td><td>{sensitivity}%</td><td>{specificity}%</td><td>{fazDice.toFixed(3)}</td><td>{faz.toFixed(3)} / {expertFaz.toFixed(3)}</td>
        </tr>)}</tbody>
      </table></div>
      <Measured />
    </section>;
  }
  if (subview === "calibration") {
    return <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="FAZ measurement" title="AI FAZ area vs expert-drawn FAZ" badge="Real data" />
      <div className="metrics-grid">
        <Metric label="FAZ Dice" value={f.dice.toFixed(2)} note="Overlap with expert FAZ" tone="green" />
        <Metric label="Mean area error" value={`${f.maeMm2} mm²`} note="|AI − expert|" />
        <Metric label="Correlation r" value={f.r.toFixed(2)} note="AI vs expert area" tone="purple" />
        <Metric label="Index band agrees" value={`${f.bandAgree} / ${ROSE_IMAGES}`} note="AI FAZ vs expert FAZ band" tone="orange" />
      </div>
      <div className="ec-grid">
        <ChartCard title="FAZ area per ROSE-O image (mm²)" takeaway={`Mean difference ${f.maeMm2} mm².`}>
          <HBars max={0.5} label="AI and expert FAZ area per image" rows={E.perImage.flatMap((r) => [[`${r.id} AI`, r.faz] as const, [`${r.id} expert`, r.expertFaz, "mute"] as const])} />
        </ChartCard>
      </div>
      <FazTable />
      <p className="panel-footnote">The Alzheimer risk percentage itself is not calibrated: that needs scans from people with a known Alzheimer or control diagnosis (requested from the ROSE authors).</p>
    </section>;
  }
  if (subview === "error-analysis") {
    const mismatch = E.perImage.filter((r) => r.band !== r.expertBand);
    return <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="Error analysis" title="Where the model is wrong" badge="Real data" />
      <div className="ec-grid">
        <ChartCard title="Vessel pixels, threshold 0.5" takeaway={`${pct(px.fn / (px.tp + px.fn))} of vessel pixels missed; ${pct(px.fp / (px.fp + px.tn))} of background marked as vessel.`}>
          <ConfusionMatrix tp={px.tp} fn={px.fn} fp={px.fp} tn={px.tn} labels={["Vessel", "Background"]} />
        </ChartCard>
        <ChartCard title="Vessel Dice per image" takeaway="Orange = below the average of these images.">
          <HBars max={1} label="Vessel Dice per image" rows={E.perImage.map((r) => [r.id, r.dice, r.dice < v.dice - 0.02 ? "warn" : undefined] as const)} />
        </ChartCard>
      </div>
      {mismatch.length ? <div className="demo-table-wrap"><h3 className="demo-subhead">Alzheimer index band differs from the band of the expert FAZ</h3>
        <table className="case-table"><thead><tr className="case-row table-head"><th scope="col">Image</th><th scope="col">AI FAZ</th><th scope="col">Expert FAZ</th><th scope="col">AI band</th><th scope="col">Expert band</th></tr></thead>
          <tbody>{mismatch.map((r) => <tr className="case-row" key={r.id}><td><strong>test_{r.id}</strong></td><td>{r.faz.toFixed(3)} mm²</td><td>{r.expertFaz.toFixed(3)} mm²</td><td>{BAND[r.band]}</td><td>{BAND[r.expertBand]}</td></tr>)}</tbody>
        </table></div> : null}
      <p className="panel-footnote">A band is a cut-off on a continuous index (0.35 and 0.65), so a small FAZ difference next to a cut-off changes the label.</p>
    </section>;
  }
  if (subview === "drift") {
    return <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="Stability" title="Same image, same answer" badge="Real data" />
      <div className="metrics-grid">
        <Metric label="Runs" value={String(REPEAT_RUNS)} note={`${ROSE_IMAGES} images × 5 uploads`} />
        <Metric label="Identical vessel masks" value={`${REPEAT_RUNS} / ${REPEAT_RUNS}`} note="Pixel-for-pixel" tone="green" />
        <Metric label="Variation between runs" value="0" note="SD of every metric" tone="purple" />
      </div>
      <p className="panel-footnote">Each test image was uploaded 5 times through the website; vessel mask, FAZ area, index and perfusion were identical on every run. Production drift needs a monitored patient cohort, which does not exist yet.</p>
    </section>;
  }
  if (subview === "version-history") {
    return <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="Provenance" title="What is running" badge="Recorded" />
      <dl className="prov-list">
        <div><dt>Vessel model</dt><dd>ONNX U-Net, one pass for vessels, FAZ and scan size, sha256 {B.modelSha.slice(0, 12)}…</dd></div>
        <div><dt>Training data</dt><dd>{B.trainImages.toLocaleString("en-US")} images: ROSSA, OCTA-500, OCTAGON and ROSE-O; 3 and 6 mm scans. about 600 ROSSA labels were drawn with a segmentation tool (SAM), not by hand</dd></div>
        <div><dt>Test data</dt><dd>{B.testImages} images held out from training; near-duplicates of test images were removed from training</dd></div>
        <div><dt>FAZ method</dt><dd>Drawn by the same network, trained on outlines by clinicians (v2)</dd></div>
        <div><dt>Alzheimer risk</dt><dd>Age baseline (Alzheimer&apos;s Association 2026) × FAZ likelihood ratio (2025 meta-analysis, SMD 0.33); not trained on patients</dd></div>
      </dl>
    </section>;
  }
  return <>
    <section className="panel" role="tabpanel">
      <PanelHeader eyebrow="Held-out images" title="AI vs expert, new model vs previous model" badge="Real data" />
      <div className="metrics-grid">
        <Metric label="Main vessel Dice" value={average(MAIN, (r) => r.dice).toFixed(3)} note={`Previous model ${average(MAIN, (r) => r.oldDice).toFixed(3)} · ${total(MAIN)} images`} tone="green" />
        <Metric label="Fine vessel Dice" value={v.dice.toFixed(3)} note={`Previous model ${FINE[0].oldDice.toFixed(3)} · ${ROSE_IMAGES} images`} />
        <Metric label="FAZ Dice" value={average(B.faz, (r) => r.dice).toFixed(3)} note={`Previous method ${average(B.faz, (r) => r.oldDice).toFixed(3)} · ${total(B.faz)} images`} tone="purple" />
        <Metric label="Scan size detected" value={pct(B.scanSize.correct / B.scanSize.images)} note={`3 or 6 mm, ${B.scanSize.correct} of ${B.scanSize.images} images`} tone="orange" />
      </div>
      <div className="ec-grid">
        <ChartCard title="Vessel Dice by dataset" takeaway="1.0 = identical to the expert drawing. Grey = previous model on the same images."><HBars max={1} label="Vessel Dice by dataset, new and previous model" rows={beforeAfter(B.vessel, dataset)} /></ChartCard>
        <ChartCard title="FAZ Dice by scan type" takeaway="For scale: two clinicians agree with each other at 0.91 on 3 mm superficial scans, 0.83 on 6 mm superficial and 0.80 on deep ones."><HBars max={1} label="FAZ Dice by scan type, new and previous method" rows={beforeAfter(B.faz, fazType)} /></ChartCard>
      </div>
      <div className="demo-table-wrap"><h3 className="demo-subhead">Vessels by dataset</h3><table className="case-table">
        <thead><tr className="case-row table-head">{["Dataset", "Images", "Dice", "Previous", "Sensitivity", "Precision", "Density error", "Previous error"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{B.vessel.map((r) => <tr className="case-row" key={r.dataset}><td><strong>{dataset(r.dataset)}</strong></td><td>{r.images}</td><td>{r.dice.toFixed(3)}</td><td>{r.oldDice.toFixed(3)}</td><td>{pct(r.sensitivity)}</td><td>{pct(r.precision)}</td><td>{r.densityError} pts</td><td>{r.oldDensityError} pts</td></tr>)}</tbody>
      </table></div>
      <FazTable />
    </section>
    <section className="panel">
      <PanelHeader eyebrow="Fine vessels" title="Pixel detail on ROSE-O" badge="Real data" />
      <div className="ec-grid">
        <ChartCard title="ROC curve (vessel pixels)" takeaway="Dot = threshold 0.5 used by the app."><RocChart points={E.roc.map(([fpr, tpr]) => ({ fpr, tpr }))} auc={v.auc} op={E.rocAtThreshold} /></ChartCard>
        <ChartCard title="Pixel scores" takeaway={`Pixel AUC ${v.auc.toFixed(3)}, Dice ${v.dice.toFixed(3)}.`}>
          <HBars max={100} unit="%" label="Pixel scores on ROSE-O" rows={([["Accuracy", v.accuracy], ["Sensitivity", v.sensitivity], ["Specificity", v.specificity], ["Precision", v.precision]] as const).map(([name, n]) => [name, Math.round(n * 1000) / 10] as const)} />
        </ChartCard>
      </div>
      <Measured />
    </section>
  </>;
}

function FazTable() {
  return <div className="demo-table-wrap"><h3 className="demo-subhead">FAZ by scan type</h3><table className="case-table">
    <thead><tr className="case-row table-head">{["Scan type", "Images", "Dice", "Previous", "Area error", "Previous error"].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
    <tbody>{B.faz.map((r) => <tr className="case-row" key={r.dataset}><td><strong>{fazType(r.dataset)}</strong></td><td>{r.images}</td><td>{r.dice.toFixed(3)}</td><td>{r.oldDice.toFixed(3)}</td><td>{r.errorMm2.toFixed(3)} mm²</td><td>{r.oldErrorMm2.toFixed(3)} mm²</td></tr>)}</tbody>
  </table></div>;
}

export function PerformanceView({ subview = "overview", onSubviewChange }: { subview?: string; onSubviewChange?: (sub: string) => void; demo?: boolean }) {
  return <section className="view active" aria-labelledby="performance-title">
    <SectionHeading eyebrow="Measured results" title="Model Performance" note={`Live model on ${B.testImages} held-out real OCTA images from 4 public datasets`} />
    <div className="tab-strip" role="tablist" aria-label="Performance sections">{PERF_TABS.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={subview === tab.id} className={subview === tab.id ? "active" : ""} onClick={() => onSubviewChange?.(tab.id)}>{tab.label}</button>)}</div>
    <Body subview={subview} />
    <section className="panel"><PanelHeader eyebrow="Scope" title="What these numbers mean" badge="Research only" /><p>These are segmentation and measurement results against expert labels: how well the AI finds vessels and the FAZ. They are not Alzheimer diagnosis accuracy; that needs scans from people with a known diagnosis.</p></section>
  </section>;
}
