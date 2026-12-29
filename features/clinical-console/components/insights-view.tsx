"use client";

import { useState } from "react";
import { researchEvidence } from "../mock-data";
import { FAZ_REFERENCE } from "../alzheimer-risk";
import { SUMMARY_AGE, testScanSummary } from "../model-evaluation";
import { ChartCard, DotRows, FazCurves } from "./demo-charts";
import { PanelHeader, SectionHeading, SummaryStrip } from "./shared";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function InsightsView({ isExporting = false, onExport }: { isExporting?: boolean; onExport?: () => void }) {
  const t = testScanSummary();
  const bySize = [...t.scans].sort((a, b) => b.faz - a.faz);
  return <section className="view active" aria-labelledby="insights-title">
    <SectionHeading id="insights-title" title="Data Insights" note={`From the ${t.scans.length} real ROSE-O test scans, assuming age ${SUMMARY_AGE}. Literature-based estimates, not a validated classifier.`} actions={<button className="ghost-button" type="button" onClick={onExport} disabled={isExporting || !onExport}>{isExporting ? "Preparing PDF..." : "Export Insights Report"}</button>} />
    <SummaryStrip label="Test scan summary" items={[
      { label: "Alzheimer FAZ index bands", value: `${t.bands.low} / ${t.bands.moderate} / ${t.bands.high}`, note: `Low, moderate, high; ${t.scans.length} test scans` },
      { label: "Average estimated Alzheimer risk", value: pct(t.meanRisk), note: `Age ${t.ageGroup} population average ${pct(t.baseline)}` },
      { label: "Average FAZ area", value: `${t.meanFaz.toFixed(3)} mm²`, note: `Published healthy average ${FAZ_REFERENCE.mean} mm²` },
      { label: "FAZ effect on the odds", value: `${t.lrMin.toFixed(2)}–${t.lrMax.toFixed(2)}×`, note: "Smallest to largest scan; age sets the baseline" },
    ]} />
    <section className="panel">
      <PanelHeader title="Estimated Alzheimer risk per scan" badge="Literature-based" />
      <div className="ec-grid">
        <FazCurves title={`FAZ area of the ${t.scans.length} test scans`} takeaway="Each dot is one real scan, placed on the published healthy curve." scans={bySize.map((s) => ({ name: `test_${s.id}`, faz: s.faz }))} />
        <ChartCard title={`Estimated risk at age ${SUMMARY_AGE}`} takeaway={`Open dot: age ${t.ageGroup} average, ${pct(t.baseline)}. Filled dot: with this scan's FAZ. Largest FAZ first.`}>
          <DotRows lo={0} hi={0.1} ticks={[0, 0.025, 0.05, 0.075, 0.1]} fmt={pct} label="Estimated Alzheimer risk per test scan, from the age average" rows={bySize.map((s) => ({ name: `test_${s.id}`, from: s.baseline, to: s.risk }))} />
        </ChartCard>
      </div>
      <p className="panel-footnote">FAZ measured by the AI on each scan. Risk = age baseline (Alzheimer&apos;s Association 2026) × FAZ likelihood ratio (meta-analysis). The people in these scans have no recorded diagnosis, so these estimates have not been checked against real outcomes. Hospital comparison: N/A, the scans come from one public dataset.</p>
    </section>
    <section className="panel">
      <PanelHeader title="Research evidence" />
      <p>These sources describe retinal imaging research. They do not establish the performance or diagnostic capability of Eyezheimer. Synthetic demonstration cases and segmentation measurements cannot establish disease status.</p>
      <EvidenceBoard />
    </section>
  </section>;
}

const EVIDENCE_LEVEL = { 1: "Meta-analysis or official statistics", 2: "Peer-reviewed study or medical society", 3: "Background only" } as const;

function EvidenceBoard() {
  const diseases = ["All", ...new Set(researchEvidence.map((item) => item.type))];
  const [active, setActive] = useState("All");
  const filtered = active === "All" ? researchEvidence : researchEvidence.filter((e) => e.type === active);
  return (
    <>
      <div className="tab-strip" role="tablist" aria-label="Filter evidence by disease">
        {diseases.map((d) => (
          <button key={d} type="button" role="tab" aria-selected={active === d} className={active === d ? "active" : ""} onClick={() => setActive(d)}>{d}</button>
        ))}
      </div>
      <ul className="reference-list">
        {filtered.map((item) => (
          <li key={item.url}>
            <h3><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a></h3>
            <p>{item.summary}</p>
            <small>{item.source.replace(/\.$/, "")}. {item.type}. {EVIDENCE_LEVEL[item.level]}.</small>
          </li>
        ))}
      </ul>
      <p className="panel-footnote">
        Strongest evidence first. Only peer-reviewed sources set the numbers used in this app; magazines, clinic pages and news are background reading.
      </p>
    </>
  );
}
