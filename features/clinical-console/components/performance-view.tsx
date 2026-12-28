import { BENCHMARK as B, REPEAT_RUNS } from "../model-evaluation";
import { ChartCard, ConfusionMatrix, HBars, RocChart } from "./demo-charts";
import { DataTable, FactList, PanelHeader, SectionHeading, SummaryStrip } from "./shared";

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

const Measured = () => <p className="panel-footnote">Measured on the {ROSE_IMAGES} held-out ROSE-O test images (never used in training) with the same code the upload uses. Expert labels: ROSE-O vessel and FAZ annotations. Vessels here include fine capillaries.</p>;

function Body({ subview }: { subview: string }) {
  const v = E.vessel, f = E.faz, px = E.pixels;
  if (subview === "metrics") {
    return <section className="panel" role="tabpanel">
      <PanelHeader title="Every ROSE-O test image vs the expert labels" badge="Real data" />
      <DataTable caption="Results for every ROSE-O test image" head={["Image", "Pixel accuracy", "Vessel Dice", "Sensitivity", "Specificity", "FAZ Dice", "FAZ AI / expert (mm²)"]}>
        {E.perImage.map(({ id, accuracy, dice, sensitivity, specificity, fazDice, faz, expertFaz }) => <tr key={id}>
          <th scope="row">test_{id}</th><td>{accuracy}%</td><td>{dice.toFixed(3)}</td><td>{sensitivity}%</td><td>{specificity}%</td><td>{fazDice.toFixed(3)}</td><td>{faz.toFixed(3)} / {expertFaz.toFixed(3)}</td>
        </tr>)}
      </DataTable>
      <Measured />
    </section>;
  }
  if (subview === "calibration") {
    return <section className="panel" role="tabpanel">
      <PanelHeader title="AI FAZ area vs expert-drawn FAZ" badge="Real data" />
      <SummaryStrip label="Key results" items={[
        { label: "FAZ Dice", value: f.dice.toFixed(2), note: "Overlap with expert FAZ" },
        { label: "Mean area error", value: `${f.maeMm2} mm²`, note: "|AI − expert|" },
        { label: "Correlation r", value: f.r.toFixed(2), note: "AI vs expert area" },
        { label: "Index band agrees", value: `${f.bandAgree} / ${ROSE_IMAGES}`, note: "AI FAZ vs expert FAZ band" },
      ]} />
      <div className="ec-grid">
        <ChartCard title="FAZ area per ROSE-O image (mm²)" takeaway={`Mean difference ${f.maeMm2} mm².`}>
          <HBars max={0.5} digits={3} label="AI and expert FAZ area per image" rows={E.perImage.flatMap((r) => [[`${r.id} AI`, r.faz] as const, [`${r.id} expert`, r.expertFaz, "mute"] as const])} />
        </ChartCard>
      </div>
      <FazTable />
      <p className="panel-footnote">The Alzheimer risk percentage itself is not calibrated: that needs scans from people with a known Alzheimer or control diagnosis (requested from the ROSE authors).</p>
    </section>;
  }
  if (subview === "error-analysis") {
    const mismatch = E.perImage.filter((r) => r.band !== r.expertBand);
    return <section className="panel" role="tabpanel">
      <PanelHeader title="Where the model is wrong" badge="Real data" />
      <div className="ec-grid">
        <ChartCard title="Vessel pixels, threshold 0.5" takeaway={`${pct(px.fn / (px.tp + px.fn))} of vessel pixels missed; ${pct(px.fp / (px.fp + px.tn))} of background marked as vessel.`}>
          <ConfusionMatrix tp={px.tp} fn={px.fn} fp={px.fp} tn={px.tn} labels={["Vessel", "Background"]} />
        </ChartCard>
        <ChartCard title="Vessel Dice per image" takeaway="Amber: below the average of these images.">
          <HBars max={1} digits={3} label="Vessel Dice per image" rows={E.perImage.map((r) => [r.id, r.dice, r.dice < v.dice - 0.02 ? "warn" : undefined] as const)} />
        </ChartCard>
      </div>
      {mismatch.length ? <><h3>Alzheimer index band differs from the band of the expert FAZ</h3>
        <DataTable caption="Images whose index band differs from the expert band" head={["Image", "AI FAZ", "Expert FAZ", "AI band", "Expert band"]}>
          {mismatch.map((r) => <tr key={r.id}><th scope="row">test_{r.id}</th><td>{r.faz.toFixed(3)} mm²</td><td>{r.expertFaz.toFixed(3)} mm²</td><td>{BAND[r.band]}</td><td>{BAND[r.expertBand]}</td></tr>)}
        </DataTable></> : null}
      <p className="panel-footnote">A band is a cut-off on a continuous index (0.35 and 0.65), so a small FAZ difference next to a cut-off changes the label.</p>
    </section>;
  }
  if (subview === "drift") {
    return <section className="panel" role="tabpanel">
      <PanelHeader title="Same image, same answer" badge="Real data" />
      <SummaryStrip label="Key results" items={[
        { label: "Runs", value: String(REPEAT_RUNS), note: `${ROSE_IMAGES} images × 5 uploads` },
        { label: "Identical vessel masks", value: `${REPEAT_RUNS} / ${REPEAT_RUNS}`, note: "Pixel-for-pixel" },
        { label: "Variation between runs", value: "0", note: "SD of every metric" },
      ]} />
      <p className="panel-footnote">Each test image was uploaded 5 times through the website; vessel mask, FAZ area, index and perfusion were identical on every run. Production drift needs a monitored patient cohort, which does not exist yet.</p>
    </section>;
  }
  if (subview === "version-history") {
    return <section className="panel" role="tabpanel">
      <PanelHeader title="What is running" />
      <FactList rows={[
        ["Vessel model", <>ONNX U-Net, one pass for vessels, FAZ and scan size, sha256 {B.modelSha.slice(0, 12)}…</>],
        ["Training data", <>{B.trainImages.toLocaleString("en-US")} images: ROSSA, OCTA-500, OCTAGON and ROSE-O; 3 and 6 mm scans. About 600 ROSSA labels were drawn with a segmentation tool (SAM), not by hand</>],
        ["Test data", <>{B.testImages} images held out from training; near-duplicates of test images were removed from training</>],
        ["FAZ method", <>Drawn by the same network, trained on outlines by clinicians (v2)</>],
        ["Alzheimer risk", <>Age baseline (Alzheimer&apos;s Association 2026) × FAZ likelihood ratio (2025 meta-analysis, SMD 0.33); not trained on patients</>],
      ]} />
    </section>;
  }
  return <>
    <section className="panel" role="tabpanel">
      <PanelHeader title="AI vs expert, new model vs previous model" badge="Real data" />
      <SummaryStrip label="Key results" items={[
        { label: "Main vessel Dice", value: average(MAIN, (r) => r.dice).toFixed(3), note: `Previous model ${average(MAIN, (r) => r.oldDice).toFixed(3)}, ${total(MAIN)} images` },
        { label: "Fine vessel Dice", value: v.dice.toFixed(3), note: `Previous model ${FINE[0].oldDice.toFixed(3)}, ${ROSE_IMAGES} images` },
        { label: "FAZ Dice", value: average(B.faz, (r) => r.dice).toFixed(3), note: `Previous method ${average(B.faz, (r) => r.oldDice).toFixed(3)}, ${total(B.faz)} images` },
        { label: "Scan size detected", value: pct(B.scanSize.correct / B.scanSize.images), note: `3 or 6 mm, ${B.scanSize.correct} of ${B.scanSize.images} images` },
      ]} />
      <div className="ec-grid">
        <ChartCard title="Vessel Dice by dataset" takeaway="1.0 = identical to the expert drawing. Grey: previous model on the same images."><HBars max={1} digits={3} label="Vessel Dice by dataset, new and previous model" rows={beforeAfter(B.vessel, dataset)} /></ChartCard>
        <ChartCard title="FAZ Dice by scan type" takeaway="For scale: two clinicians agree with each other at 0.91 on 3 mm superficial scans, 0.83 on 6 mm superficial and 0.80 on deep ones."><HBars max={1} digits={3} label="FAZ Dice by scan type, new and previous method" rows={beforeAfter(B.faz, fazType)} /></ChartCard>
      </div>
      <h3>Vessels by dataset</h3>
      <DataTable caption="Vessel results by dataset" head={["Dataset", "Images", "Dice", "Previous", "Sensitivity", "Precision", "Density error", "Previous error"]}>
        {B.vessel.map((r) => <tr key={r.dataset}><th scope="row">{dataset(r.dataset)}</th><td>{r.images}</td><td>{r.dice.toFixed(3)}</td><td>{r.oldDice.toFixed(3)}</td><td>{pct(r.sensitivity)}</td><td>{pct(r.precision)}</td><td>{r.densityError} pts</td><td>{r.oldDensityError} pts</td></tr>)}
      </DataTable>
      <FazTable />
    </section>
    <section className="panel">
      <PanelHeader title="Pixel detail on ROSE-O" badge="Real data" />
      <div className="ec-grid">
        <ChartCard title="ROC curve (vessel pixels)" takeaway="Dot: threshold 0.5 used by the app."><RocChart points={E.roc.map(([fpr, tpr]) => ({ fpr, tpr }))} auc={v.auc} op={E.rocAtThreshold} /></ChartCard>
        <ChartCard title="Pixel scores" takeaway={`Pixel AUC ${v.auc.toFixed(3)}, Dice ${v.dice.toFixed(3)}.`}>
          <HBars max={100} unit="%" digits={1} label="Pixel scores on ROSE-O" rows={([["Accuracy", v.accuracy], ["Sensitivity", v.sensitivity], ["Specificity", v.specificity], ["Precision", v.precision]] as const).map(([name, n]) => [name, Math.round(n * 1000) / 10] as const)} />
        </ChartCard>
      </div>
      <Measured />
    </section>
  </>;
}

function FazTable() {
  return <><h3>FAZ by scan type</h3>
    <DataTable caption="FAZ results by scan type" head={["Scan type", "Images", "Dice", "Previous", "Area error", "Previous error"]}>
    {B.faz.map((r) => <tr key={r.dataset}><th scope="row">{fazType(r.dataset)}</th><td>{r.images}</td><td>{r.dice.toFixed(3)}</td><td>{r.oldDice.toFixed(3)}</td><td>{r.errorMm2.toFixed(3)} mm²</td><td>{r.oldErrorMm2.toFixed(3)} mm²</td></tr>)}
  </DataTable></>;
}

export function PerformanceView({ subview = "overview", onSubviewChange }: { subview?: string; onSubviewChange?: (sub: string) => void; demo?: boolean }) {
  return <section className="view active" aria-labelledby="performance-title">
    <SectionHeading id="performance-title" title="Model Performance" note={`Live model on ${B.testImages} held-out real OCTA images from 4 public datasets`} />
    <div className="tab-strip" role="tablist" aria-label="Performance sections">{PERF_TABS.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={subview === tab.id} className={subview === tab.id ? "active" : ""} onClick={() => onSubviewChange?.(tab.id)}>{tab.label}</button>)}</div>
    <Body subview={subview} />
    <section className="panel"><PanelHeader title="What these numbers mean" /><p>These are segmentation and measurement results against expert labels: how well the AI finds vessels and the FAZ. They are not Alzheimer diagnosis accuracy; that needs scans from people with a known diagnosis.</p></section>
  </section>;
}
