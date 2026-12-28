import { PanelHeader } from "./shared";

import { FAZ_REFERENCE, estimateAlzheimerRisk, RISK_AGE_GROUPS, type AlzheimerRiskEstimate } from "../alzheimer-risk";

const band = (s: number) => (s < 0.35 ? "low" : s < 0.65 ? "moderate" : "high");
const bandColor = { low: "#5f7f98", moderate: "#0b4a75", high: "#a86a00" } as const;
const bandName = { low: "Low", moderate: "Moderate", high: "High" } as const;
const BANDS = [["low", 0, 0.35], ["moderate", 0.35, 0.65], ["high", 0.65, 1]] as const;
const bandText = {
  low: ["Vessel measurements sit inside the typical range of the demo cohort.", "Routine follow-up. No further action is suggested in this demo."],
  moderate: ["Mild reduction in the vessel-density proxy with a small central non-vessel increase.", "Suggest clinician review and a repeat scan at the next visit."],
  high: ["Reduced vessel-density proxy with central non-vessel deviation. A referral-support illustration, not a diagnosis.", "Recommend clinician review, cognitive screening correlation, and follow-up planning. Do not treat this as a standalone diagnosis."],
} as const;
const fazText = {
  low: ["The measured FAZ is smaller than the published control average, which points away from the Alzheimer pattern.", "No retinal sign of concern from FAZ size. FAZ alone cannot rule Alzheimer's in or out."],
  moderate: ["The measured FAZ is close to the published control average, so it gives little evidence either way.", "Interpret with clinical and cognitive history; repeat imaging can track change over time."],
  high: ["The measured FAZ is larger than the published control average, a pattern reported more often in Alzheimer's disease.", "Suggest clinician review and cognitive screening correlation. An enlarged FAZ also occurs in other eye conditions; this is not a diagnosis."],
} as const;

/**
 * Reference-range bar, as on a laboratory report: three bands and a marker at the score.
 * "literature": score computed from the measured FAZ with published group averages. "simulated": demo-only number.
 */
export function RiskAssessmentCard({ score, confidence, signals, mode = "simulated" }: { score: number; confidence?: number; signals: { label: string; value: string }[]; mode?: "simulated" | "literature" }) {
  const lit = mode === "literature";
  const level = band(score);
  const [finding, recommendation] = (lit ? fazText : bandText)[level];
  const conf = Math.round((confidence ?? 0) * 100);
  return (
    <section className="panel ai-assessment ra-card" aria-label="AI risk assessment">
      {lit ? <PanelHeader title="Alzheimer Risk Index" badge="Research, not a diagnosis" />
        : <PanelHeader title="AI Risk Assessment" badge="Simulated" badgeTone="warning" />}
      <div className="range">
        <p><strong>{score.toFixed(2)}</strong> {lit ? "Alzheimer FAZ index" : "Simulated Alzheimer risk"}, {bandName[level].toLowerCase()} band</p>
        <div className="range-bar" role="img" aria-label={`${lit ? "Alzheimer FAZ index" : "Simulated risk score"} ${score.toFixed(2)}, ${bandName[level]} band`}>
          {BANDS.map(([name, lo, hi]) => <i key={name} className={name === level ? "on" : ""} style={{ flexGrow: hi - lo }} />)}
          <b style={{ left: `${score * 100}%` }} />
        </div>
        <ul aria-label="Score bands">
          {BANDS.map(([name, lo, hi]) => <li key={name} style={{ flexGrow: hi - lo }}>{bandName[name]} <span>{lo.toFixed(2)} to {hi.toFixed(2)}</span></li>)}
        </ul>
      </div>
      <ul className="ra-signals" aria-label="Key image signals">
        {signals.map((x) => <li key={x.label}><span>{x.label}</span><strong>{x.value}</strong></li>)}
      </ul>
      <p className="ra-finding">{finding}</p>
      <div className="ra-reco"><div><h3>Recommendation</h3><p>{recommendation}</p></div></div>
      {lit ? (
        <p className="ra-sim-note">Computed from this scan&apos;s measured FAZ area against published averages: healthy eyes {FAZ_REFERENCE.label} (Samara et al., Retina 2015), Alzheimer shift 0.33 SD (meta-analysis of 36 studies, Mathew et al. 2025; p = 0.06, so not statistically significant). 0.50 means no evidence either way. Not a validated classifier; accuracy has not been measured.</p>
      ) : <>
        <div className="ra-conf">
          <div><span>Confidence</span><strong>{conf}%</strong></div>
          <div className="ra-bar" role="img" aria-label={`Confidence ${conf} percent`}><i style={{ width: `${conf}%` }} /></div>
        </div>
        <p className="ra-sim-note">Simulated demo output. Not produced by the model; not a diagnosis.</p>
      </>}
    </section>
  );
}

const pct = (v: number) => `${(v * 100).toFixed(v < 0.01 ? 2 : 1)}%`;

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
      <table className="data-table">
        <caption className="visually-hidden">Estimated Alzheimer risk by age group with this scan&apos;s FAZ</caption>
        <thead><tr><th scope="col">Age</th><th scope="col">With this scan&apos;s FAZ</th><th scope="col">Average person</th><th scope="col">Normal FAZ</th></tr></thead>
        <tbody>{groups.map((g) => (
          <tr key={g.label} className={g.label === mine ? "mine" : undefined} aria-current={g.label === mine ? "true" : undefined}>
            <th scope="row">{g.label}{g.label === mine ? " (this patient)" : ""}</th><td>{pct(g.scan)}</td><td>{pct(g.prevalence)}</td><td>{pct(g.normal)}</td>
          </tr>
        ))}</tbody>
      </table>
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
        <p className="ra-finding">Age {age} is under 60. Published age baselines start at 60, so a risk percentage is not computed for this case.</p>
        <AgeComparison age={age} fazZ={fazZ} />
      </section>
    );
  }
  const { baseline, ageGroup, likelihoodRatio, risk, range } = estimate;
  const level = risk < baseline * 0.9 ? "low" : risk > baseline * 1.1 ? "high" : "moderate";
  const scale = Math.max(risk, baseline) * 1.25;
  const relative = risk / baseline;
  return (
    <section className="panel ad-risk-card" aria-label="Estimated Alzheimer risk">
      {header}
      <div className="ad-risk-body">
        <div className="ad-risk-main">
          <strong className="ad-risk-value" >{pct(risk)}</strong>
          <span>estimated risk of Alzheimer&apos;s disease</span>
          <small>Published evidence allows {pct(range[0])} to {pct(range[1])}</small>
          <em>{level === "moderate" ? `About the average for age ${ageGroup}` : level === "high" ? `${relative.toFixed(1)}× the average for age ${ageGroup}` : `${(1 / relative).toFixed(1)}× lower than the average for age ${ageGroup}`}</em>
        </div>
        <div className="ad-risk-bars" role="img" aria-label={`Average for age ${ageGroup} ${pct(baseline)}; this scan ${pct(risk)}`}>
          <div><span>Average for age {ageGroup}</span><i><b style={{ width: `${(baseline / scale) * 100}%` }} /></i><strong>{pct(baseline)}</strong></div>
          <div><span>This scan (age + FAZ)</span><i><b style={{ width: `${(risk / scale) * 100}%`, background: bandColor[level] }} /></i><strong>{pct(risk)}</strong></div>
        </div>
        <ol className="ad-risk-steps" aria-label="How the estimate is calculated">
          <li><span>1. Age {age}</span><strong>baseline {pct(baseline)}</strong></li>
          <li><span>2. FAZ {fazAreaMm2.toFixed(3)} mm² ({fazZ > 0 ? "+" : ""}{fazZ.toFixed(2)} SD)</span><strong>odds ×{likelihoodRatio.toFixed(2)}</strong></li>
          <li><span>3. Combined</span><strong>{pct(risk)}</strong></li>
        </ol>
      </div>
      <AgeComparison age={age} fazZ={fazZ} />
      <p className="ra-sim-note">Age baseline: Alzheimer&apos;s Association 2026 (US prevalence 5.2% at 65–74, 13.8% at 75–84, 35.8% at 85+); 60–64 ≈ 0.21%, derived from young-onset dementia prevalence (Hendriks et al., JAMA Neurology 2021) × the Alzheimer share. FAZ effect: Alzheimer shift 0.33 SD (Mathew et al. 2025, 36 studies, p = 0.06) against healthy eyes {FAZ_REFERENCE.label} (Samara et al. 2015). The range runs from no FAZ effect to the 0.54 SD of a 2022 meta-analysis whose authors report publication bias. Vessel density is not added because it has no published reference in this model&apos;s units and overlaps with FAZ. Not validated on patients with known diagnoses; not a diagnosis.</p>
    </section>
  );
}

export type MetricRow ={ label: string; display: string; value: number | null; watch?: boolean };

/** Metric rows: label, value, and a bar so the magnitude reads at a glance. Bars are decoration; the value is the text. */
export function MetricRows({ rows, badge, simulated }: { rows: MetricRow[]; badge: string; simulated: boolean }) {
  return (
    <section className="panel key-metrics rm-card">
      <PanelHeader title="Research Metrics" badge={badge} badgeTone={simulated ? "warning" : undefined} />
      <ul className="rm-list">
        {rows.map((row) => (
          <li key={row.label}>
            <div><span>{row.label}</span><strong>{row.display}</strong></div>
            <i aria-hidden="true"><b className={row.watch ? "watch" : ""} style={{ width: `${row.value == null ? 0 : Math.min(100, Math.max(0, row.value))}%` }} /></i>
          </li>
        ))}
      </ul>
      <p className="rm-note">Proxies are image measurements without disease thresholds or calibrated clinical interpretation.</p>
    </section>
  );
}
