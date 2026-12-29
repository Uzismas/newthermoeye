"use client";

import { useId, type ReactNode } from "react";
import { FAZ_AD_SMD, FAZ_REFERENCE } from "../alzheimer-risk";

// One palette for every chart: blues carry the data, amber marks errors / attention. No red-green pairs (colour-blind safe).
export const chartColor = { deep: "#0f67a3", sky: "#7f9db4", teal: "#4a5a69", amber: "#b87503", grid: "#d4dbe2", ink: "#4a5a69" };

const H = 240, PL = 40, PR = 14, PT = 16, PB = 36;

export function ChartCard({ title, takeaway, legend, children, wide = false }: { title: string; takeaway?: string; legend?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <figure className={`ec-card ${wide ? "wide" : ""}`}>
      <figcaption className="ec-head"><strong>{title}</strong>{takeaway ? <span>{takeaway}</span> : null}</figcaption>
      {children}
      {legend ? <div className="ec-legend">{legend}</div> : null}
    </figure>
  );
}

export const LegendItem = ({ color, label, dashed = false }: { color: string; label: string; dashed?: boolean }) => (
  <span><i style={{ background: dashed ? "transparent" : color, borderTop: dashed ? `2px dashed ${color}` : undefined }} />{label}</span>
);

type Series = { name: string; values: number[]; color: string; area?: boolean };

function LineInner({ cls = "", wide, series, xLabels, lo, hi, yTicks, fmt = (v) => String(v), xEvery = 1, marker, xTitle, yTitle, label }: {
  series: Series[]; xLabels: string[]; lo: number; hi: number; yTicks: number[]; fmt?: (v: number) => string; xEvery?: number;
  marker?: { index: number; label: string }; xTitle?: string; yTitle?: string; label: string; wide?: boolean; cls?: string;
}) {
  const W = wide ? 720 : 360;
  const id = useId().replace(/:/g, "");
  const n = xLabels.length;
  const x = (i: number) => PL + (i / (n - 1)) * (W - PL - PR);
  const y = (v: number) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className={`ec-svg ${cls}`}>
      <defs>{series.filter((s) => s.area).map((s) => (
        <linearGradient id={`${id}-${s.name}`} key={s.name} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity="0.1" /><stop offset="100%" stopColor={s.color} stopOpacity="0.1" /></linearGradient>
      ))}</defs>
      {yTicks.map((t) => (
        <g key={t}><line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke={chartColor.grid} /><text x={PL - 6} y={y(t) + 4} textAnchor="end" className="ec-tick">{fmt(t)}</text></g>
      ))}
      {xLabels.map((l, i) => (i % xEvery === 0 || i === n - 1 ? <text key={l + i} x={x(i)} y={H - PB + 16} textAnchor="middle" className="ec-tick">{l}</text> : null))}
      {xTitle ? <text x={(PL + W - PR) / 2} y={H - 4} textAnchor="middle" className="ec-axis">{xTitle}</text> : null}
      {yTitle ? <text transform={`translate(10 ${(PT + H - PB) / 2}) rotate(-90)`} textAnchor="middle" className="ec-axis">{yTitle}</text> : null}
      {marker ? (
        <g><line x1={x(marker.index)} x2={x(marker.index)} y1={PT} y2={H - PB} stroke={chartColor.amber} strokeDasharray="4 3" /><text x={x(marker.index)} y={PT - 4} textAnchor="middle" className="ec-note">{marker.label}</text></g>
      ) : null}
      {series.map((s) => (
        <g key={s.name}>
          {s.area ? <path d={`${path(s.values)} L${x(n - 1)},${H - PB} L${x(0)},${H - PB} Z`} fill={`url(#${id}-${s.name})`} /> : null}
          <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={x(n - 1)} cy={y(s.values[n - 1])} r="3.6" fill={s.color} stroke="#fff" strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  );
}

type LineProps = Parameters<typeof LineInner>[0];
// A 720-wide viewBox keeps text readable in a wide card; below that breakpoint the 360 version is shown instead.
export function LineChart(props: LineProps) {
  if (!props.wide) return <LineInner {...props} />;
  return <><LineInner {...props} wide={false} cls="ec-only-narrow" /><LineInner {...props} cls="ec-only-wide" /></>;
}

const AX = { l: 50, t: 12, s: 190 }; // square plot for ROC / calibration

function SquareFrame({ id, children, xTitle, yTitle, label }: { id: string; children: ReactNode; xTitle: string; yTitle: string; label: string }) {
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const px = (v: number) => AX.l + v * AX.s, py = (v: number) => AX.t + (1 - v) * AX.s;
  return (
    <svg viewBox="0 0 260 246" role="img" aria-label={label} className="ec-svg" id={id}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={AX.l} x2={AX.l + AX.s} y1={py(t)} y2={py(t)} stroke={chartColor.grid} />
          <line x1={px(t)} x2={px(t)} y1={AX.t} y2={AX.t + AX.s} stroke={chartColor.grid} />
          <text x={AX.l - 6} y={py(t) + 4} textAnchor="end" className="ec-tick">{t === 0 ? "0" : t === 1 ? "1" : t.toFixed(2).replace(/0$/, "")}</text>
          <text x={px(t)} y={AX.t + AX.s + 15} textAnchor="middle" className="ec-tick">{t === 0 ? "0" : t === 1 ? "1" : t.toFixed(2).replace(/0$/, "")}</text>
        </g>
      ))}
      <path d={`M${px(0)},${py(0)} L${px(1)},${py(1)}`} stroke="#aab6c1" strokeDasharray="4 4" fill="none" />
      <text x={AX.l + AX.s / 2} y={242} textAnchor="middle" className="ec-axis">{xTitle}</text>
      <text transform={`translate(11 ${AX.t + AX.s / 2}) rotate(-90)`} textAnchor="middle" className="ec-axis">{yTitle}</text>
      {children}
    </svg>
  );
}
export { SquareFrame, AX };

export function RocChart({ points, auc, op }: { points: { fpr: number; tpr: number }[]; auc: number; op: { fpr: number; tpr: number } }) {
  const id = useId().replace(/:/g, "");
  const px = (v: number) => AX.l + v * AX.s, py = (v: number) => AX.t + (1 - v) * AX.s;
  const d = points.map((p, i) => `${i ? "L" : "M"}${px(p.fpr).toFixed(1)},${py(p.tpr).toFixed(1)}`).join(" ");
  return (
    <SquareFrame id={`roc-${id}`} xTitle="False positive rate" yTitle="True positive rate" label={`ROC curve, AUC ${auc.toFixed(2)}`}>
      <defs><linearGradient id={`${id}-f`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={chartColor.deep} stopOpacity="0.1" /><stop offset="100%" stopColor={chartColor.deep} stopOpacity="0.1" /></linearGradient></defs>
      <path d={`${d} L${px(1)},${py(0)} L${px(0)},${py(0)} Z`} fill={`url(#${id}-f)`} />
      <path d={d} fill="none" stroke={chartColor.deep} strokeWidth="2.6" strokeLinejoin="round" />
      <circle cx={px(op.fpr)} cy={py(op.tpr)} r="5" fill={chartColor.amber} stroke="#fff" strokeWidth="2" />
      <text x={px(op.fpr) + 9} y={py(op.tpr) + 16} className="ec-note">threshold 0.50</text>
      <text x={px(1) - 6} y={py(0) - 10} textAnchor="end" className="ec-big">AUC {auc.toFixed(2)}</text>
    </SquareFrame>
  );
}

export function ConfusionMatrix({ tp, fn, fp, tn, labels = ["MCI / AD", "Control"] }: { tp: number; fn: number; fp: number; tn: number; labels?: readonly [string, string] }) {
  const rowPos = tp + fn, rowNeg = fp + tn;
  const cell = (n: number, rowTotal: number, good: boolean) => {
    const share = n / rowTotal;
    const style = { background: good ? `rgba(15, 103, 163, ${0.08 + share * 0.3})` : `rgba(184, 117, 3, ${0.08 + share * 0.3})` };
    return <div className="cm-cell" style={style}><strong>{n.toLocaleString("en-US")}</strong><span>{Math.round(share * 100)}% of row</span></div>;
  };
  return (
    <div className="cm" role="img" aria-label={`Confusion matrix: ${tp} true positive, ${fn} missed, ${fp} false alarms, ${tn} true negative`}>
      <span className="cm-axis cm-top">Predicted</span>
      <span /><b>{labels[0]}</b><b>{labels[1]}</b>
      <b className="cm-side">Actual<br />{labels[0]}</b>{cell(tp, rowPos, true)}{cell(fn, rowPos, false)}
      <b className="cm-side">Actual<br />{labels[1]}</b>{cell(fp, rowNeg, false)}{cell(tn, rowNeg, true)}
    </div>
  );
}

export function HBars({ rows, max, unit = "", digits, label }: { rows: readonly (readonly [string, number, ("warn" | "mute")?])[]; max?: number; unit?: string; digits?: number; label: string }) {
  const top = max ?? Math.max(...rows.map((r) => r[1]), 1);
  return (
    <div className="hbars" role="img" aria-label={label}>
      {rows.map(([name, v, tone]) => (
        <div key={name}><span>{name}</span><i><b className={tone ?? ""} style={{ width: `${Math.max(2, (v / top) * 100)}%` }} /></i><em>{digits == null ? v : v.toFixed(digits)}{unit}</em></div>
      ))}
    </div>
  );
}

/** Part-to-whole rows: each row is one stacked bar of segments that fill 100%. */
export function StackedBars({ rows, label }: { rows: { name: string; segs: { n: number; color: string; title: string }[] }[]; label: string }) {
  return (
    <div className="sbars" role="img" aria-label={label}>
      {rows.map((r) => {
        const total = r.segs.reduce((a, g) => a + g.n, 0) || 1;
        return (
          <div key={r.name}>
            <span>{r.name}</span>
            <i>{r.segs.filter((g) => g.n > 0).map((g) => <b key={g.title} title={`${g.title}: ${g.n}`} style={{ flexGrow: g.n, background: g.color }}>{g.n / total > 0.1 ? g.n : ""}</b>)}</i>
            <em>{total}</em>
          </div>
        );
      })}
    </div>
  );
}

/** Two values per row on one shared axis: open dot = starting point, filled dot = result, short line = optional reference. */
export function DotRows({ rows, lo, hi, ticks, fmt, label }: {
  rows: readonly { name: string; from: number; to: number; mark?: number }[]; lo: number; hi: number; ticks: readonly number[]; fmt: (v: number) => string; label: string;
}) {
  const at = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="dots" role="img" aria-label={`${label}. ${rows.map((r) => `${r.name}: ${fmt(r.from)} to ${fmt(r.to)}`).join("; ")}`}>
      {rows.map((r) => (
        <div key={r.name}><span>{r.name}</span>
          <i>{ticks.map((t) => <s key={t} style={{ left: at(t) }} />)}
            <u style={{ left: at(Math.min(r.from, r.to)), width: `${(Math.abs(r.to - r.from) / (hi - lo)) * 100}%` }} />
            {r.mark == null ? null : <q style={{ left: at(r.mark) }} />}
            <b className="from" style={{ left: at(r.from) }} /><b style={{ left: at(r.to) }} /></i>
          <em>{fmt(r.to)}</em></div>
      ))}
      <div className="axis"><span /><i>{ticks.map((t) => <small key={t} style={{ left: at(t) }}>{fmt(t)}</small>)}</i><em /></div>
    </div>
  );
}

/** Counts per equal-width bin, padded to at least five bins so a single case does not fill the chart. */
export function binCounts(values: number[], width = 2): { from: number; n: number }[] {
  if (!values.length) return [];
  let first = Math.floor(Math.min(...values) / width), last = Math.floor(Math.max(...values) / width);
  while (last - first < 4) { if (first > 0) first--; last++; }
  return Array.from({ length: last - first + 1 }, (_, i) => ({ from: (first + i) * width, n: values.filter((v) => Math.floor(v / width) === first + i).length }));
}

export function Histogram({ values, unit, label }: { values: number[]; unit: string; label: string }) {
  const bins = binCounts(values), top = Math.max(...bins.map((b) => b.n), 1), width = bins.length > 1 ? bins[1].from - bins[0].from : 0;
  return (
    <div className="histogram" role="img" aria-label={`${label}. ${bins.filter((b) => b.n).map((b) => `${b.from} to ${b.from + width}${unit}: ${b.n}`).join("; ")}`}>
      {bins.map((b) => <div key={b.from}><i><em>{b.n || ""}</em><b style={{ height: `${(b.n / top) * 84}%` }} /></i><span>{b.from}&ndash;{b.from + width}{unit}</span></div>)}
    </div>
  );
}

function FazCurvesInner({ scans, wide }: { scans: readonly { name: string; faz: number }[]; wide: boolean }) {
  const W = wide ? 520 : 360, top = 44, base = wide ? 250 : 210, max = 0.6, { mean, sd } = FAZ_REFERENCE, groupMean = mean + FAZ_AD_SMD * sd;
  const x = (v: number) => 12 + (Math.min(v, max) / max) * (W - 24);
  const height = (v: number, m: number) => Math.exp(-(((v - m) / sd) ** 2) / 2);
  const y = (v: number, m: number) => base - height(v, m) * (base - top);
  const curve = (m: number, lo = 0, hi = max) => Array.from({ length: 61 }, (_, i) => lo + ((hi - lo) * i) / 60).map((v, i) => `${i ? "L" : "M"}${x(v).toFixed(1)},${y(v, m).toFixed(1)}`).join(" ");
  const one = scans.length === 1 ? scans[0] : null, right = one ? one.faz < 0.4 : false;
  return (
    <svg viewBox={`0 0 ${W} ${base + 40}`} role="img" className={`ec-svg faz-curves ${wide ? "ec-only-wide" : "ec-only-narrow"}`}
      aria-label={`FAZ area against the published averages: healthy ${mean} mm², Alzheimer group ${groupMean.toFixed(3)} mm². ${scans.map((s) => `${s.name} ${s.faz.toFixed(3)} mm²`).join("; ")}`}>
      <path d={`${curve(mean, mean - sd, mean + sd)} L${x(mean + sd)},${base} L${x(mean - sd)},${base} Z`} className="range" />
      <path d={curve(groupMean)} className="group" /><path d={curve(mean)} className="healthy" />
      <line x1="12" x2={W - 12} y1={base} y2={base} stroke="#aab6c1" />
      {[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((t) => <text key={t} x={x(t)} y={base + 18} textAnchor={t === 0 ? "start" : t === max ? "end" : "middle"} className="ec-tick">{t}</text>)}
      <text x={W / 2} y={base + 37} textAnchor="middle" className="ec-axis">FAZ area (mm²)</text>
      {scans.map((s) => <g key={s.name}><title>{`${s.name}: ${s.faz.toFixed(3)} mm²`}</title><line x1={x(s.faz)} x2={x(s.faz)} y1={one ? 26 : y(s.faz, mean)} y2={base} className="scan" /><circle cx={x(s.faz)} cy={one ? base : y(s.faz, mean)} r="6" /></g>)}
      {one ? <text x={x(one.faz) + (right ? -6 : 6)} y="16" textAnchor={right ? "start" : "end"} className="ec-big">{one.name}: {one.faz.toFixed(3)} mm²</text> : null}
    </svg>
  );
}

/** Published healthy and Alzheimer FAZ distributions with measured scans on top. The overlap is why the index stays near 0.50. */
export function FazCurves({ scans, title, takeaway }: { scans: readonly { name: string; faz: number }[]; title: string; takeaway: string }) {
  return (
    <ChartCard title={title} takeaway={takeaway} legend={<><LegendItem color={chartColor.deep} label="Healthy eyes" /><LegendItem dashed color={chartColor.amber} label="Alzheimer group" /><LegendItem color="#cfe0ee" label="Healthy average ± 1 SD" /></>}>
      <FazCurvesInner scans={scans} wide={false} /><FazCurvesInner scans={scans} wide />
      <p className="chart-note">Bell curves drawn from published averages (Samara 2015; Mathew 2025, difference not statistically significant), not from patient data in this app.</p>
    </ChartCard>
  );
}

/** Measured against expert value for each scan; on the diagonal both agree. */
export function AgreementPlot({ points, lo, hi, ticks, label }: { points: readonly { name: string; ai: number; expert: number }[]; lo: number; hi: number; ticks: readonly number[]; label: string }) {
  const x = (v: number) => 50 + ((v - lo) / (hi - lo)) * 290, y = (v: number) => 226 - ((v - lo) / (hi - lo)) * 214;
  return (
    <svg viewBox="0 0 352 268" role="img" className="ec-svg" aria-label={`${label}. ${points.map((p) => `${p.name}: AI ${p.ai}, expert ${p.expert}`).join("; ")}`}>
      {ticks.map((t) => <g key={t}><line x1={x(t)} x2={x(t)} y1={y(lo)} y2={y(hi)} stroke={chartColor.grid} /><line x1={x(lo)} x2={x(hi)} y1={y(t)} y2={y(t)} stroke={chartColor.grid} />
        <text x={x(t)} y="243" textAnchor="middle" className="ec-tick">{t}</text><text x="44" y={y(t) + 4} textAnchor="end" className="ec-tick">{t}</text></g>)}
      <line x1={x(lo)} y1={y(lo)} x2={x(hi)} y2={y(hi)} stroke="#7b8a98" strokeDasharray="5 4" />
      {points.map((p) => <circle key={p.name} cx={x(p.expert)} cy={y(p.ai)} r="6" fill={chartColor.deep} stroke="#fff" strokeWidth="2"><title>{`${p.name}: AI ${p.ai}, expert ${p.expert} mm²`}</title></circle>)}
      <text x="195" y="264" textAnchor="middle" className="ec-axis">Expert (mm²)</text>
      <text transform="translate(12 119) rotate(-90)" textAnchor="middle" className="ec-axis">AI (mm²)</text>
    </svg>
  );
}
