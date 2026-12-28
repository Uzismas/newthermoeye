"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { HBars } from "./demo-charts";
import { demoCases, riskLevel, rocAndMatrix, weeklyScans, type DemoGroup } from "../demo-data";
import { DemoTrainingPanel } from "./demo-panels";
import { DataTable, FactList, PanelHeader, SectionHeading, SummaryStrip } from "./shared";

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function DemoView() {
  const [selectedId, setSelectedId] = useState("DEMO-300");
  const [filter, setFilter] = useState<"All" | DemoGroup>("All");
  const stats = useMemo(() => rocAndMatrix(0.5), []);
  const shown = demoCases.filter((c) => filter === "All" || c.group === filter).slice(-12).reverse();
  const selected = demoCases.find((c) => c.id === selectedId) ?? demoCases[0];
  const levels = (["Low", "Moderate", "High"] as const).map((l) => ({ l, n: demoCases.filter((c) => riskLevel(c.score) === l).length }));
  const total = demoCases.length;
  const meanVd = demoCases.reduce((s, c) => s + c.vesselDensity, 0) / total;
  const maxScan = Math.max(...weeklyScans.map((w) => w[1]));

  return (
    <section className="view active" aria-labelledby="demo-title">
      <div className="demo-banner" role="note">
        <strong>Simulated demo data</strong>
        <span>Every number on this page is made up to show what the product could look like. It is not a result from the real model, patients, or any study, and it must not be quoted as performance.</span>
      </div>

      <SectionHeading id="demo-title" title="Demo Preview" note="Real analyses live in Dashboard and Analysis Results. This page only illustrates the layout once a validated classifier and a larger cohort exist." />

      <SummaryStrip label="Simulated summary" items={[
        { label: "Scans reviewed (simulated)", value: String(total), note: "3 groups: control, MCI, AD" },
        { label: "Mean vessel density", value: `${meanVd.toFixed(1)}%`, note: "Simulated, differs by group" },
        { label: "Simulated AUC", value: stats.auc.toFixed(2), note: "Control vs MCI/AD, threshold 0.50" },
        { label: "High-risk share", value: pct(levels[2].n / total), note: `${levels[2].n} of ${total} simulated cases` },
      ]} />

      <div className="three-column">
        <section className="panel">
          <PanelHeader title="Risk level mix" badge="Simulated" warning />
          <HBars label={`Low ${levels[0].n}, moderate ${levels[1].n}, high ${levels[2].n}`} max={total} rows={levels.map((x) => [x.l, x.n] as const)} />
          <p className="panel-footnote">Number of simulated cases in each level, of {total}.</p>
        </section>

        <section className="panel">
          <PanelHeader title="Scans per day" badge="Simulated" warning />
          <div className="demo-bars" role="img" aria-label="Uploaded and analysed scans per weekday">
            {weeklyScans.map(([d, up, an]) => (
              <div key={d}><i style={{ "--h": `${Math.round((up / maxScan) * 140)}px` } as CSSProperties}><b style={{ height: `${(an / up) * 100}%` }} /></i><span>{d}</span></div>
            ))}
          </div>
          <p className="panel-footnote">Light bar: uploaded. Dark: analysed.</p>
        </section>

        <section className="panel">
          <PanelHeader title={selected.id} badge="Simulated" warning />
          <FactList rows={[
            ["Group", selected.group],
            ["Score", `${selected.score.toFixed(2)}, ${riskLevel(selected.score).toLowerCase()}`],
            ["Confidence", pct(selected.confidence)],
            ["Vessel density", `${selected.vesselDensity}%`],
            ["Central non-vessel", pct(selected.faz)],
            ["Age, sex, eye", `${selected.age}, ${selected.sex}, ${selected.eye}`],
          ]} />
        </section>
      </div>

      <section className="panel">
        <PanelHeader title="Recent simulated cases" badge={`${shown.length} shown`} />
        <div className="task-toolbar" role="group" aria-label="Filter by simulated group">
          {(["All", "Control", "MCI", "AD"] as const).map((g) => <button key={g} type="button" className={`task-filter ${filter === g ? "active" : ""}`} aria-pressed={filter === g} onClick={() => setFilter(g)}>{g}</button>)}
        </div>
          <DataTable caption="Simulated cases" head={["Case", "Group", "Score", "Level", "Vessel density", "Status"]}>
              {shown.map((c) => (
                <tr className={c.id === selected.id ? "mine" : undefined} key={c.id}>
                  <td><button className="case-select-button" type="button" aria-pressed={c.id === selected.id} onClick={() => setSelectedId(c.id)}><strong>{c.id}</strong><small>{c.age}{c.sex}, {c.eye}</small></button></td>
                  <td>{c.group}</td><td>{c.score.toFixed(2)}</td>
                  <td>{riskLevel(c.score)}</td>
                  <td>{c.vesselDensity}%</td>
                  <td>{c.status}</td>
                </tr>
              ))}
          </DataTable>
      </section>

      <DemoTrainingPanel />
    </section>
  );
}
