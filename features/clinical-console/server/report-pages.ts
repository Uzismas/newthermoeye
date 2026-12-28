import { hasUsableMeasurements, scanSizeLabel } from "../analysis-presentation";
import { band, bandColor, bandName, BANDS, compareRisk, estimateAlzheimerRisk, FAZ_REFERENCE, fazText, percentText, type Level } from "../alzheimer-risk";
import { formatPercent } from "../clinical-analysis";
import { pdfSafeText } from "../pdf-text";
import { REPORT_IMAGE_KEYS, type ReportImages } from "../report-images";
import type { CaseRecord, ReviewRecord } from "../types";
import { escapeText, parseJpegDataUrl, placeImage, wrapLines, type PdfPage } from "./research-pdf";

const INK = "#1c2b39", MUTED = "#4a5a69", LINE = "#d4dbe2";
const RIGHT = 564;

const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
const tint = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.3).toString(16).padStart(2, "0")).join("")}`;
const text = (x: number, y: number, size: number, value: string, color = INK, bold = false) =>
  `${rgb(color)} rg BT /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escapeText(value.replace("×", "x"))}) Tj ET`;
const box = (x: number, y: number, width: number, height: number, color: string) => `${rgb(color)} rg ${x.toFixed(1)} ${y.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)} re f`;
const paragraph = (x: number, y: number, size: number, value: string, chars: number, color = INK) => wrapLines([pdfSafeText(value)], chars).map((line, i) => text(x, y - i * size * 1.35, size, line, color));
/** Helvetica-Bold widths of the characters a score can hold. */
const numberWidth = (value: string, size: number) => [...value].reduce((sum, c) => sum + (c === "." ? 0.278 : c === "%" ? 0.889 : 0.556), 0) * size;

/** 270 degree ring, 0 at the bottom left, as on the analysis page. PDF has no arcs, so it is drawn in short straight steps. */
function ring(cx: number, cy: number, r: number, from: number, to: number, color: string) {
  const steps = Math.max(2, Math.ceil((to - from) * 90));
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const a = Math.PI * (1.25 - 1.5 * (from + ((to - from) * i) / steps));
    return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  });
  return `${rgb(color)} RG 17 w ${points[0]} m ${points.slice(1).map((p) => `${p} l`).join(" ")} S`;
}

function gauge(cx: number, cy: number, value: number, label: string, caption: string, captionWidth: number, level: Level, banded: boolean) {
  const r = 62, a = Math.PI * (1.25 - 1.5 * value), size = label.length > 5 ? 23 : label.length > 4 ? 27 : 34;
  const parts = banded ? BANDS : [[level, 0, 1]] as const;
  return [
    ...parts.map(([name, lo, hi]) => ring(cx, cy, r, lo + (lo && 0.008), hi, banded ? tint(bandColor[name]) : LINE)),
    ...parts.filter(([, lo]) => value > lo + (lo && 0.008)).map(([name, lo, hi]) => ring(cx, cy, r, lo + (lo && 0.008), Math.min(value, hi), bandColor[name])),
    // A round-capped zero-length line is a dot: dark, then white inside.
    ...(banded ? [[INK, 21], ["#ffffff", 11]].map(([color, width]) => `q 1 J ${rgb(String(color))} RG ${width} w ${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)} m ${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)} l S Q`) : []),
    text(cx - numberWidth(label, size) / 2, cy - size * 0.3, size, label, INK, true),
    text(cx - captionWidth / 2, cy - 27, 9, caption, MUTED),
  ];
}

function pill(x: number, y: number, label: string, width: number, level: Level) {
  const [fill, ink] = { low: ["#1e6b45", "#ffffff"], moderate: [bandColor.moderate, INK], high: ["#b5390a", "#ffffff"] }[level];
  return [box(x, y - 7, width, 23, fill), text(x + 10, y, 13, label, ink, true)];
}

/** Page 1: the score and the estimate large enough to read at a glance, then the measurements. */
export function scorePage(caseRecord: CaseRecord, review: ReviewRecord, reportNumber: string): PdfPage {
  const metrics = caseRecord.analysisMetrics, measured = hasUsableMeasurements(caseRecord);
  const result = measured ? metrics?.visionResult : undefined;
  const { fazAreaMm2: faz = null, alzheimerFazIndex: score = null, alzheimerFazZ: z = null } = result ?? {};
  const out = [
    text(48, 742, 19, "Eyezheimer Research Measurement Report", INK, true),
    text(48, 726, 9, `Report ${reportNumber}`, MUTED),
    ...([["Case", caseRecord.id, 48, 704], ["Age and sex", `${caseRecord.age}, ${caseRecord.sex === "F" ? "female" : "male"}`, 390, 704], ["Scan", `${caseRecord.scanType} ${caseRecord.eye}${result ? `, ${scanSizeLabel(result)}` : ""}`, 48, 674], ["Review", review.decision, 390, 674]] as const)
      .flatMap(([label, value, x, y]) => [text(x, y, 8.5, label, MUTED), text(x, y - 12, 10, value)]),
    box(48, 632, RIGHT - 48, 20, "#fdf3e0"), box(48, 632, 3, 20, "#b87503"),
    text(60, 638.5, 10, "Research measurements only. Not a diagnosis and not a validated classifier.", INK, true),
  ];

  out.push(text(48, 606, 14, "Alzheimer FAZ index", INK, true));
  if (score != null) {
    const level = band(score);
    out.push(
      ...gauge(130, 518, score, score.toFixed(2), "out of 1.00", 45, level, true), text(80, 459, 9, "0", MUTED), text(175, 459, 9, "1", MUTED),
      ...pill(250, 566, bandName[level], { low: 47, moderate: 81, high: 50 }[level], level),
      ...paragraph(250, 540, 11, fazText[level][0], 56),
      ...BANDS.flatMap(([name, lo, hi], i) => [box(250 + i * 106, 490, 9, 9, bandColor[name]), text(263 + i * 106, 491, 9, bandName[name], INK, name === level), text(263 + i * 106, 479, 9, `${lo.toFixed(2)} to ${hi.toFixed(2)}`, MUTED)]),
      text(250, 460, 9, "0.50 means no evidence either way. Accuracy has not been measured.", MUTED),
    );
  } else out.push(...paragraph(48, 584, 11, result?.scanSizeSource === "too_wide" ? "No score: this scan looks wider than 6 mm and its size was not given, so the FAZ area cannot be calculated. Upload it again with the scan size printed by the OCTA device." : "No score: the FAZ was not measured on this scan.", 92));

  const estimate = estimateAlzheimerRisk(caseRecord.age, z);
  if (score != null) {
    out.push(box(48, 440, RIGHT - 48, 0.8, LINE), text(48, 418, 14, "Estimated Alzheimer risk from age and FAZ", INK, true));
    if (estimate) {
      const { level, text: comparison } = compareRisk(estimate), scale = Math.max(estimate.risk, estimate.baseline) * 1.25;
      out.push(
        ...gauge(130, 332, estimate.risk, percentText(estimate.risk), "estimated risk", 57, level, false), text(76, 273, 9, "0%", MUTED), text(166, 273, 9, "100%", MUTED),
        text(250, 384, 13, comparison, INK, true),
        ...([[`Average for age ${estimate.ageGroup}`, estimate.baseline, "#aab6c1"], ["This scan (age + FAZ)", estimate.risk, bandColor[level]]] as const).flatMap(([label, value, color], i) => {
          const y = 362 - i * 38;
          return [text(250, y, 10, label), box(250, y - 19, 240, 13, "#e9f0f5"), box(250, y - 19, (240 * value) / scale, 13, color), text(500, y - 18, 15, percentText(value), INK, true)];
        }),
        ...paragraph(250, 288, 9, `Published evidence allows ${percentText(estimate.range[0])} to ${percentText(estimate.range[1])}. Not validated on patients with known diagnoses.`, 68, MUTED),
      );
    } else out.push(...paragraph(48, 396, 11, `Age ${caseRecord.age} is under 60. Published age averages start at 60, so no percentage is calculated.`, 92));
  }

  const rows: [string, string, string][] = [
    ["FAZ area", faz != null ? `${faz.toFixed(3)} mm2` : "N/A", `Healthy reference ${FAZ_REFERENCE.mean} +/- ${FAZ_REFERENCE.sd} mm2`],
    ["Difference from healthy", z != null ? `${z > 0 ? "+" : ""}${z.toFixed(2)} SD` : "N/A", "Standard deviations from the healthy average"],
    ["Vessel density", formatPercent(measured ? metrics?.vesselDensity : null), "Larger vessels, share of the image"],
    ["Density incl. fine capillaries", formatPercent(result?.fineVesselDensity), "Larger and fine vessels together"],
    ["Perfusion density proxy", formatPercent(measured ? metrics?.perfusionDensityProxy : null), "Not comparable with device numbers"],
    ["Image quality", formatPercent(metrics?.qualityScore), "Checked before the analysis"],
  ];
  const top = score == null ? 530 : estimate ? 246 : 356;
  out.push(text(48, top, 14, "Measurements", INK, true), ...rows.flatMap(([label, value, note], i) => {
    const y = top - 24 - i * 24;
    return [box(48, y + 15, RIGHT - 48, 0.8, LINE), text(48, y, 10.5, label), text(230, y, 12, value, INK, true), text(330, y, 9, note, MUTED)];
  }));
  return { commands: out, images: [] };
}

const pictureText: Record<(typeof REPORT_IMAGE_KEYS)[number], [string, [string, string][]]> = {
  source: ["Source scan", [["", "The uploaded image"]]],
  mask: ["Vessels found by the AI", [["", "White = vessel"]]],
  overlay: ["AI result on the scan", [["#22b8d4", "Vessels"], ["#ff4a1c", "FAZ boundary"]]],
  faz: ["FAZ close-up", [["#ff4a1c", "AI FAZ boundary"], ["#7dd3fc", "Circle of equal area"]]],
};

/** Page 2: the pictures of "Image and Segmentation", two by two. No page when none could be read. */
export function picturePage(sources: ReportImages): PdfPage[] {
  const pictures = REPORT_IMAGE_KEYS.flatMap((key) => { const image = parseJpegDataUrl(sources[key]); return image ? [{ key, image }] : []; });
  if (!pictures.length) return [];
  return [{
    images: pictures.map(({ image }) => image),
    commands: [
      text(48, 742, 19, "Image and segmentation", INK, true),
      ...pictures.flatMap(({ key, image }, i) => {
        const x = 48 + (i % 2) * 266, y = 454 - Math.floor(i / 2) * 322, [title, colours] = pictureText[key];
        const legend = key === "overlay" && !sources.faz ? colours.slice(0, 1) : colours;
        return [
          text(x, y + 260, 12, title, INK, true), placeImage(image, i + 1, x, y, 250, 250),
          ...legend.flatMap(([color, label], j) => color ? [box(x + j * 105, y - 14, 10, 5, color), text(x + 14 + j * 105, y - 16, 9, label, MUTED)] : [text(x, y - 16, 9, label, MUTED)]),
        ];
      }),
      text(48, 70, 9, "Drawn from the stored scan and the AI result. Vessels and FAZ alone do not show Alzheimer's disease or any other diagnosis.", MUTED),
    ],
  }];
}
