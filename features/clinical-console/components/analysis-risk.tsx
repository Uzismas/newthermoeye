import type { ReactNode } from "react";
import { DataTable, PanelHeader } from "./shared";

import { band, bandColor, bandName, BANDS, compareRisk, fazText, FAZ_INDEX_RANGE, FAZ_REFERENCE, estimateAlzheimerRisk, percentText as pct, RISK_AGE_GROUPS, type AlzheimerRiskEstimate, type Level } from "../alzheimer-risk";

const bandText = {
  low: ["Vessel measurements sit inside the typical range of the demo cohort.", "Routine follow-up. No further action is suggested in this demo."],
  moderate: ["Mild reduction in the vessel-density proxy with a small central non-vessel increase.", "Suggest clinician review and a repeat scan at the next visit."],
  high: ["Reduced vessel-density proxy with central non-vessel deviation. A referral-support illustration, not a diagnosis.", "Recommend clinician review, cognitive screening correlation, and follow-up planning. Do not treat this as a standalone diagnosis."],
} as const;
const CX = 130, CY = 126, R = 100;
/** Point on a 270° ring that starts bottom left (0) and ends bottom right (1). */
const at = (v: number) => { const a = Math.PI * (0.75 + 1.5 * v); return [(CX + R * Math.cos(a)).toFixed(1), (CY + R * Math.sin(a)).toFixed(1)]; };
const arc = (from: number, to: number) => `M${at(from)} A${R},${R} 0 ${(to - from) * 1.5 > 1 ? 1 : 0} 1 ${at(to)}`;

/** Ring from 0 to 1 with the number in the middle: the three coloured bands and a marker, or with `plain` one colour on gray. */
function ScoreRing({ value, text, caption, level, ends, plain, label }: { value: number; text: string; caption: string; level: Level; ends: readonly [string, string]; plain?: boolean; label: string }) {
  const parts = plain ? [[level, 0, 1]] as const : BANDS;
  const [x, y] = at(value);
  return (
    <svg viewBox="0 0 260 226" className="score-ring" role="img" aria-label={label}>
      {parts.map(([name, lo, hi]) => <path key={name} d={arc(lo + (lo && 0.006), hi)} stroke={plain ? "#d4dbe2" : bandColor[name]} strokeOpacity={plain ? 1 : 0.3} />)}
      {parts.map(([name, lo, hi]) => value > lo + (lo && 0.006) ? <path key={name} d={arc(lo + (lo && 0.006), Math.min(value, hi))} stroke={bandColor[name]} /> : null)}
      {plain ? null : <circle cx={x} cy={y} r="11" />}
      <text x={CX} y={CY + 14} className="score">{text}</text>
      <text x={CX} y={CY + 40}>{caption}</text>
      <text x="59" y="222">{ends[0]}</text>
      <text x="201" y="222">{ends[1]}</text>
    </svg>
  );
}

/** "literature": score computed from the measured FAZ with published group averages. "simulated": demo-only number. */
export function RiskAssessmentCard({ score, confidence, signals, mode = "simulated" }: { score: number; confidence?: number; signals: { label: string; value: string }[]; mode?: "simulated" | "literature" }) {
  const lit = mode === "literature";
  const level = band(score);
  const [finding, recommendation] = (lit ? fazText : bandText)[level];
  const conf = Math.round((confidence ?? 0) * 100);
  return (
    <section className="panel ai-assessment ra-card" aria-label="AI risk assessment">
      {lit ? <PanelHeader title="Alzheimer Risk Index" badge="Research, not a diagnosis" />
        : <PanelHeader title="AI Risk Assessment" badge="Simulated" warning />}
      <div className="score-main">
        <ScoreRing value={score} text={score.toFixed(2)} caption="out of 1.00" level={level} ends={["0", "1"]} label={`${lit ? "Alzheimer FAZ index" : "Simulated risk score"} ${score.toFixed(2)} out of 1, ${bandName[level]} band`} />
        <strong className={`score-level ${level}`}>{bandName[level]}</strong>
        <p>{finding}</p>
        <ul className="score-bands" aria-label="Score bands">
          {BANDS.map(([name, lo, hi]) => <li key={name} className={name === level ? "on" : undefined}><i style={{ background: bandColor[name] }} />{bandName[name]} <span>{lo.toFixed(2)} to {hi.toFixed(2)}</span></li>)}
        </ul>
      </div>
      <ul className="ra-signals" aria-label="Key image signals">
        {signals.map((x) => <li key={x.label}><span>{x.label}</span><strong>{x.value}</strong></li>)}
      </ul>
      <h3>Recommendation</h3>
      <p>{recommendation}</p>
      {lit ? (
        <>
          <p className="ra-sim-note">0.50 means no evidence either way. Not a validated classifier; accuracy has not been measured.</p>
          <details className="prov-more"><summary>How this score is calculated</summary>
            <p className="ra-sim-note">Computed from this scan&apos;s measured FAZ area against published averages: healthy eyes {FAZ_REFERENCE.label} (Samara et al., Retina 2015), Alzheimer shift 0.33 SD (meta-analysis of 36 studies, Mathew et al. 2025; p = 0.06, so not statistically significant). The index can only run from {FAZ_INDEX_RANGE[0].toFixed(2)} to {FAZ_INDEX_RANGE[1].toFixed(2)}, because the published difference between the groups is small.</p>
          </details>
        </>
      ) : <>
        <p>Confidence {conf}%</p>
        <p className="ra-sim-note">Simulated demo output. Not produced by the model; not a diagnosis.</p>
      </>}
    </section>
  );
}

/** One card per age group with this scan's FAZ; the patient's group is highlighted so it reads without the table. */
function AgeComparison({ age, fazZ }: { age: number; fazZ: number }) {
  const mine = estimateAlzheimerRisk(age, fazZ)?.ageGroup;
  const groups = RISK_AGE_GROUPS.map((g) => ({
    ...g,
    normal: estimateAlzheimerRisk(g.minAge, 0)!.risk, // FAZ at the healthy average (z = 0)
    scan: estimateAlzheimerRisk(g.minAge, fazZ)!.risk,
  }));
  return (
    <div className="ad-age">
      <h3>By age group</h3>
      {mine ? null : <p>Age {age} is under 60. No published baseline exists, so no group is marked.</p>}
      <DataTable caption="Estimated Alzheimer risk by age group with this scan's FAZ" head={["Age", "With this scan's FAZ", "Average person", "Normal FAZ"]}>
        {groups.map((g) => (
          <tr key={g.label} className={g.label === mine ? "mine" : undefined} aria-current={g.label === mine ? "true" : undefined}>
            <th scope="row">{g.label}{g.label === mine ? " (this patient)" : ""}</th><td><strong>{pct(g.scan)}</strong></td><td>{pct(g.prevalence)}</td><td>{pct(g.normal)}</td>
          </tr>
        ))}
      </DataTable>
      <p className="ad-age-note">Average person: everyone of that age. Normal FAZ: someone whose FAZ equals the published healthy average ({FAZ_REFERENCE.mean} mm²).</p>
    </div>
  );
}

/** Separate card: age-group baseline updated by the measured FAZ, shown as a percentage. */
export function AlzheimerRiskPercentCard({ estimate, age, fazAreaMm2, fazZ }: { estimate: AlzheimerRiskEstimate | null; age: number; fazAreaMm2: number; fazZ: number }) {
  const header = <PanelHeader title="Estimated Alzheimer Risk" badge="Research, not a diagnosis" />;
  if (!estimate) {
    return (
      <section className="panel ad-risk-card" aria-label="Estimated Alzheimer risk">
        {header}
        <p>Age {age} is under 60. Published age baselines start at 60, so a risk percentage is not computed for this case.</p>
        <AgeComparison age={age} fazZ={fazZ} />
      </section>
    );
  }
  const { baseline, ageGroup, likelihoodRatio, risk, range } = estimate;
  const { level, text: comparison } = compareRisk(estimate);
  const scale = Math.max(risk, baseline) * 1.25;
  return (
    <section className="panel ad-risk-card" aria-label="Estimated Alzheimer risk">
      {header}
      <div className="ad-risk-body">
        <div className="score-main">
          <ScoreRing value={risk} text={pct(risk)} caption="estimated risk" level={level} ends={["0%", "100%"]} plain label={`Estimated risk of Alzheimer's disease ${pct(risk)}; average for age ${ageGroup} ${pct(baseline)}`} />
          <strong className={`score-level ${level}`}>{comparison}</strong>
        </div>
        <div>
          <div className="ad-risk-bars" role="img" aria-label={`Average for age ${ageGroup} ${pct(baseline)}; this scan ${pct(risk)}`}>
            <div><span>Average for age {ageGroup}</span><i><b style={{ width: `${(baseline / scale) * 100}%` }} /></i><strong>{pct(baseline)}</strong></div>
            <div><span>This scan (age + FAZ)</span><i><b style={{ width: `${(risk / scale) * 100}%`, background: bandColor[level] }} /></i><strong>{pct(risk)}</strong></div>
          </div>
          <p>Published evidence allows {pct(range[0])} to {pct(range[1])}. Not validated on patients with known diagnoses.</p>
          <AgeComparison age={age} fazZ={fazZ} />
        </div>
      </div>
      <details className="prov-more"><summary>How this estimate is calculated</summary>
        <ol className="ad-risk-steps">
          <li><span>1. Age {age}</span><strong>baseline {pct(baseline)}</strong></li>
          <li><span>2. FAZ {fazAreaMm2.toFixed(3)} mm² ({fazZ > 0 ? "+" : ""}{fazZ.toFixed(2)} SD)</span><strong>odds ×{likelihoodRatio.toFixed(2)}</strong></li>
          <li><span>3. Combined</span><strong>{pct(risk)}</strong></li>
        </ol>
        <p className="ra-sim-note">Age baseline: Alzheimer&apos;s Association 2026 (US prevalence 5.2% at 65–74, 13.8% at 75–84, 35.8% at 85+); 60–64 ≈ 0.21%, derived from young-onset dementia prevalence (Hendriks et al., JAMA Neurology 2021) × the Alzheimer share. FAZ effect: Alzheimer shift 0.33 SD (Mathew et al. 2025, 36 studies, p = 0.06) against healthy eyes {FAZ_REFERENCE.label} (Samara et al. 2015). The range runs from no FAZ effect to the 0.54 SD of a 2022 meta-analysis whose authors report publication bias. Vessel density is not added because it has no published reference in this model&apos;s units and overlaps with FAZ. Not a diagnosis.</p>
      </details>
    </section>
  );
}

export type MetricRow ={ label: string; display: string; value: number | null; watch?: boolean };

/** Metric rows: label, value, and a bar so the magnitude reads at a glance. Bars are decoration; the value is the text. */
export function MetricRows({ rows, simulated, chart }: { rows: MetricRow[]; simulated: boolean; chart?: ReactNode }) {
  return (
    <section className="panel key-metrics rm-card">
      <PanelHeader title="Research Metrics" badge={simulated ? "Simulated" : undefined} warning />
      <div className={chart ? "rm-body" : "rm-wide"}>
      {chart}
      <ul className="rm-list">
        {rows.map((row) => (
          <li key={row.label}>
            <div><span>{row.label}</span><strong>{row.display}</strong></div>
            <i aria-hidden="true"><b className={row.watch ? "watch" : ""} style={{ width: `${row.value == null ? 0 : Math.min(100, Math.max(0, row.value))}%` }} /></i>
          </li>
        ))}
      </ul>
      </div>
      <p className="rm-note">Proxies are image measurements without disease thresholds or calibrated clinical interpretation.</p>
    </section>
  );
}
