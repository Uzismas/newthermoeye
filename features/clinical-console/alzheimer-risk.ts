/**
 * Literature-based Alzheimer risk estimate: age baseline (prior) updated by the measured FAZ (likelihood ratio).
 * Not a validated classifier; accuracy has not been measured on patients with known diagnoses.
 */

// Share of people with Alzheimer's dementia by age, Alzheimer's Association 2026 Facts and Figures, Figure 5 (US).
const AGE_BASELINE: readonly (readonly [minAge: number, prevalence: number, label: string])[] = [
  [85, 0.358, "85+"],
  [75, 0.138, "75–84"],
  [65, 0.052, "65–74"],
  // Derived: young-onset dementia at 60–64 in high-income countries 663.9/100,000 (Hendriks et al., JAMA Neurol 2021)
  // × Alzheimer share in that age band 24.8/77.4 (same paper, Table 2) ≈ 0.21%.
  [60, 0.0021, "60–64"],
];
export const RISK_AGE_GROUPS = AGE_BASELINE.map(([minAge, prevalence, label]) => ({ minAge, prevalence, label })).reverse();
// Same constants as the backend FAZ index (backend/app/octa_pipeline.py): Alzheimer FAZ shift of 0.33 SD, p = 0.06,
// pooled from 36 studies (Mathew et al., Alzheimers Dement (Amst) 2025). Healthy FAZ: Samara et al., Retina 2015, 70 eyes.
export const FAZ_AD_SMD = 0.33;
// An older meta-analysis (Frontiers in Aging Neuroscience 2022) found 0.54 but reports publication bias: upper end of the range.
const FAZ_AD_SMD_HIGH = 0.54;
/** The FAZ index at -3 and +3 SD, where the backend stops: the groups differ so little that no FAZ size can go beyond this. */
export const FAZ_INDEX_RANGE = [-3, 3].map((z) => 1 / (1 + Math.exp(-(FAZ_AD_SMD * z - FAZ_AD_SMD ** 2 / 2))));
export const FAZ_REFERENCE = { mean: 0.266, sd: 0.097, label: "0.266 ± 0.097 mm²" };

export type AlzheimerRiskEstimate = {
  baseline: number; // 0–1, age-group prevalence
  ageGroup: string;
  likelihoodRatio: number; // how much the measured FAZ multiplies the odds
  risk: number; // 0–1, baseline updated by the FAZ
  /** From "FAZ tells nothing" (the pooled effect is not significant, so this is the baseline) to the larger 2022 effect. */
  range: [low: number, high: number];
};

/** null when age is outside the published baselines (under 60) or the FAZ was not measured. */
export function estimateAlzheimerRisk(age: number, fazZ: number | null | undefined): AlzheimerRiskEstimate | null {
  if (fazZ == null || !Number.isFinite(fazZ) || !Number.isFinite(age)) return null;
  const row = AGE_BASELINE.find(([min]) => age >= min);
  if (!row) return null;
  const [, baseline, ageGroup] = row;
  const z = Math.max(-3, Math.min(3, fazZ));
  // Two normal groups with equal SD, means 0 (controls) and FAZ_AD_SMD (Alzheimer): density ratio at z.
  const ratio = (smd: number) => Math.exp(smd * z - smd ** 2 / 2);
  const update = (lr: number) => { const odds = (baseline / (1 - baseline)) * lr; return odds / (1 + odds); };
  const risk = update(ratio(FAZ_AD_SMD)), strong = update(ratio(FAZ_AD_SMD_HIGH));
  return { baseline, ageGroup, likelihoodRatio: ratio(FAZ_AD_SMD), risk, range: [Math.min(baseline, risk, strong), Math.max(baseline, risk, strong)] };
}

export const band = (s: number) => (s < 0.35 ? "low" : s < 0.65 ? "moderate" : "high");
// Checked for colour-blind separation; amber is under 3:1 on white, so the band is always written out as well.
export const bandColor = { low: "#2e8b62", moderate: "#f0a30a", high: "#d9480f" } as const;
export const bandName = { low: "Low", moderate: "Moderate", high: "High" } as const;
export const BANDS = [["low", 0, 0.35], ["moderate", 0.35, 0.65], ["high", 0.65, 1]] as const;
export type Level = keyof typeof bandColor;
/** Finding and recommendation for the FAZ index, on the page and in the PDF. */
export const fazText = {
  low: ["The measured FAZ is smaller than the published control average, which points away from the Alzheimer pattern.", "No retinal sign of concern from FAZ size. FAZ alone cannot rule Alzheimer's in or out."],
  moderate: ["The measured FAZ is close to the published control average, so it gives little evidence either way.", "Interpret with clinical and cognitive history; repeat imaging can track change over time."],
  high: ["The measured FAZ is larger than the published control average, a pattern reported more often in Alzheimer's disease.", "Suggest clinician review and cognitive screening correlation. An enlarged FAZ also occurs in other eye conditions; this is not a diagnosis."],
} as const;

export const percentText = (v: number) => `${(v * 100).toFixed(v < 0.01 ? 2 : 1)}%`;

/** The estimate against the age average, with the band of the same FAZ evidence as the index, so both always share one colour. */
export function compareRisk({ baseline, risk, ageGroup, likelihoodRatio }: AlzheimerRiskEstimate): { level: Level; text: string } {
  const relative = risk / baseline;
  return {
    level: band(likelihoodRatio / (1 + likelihoodRatio)),
    text: relative > 1.1 ? `${relative.toFixed(1)}× the average for age ${ageGroup}` : relative < 0.9 ? `${(1 / relative).toFixed(1)}× lower than the average for age ${ageGroup}` : `About the average for age ${ageGroup}`,
  };
}
