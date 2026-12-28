"use client";

import { useEffect, useRef, useState } from "react";

// Stage hints follow typical timing on a laptop CPU; the overlay closes as soon as the real result arrives.
const STAGES = [
  { at: 0, label: "Checking image quality", detail: "Contrast, sharpness and OCTA texture gate" },
  { at: 2, label: "Segmenting vessels", detail: "ONNX U-Net, pixel by pixel" },
  { at: 5, label: "Measuring the FAZ", detail: "Foveal avascular zone area in mm²" },
  { at: 8, label: "Estimating Alzheimer risk", detail: "Age baseline × FAZ likelihood ratio" },
] as const;
const SLOW_AFTER = 15; // seconds; a sleeping cloud server takes about a minute to wake

/** The scan being analysed, under a sweeping beam. A light effect on the user's own image, not the AI's result. */
function ScanVisual({ file, stage }: { file: File; stage: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Browsers cannot draw TIFF; the frame, beam and reticle still show.
    if (/tiff?$/i.test(file.type || file.name)) return;
    const url = URL.createObjectURL(file);
    ref.current?.style.setProperty("--scan", `url("${url}")`);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="al-visual" data-stage={stage} ref={ref} aria-hidden="true">
      <div className="al-lens">
        <div className="al-zoom">
          <i className="al-scan" />
          <i className="al-scan al-lit" />
        </div>
        <i className="al-grid" />
        <i className="al-beam" />
      </div>
      <svg viewBox="0 0 240 240" className="al-hud">
        <circle cx="120" cy="120" r="114" className="al-ticks" pathLength={360} />
        <circle cx="120" cy="120" r="106" className="al-rim" />
        <g className="al-sweep"><path d="M120 6 A114 114 0 0 1 218.7 63" /></g>
        <g className="al-reticle">
          <circle cx="120" cy="120" r="24" />
          <path d="M120 84V100M120 140V156M84 120H100M140 120H156" />
        </g>
      </svg>
    </div>
  );
}

export function AnalysisLoading({ current, total, file }: { current: number; total: number; file: File }) {
  const [seconds, setSeconds] = useState(0);
  // Parent remounts this per scan (key), so the timer restarts at 0 without resetting state here.
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(id);
  }, []);
  const stage = STAGES.reduce((active, s, i) => (seconds >= s.at ? i : active), 0);

  return (
    <div className="al-backdrop" role="dialog" aria-modal="true" aria-labelledby="al-title" aria-describedby="al-status">
      <div className="al-card">
        <ScanVisual file={file} stage={stage} />

        <p className="al-eyebrow">Eyezheimer AI</p>
        <h2 id="al-title">Analysing OCTA scan</h2>
        {total > 1 ? (
          <div className="al-batch">
            <span>Scan {current} of {total}</span>
            <i><b style={{ width: `${((current - 1) / total) * 100}%` }} /></i>
          </div>
        ) : null}

        <ol className="al-stages">
          {STAGES.map((s, i) => (
            <li key={s.label} className={i < stage ? "done" : i === stage ? "active" : ""}>
              <span className="al-dot">{i < stage ? "✓" : ""}</span>
              <div><strong>{s.label}</strong><small>{s.detail}</small></div>
            </li>
          ))}
        </ol>

        <p id="al-status" className="al-status" role="status" aria-live="polite">
          {seconds >= SLOW_AFTER ? "Still working. A cloud server that was idle needs up to a minute to wake up; later scans are faster." : "This usually takes a few seconds. Please keep this page open."}
        </p>
        <p className="al-timer" aria-hidden="true">{seconds}s</p>
      </div>
    </div>
  );
}
