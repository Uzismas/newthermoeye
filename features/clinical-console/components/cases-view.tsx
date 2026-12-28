"use client";

import { useRef, useState } from "react";
import { createCaseFromClinicalInput, metricsFromAnalysis } from "../clinical-analysis";
import { normalizeAnalysis } from "../analysis-contract";
import { detectImageMime, mimeMatches, MAX_IMAGE_BYTES, NON_OCT_FILENAME } from "../image-input";
import type { CaseRecord, VisionResult } from "../types";
import { AiStatusPill, type AiStatus } from "./ai-status";
import { AnalysisLoading } from "./analysis-loading";
import { FactList, PanelHeader, SectionHeading } from "./shared";

export function CasesView({
  aiStatus,
  errorMessage,
  isQueueing = false,
  uploadLabel,
  onCreateDemoCase,
  onFileSelected,
  onBatchDone,
}: {
  aiStatus: AiStatus;
  errorMessage?: string;
  isQueueing?: boolean;
  uploadLabel: string;
  onCreateDemoCase: (caseRecord: CaseRecord, sourceFile: File, options?: { stay?: boolean }) => void | Promise<void>;
  onFileSelected: (label: string) => void;
  onBatchDone: (summary: string) => void;
}) {
  const [localError, setLocalError] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const analyzingRef = useRef(false);
  const askedSize = useRef<File | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number; file: File } | null>(null);

  function onFilesPicked(picked: FileList | null) {
    setLocalError("");
    if (picked && picked.length > 1) onFileSelected(`${picked.length} images selected`);
    else if (picked?.[0]) onFileSelected(`${picked[0].name} selected`);
  }

  // A scan wider than the AI can size: ask once, and keep the vessel results if the size is not known.
  function askScanSize(file: File, caseRecord: CaseRecord) {
    if (caseRecord.analysisMetrics?.visionResult?.scanSizeSource !== "too_wide" || askedSize.current === file) return;
    askedSize.current = file;
    throw new Error("This scan looks wider than 6 mm, and the AI only recognises 3 and 6 mm. Under Scan size, choose the size printed by the OCTA device, then analyze again. If you do not know it, analyze again without a size: vessels are measured, but FAZ area and the index are not.");
  }

  // Several images at once: analyse and save them one by one so a bad file never blocks the rest.
  async function runBatch(files: File[], base: Omit<DemoCaseInput, "caseCode">) {
    let measured = 0, blocked = 0, unsized = 0;
    const failed: string[] = [];
    for (const [index, file] of files.entries()) {
      setProgress({ current: index + 1, total: files.length, file });
      try {
        const stem = file.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36).toUpperCase() || "SCAN";
        const { caseRecord, sourceFile } = await createBaselineDemoCase(file, { ...base, caseCode: `TE-${stem}-${Math.random().toString(36).slice(2, 6).toUpperCase()}` });
        await onCreateDemoCase(caseRecord, sourceFile, { stay: true });
        if (caseRecord.analysisMetrics?.visionResult?.analysisStatus === "measured") measured += 1; else blocked += 1;
        if (caseRecord.analysisMetrics?.visionResult?.scanSizeSource === "too_wide") unsized += 1;
      } catch (error) {
        failed.push(`${file.name}: ${error instanceof Error ? error.message : "could not be processed"}`);
      }
    }
    const rejected = failed.length ? ` ${failed.length} rejected: ${failed.join("; ")}` : "";
    // The case list replaces this form, so the reasons must travel with the summary.
    if (measured + blocked > 0) onBatchDone(`${files.length} images processed: ${measured} measured, ${blocked} blocked by the quality gate.${unsized ? ` ${unsized} ${unsized === 1 ? "looks" : "look"} wider than 6 mm and ${unsized === 1 ? "has" : "have"} no FAZ numbers: upload again with the scan size.` : ""}${rejected}`);
    else setLocalError(rejected.trim());
  }

  return (
    <section className="view active" aria-labelledby="cases-title">
      {isAnalyzing && progress ? <AnalysisLoading key={progress.current} {...progress} /> : null}
      <SectionHeading
        id="cases-title"
        title="Case intake and upload"
        note="Research workflow. Upload de-identified scans only; automatic de-identification is not implemented."
      />

      <div className="two-column">
        <section className="panel upload-panel">
          <PanelHeader title="Scan and case details" />
          <AiStatusPill status={aiStatus} />

          <label
            className="dropzone"
            htmlFor="scan-file"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const input = event.currentTarget.querySelector("input");
              if (!input || !event.dataTransfer.files.length) return;
              input.files = event.dataTransfer.files;
              onFilesPicked(input.files);
            }}
          >
            <input
              id="scan-file"
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/tiff,.jpg,.jpeg,.png,.webp,.tif,.tiff"
              onChange={(event) => onFilesPicked(event.target.files)}
            />
            <strong>{uploadLabel}</strong>
            <small>En-face OCTA scan of the macula. JPG, PNG, WebP or TIFF, up to 4 MB and 16 megapixels. OCT cross-sections (B-scans) and fundus photos are not supported. Export DICOM to one of these formats first.</small>
            <span className="file-picker-button">Choose scan image(s)</span>
            <small>{uploadLabel.endsWith(" selected") ? "Ready to analyze" : "No file selected yet"}</small>
          </label>

          <div className="form-grid">
            <label>
              <span>Case code</span>
              <input name="caseCode" type="text" placeholder="Auto-generated if empty" aria-label="Case code" />
            </label>
            <label>
              <span>Age</span>
              <input name="age" type="number" min="0" max="120" aria-label="Patient age" />
            </label>
            <label>
              <span>Sex</span>
              <select name="sex" aria-label="Patient sex" defaultValue="">
                <option value="">Choose the sex</option>
                <option value="F">Female</option>
                <option value="M">Male</option>
              </select>
            </label>
            <label>
              <span>Eye</span>
              <select name="eye" aria-label="Scanned eye" defaultValue="">
                <option value="">Choose the eye</option>
                <option value="OD">Right (OD)</option>
                <option value="OS">Left (OS)</option>
              </select>
            </label>
            <label>
              <span>Scan type</span>
              <select name="scanType" aria-label="Scan type" defaultValue="OCTA macula">
                <option>OCTA macula</option>
                <option>OCTA widefield</option>
              </select>
            </label>
            <label>
              <span>Scan size</span>
              <select name="scanMm" aria-label="Scan size in millimetres" aria-describedby="scan-size-help" defaultValue="">
                <option value="">Auto-detect (3 or 6 mm only)</option>
                <option value="3">3 × 3 mm</option>
                <option value="4.5">4.5 × 4.5 mm (untested)</option>
                <option value="6">6 × 6 mm</option>
                <option value="8">8 × 8 mm (FAZ untested)</option>
                <option value="12">12 × 12 mm (FAZ untested)</option>
              </select>
            </label>
            <p id="scan-size-help" className="consent-note">FAZ area in mm² depends on this. Choose the size printed by the OCTA device if you know it.</p>
          </div>

          <div className="consent-box">
            <label>
              <input type="checkbox" name="consent" /> The person scanned, or the data owner, allows this research analysis
            </label>
            <p className="consent-note">Required for every upload. This answer is not saved with the case in this research prototype. With several images, the answers above apply to all of them.</p>
          </div>

          {localError ? (
            <p className="form-error" role="alert">
              {localError}
            </p>
          ) : null}

          {errorMessage ? (
            <p className="form-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <button
            className="primary-button wide"
            type="button"
            onClick={() => {
              if (analyzingRef.current) return;
              const fileInput = document.querySelector<HTMLInputElement>("#scan-file");
              const files = Array.from(fileInput?.files ?? []);
              const file = files[0];
              const form = fileInput?.closest(".upload-panel");
              const getField = (name: string) => form?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value ?? "";

              if (!file) {
                setLocalError("Choose an OCTA image first.");
                return;
              }

              const eye = getField("eye");
              if (eye !== "OD" && eye !== "OS") {
                setLocalError("Choose which eye was scanned.");
                return;
              }

              // Age drives the risk estimate, so a forgotten field must stop the upload, not become a default.
              if (!getField("age")) {
                setLocalError("Enter the age of the person scanned.");
                return;
              }

              const sex = getField("sex");
              if (sex !== "F" && sex !== "M") {
                setLocalError("Choose the sex of the person scanned.");
                return;
              }

              if (!form?.querySelector<HTMLInputElement>('[name="consent"]')?.checked) {
                setLocalError("Consent is required before a scan can be uploaded.");
                return;
              }

              if (files.length > 20) {
                setLocalError("Choose up to 20 images at a time.");
                return;
              }

              // "Widefield" already says wider than 6 mm, which auto-detect cannot size.
              if (getField("scanType") === "OCTA widefield" && !getField("scanMm")) {
                setLocalError("Choose the scan size of a widefield scan. Auto-detect only knows 3 and 6 mm.");
                return;
              }

              setLocalError("");
              setProgress({ current: 1, total: files.length, file });
              analyzingRef.current = true;
              setIsAnalyzing(true);
              if (files.length > 1) {
                void runBatch(files, { age: Number(getField("age")), eye, sex, scanType: getField("scanType") || "OCTA macula", scanMm: getField("scanMm") })
                  .finally(() => { analyzingRef.current = false; setIsAnalyzing(false); });
                return;
              }
              void createBaselineDemoCase(file, {
                caseCode: getField("caseCode"),
                age: Number(getField("age")),
                eye,
                sex,
                scanType: getField("scanType") || "OCTA macula",
                scanMm: getField("scanMm"),
              }).then(({ caseRecord, sourceFile }) => { askScanSize(file, caseRecord); return onCreateDemoCase(caseRecord, sourceFile); }).catch((error: unknown) => {
                setLocalError(error instanceof Error ? error.message : "The file could not be accepted as an OCT/OCTA scan.");
              }).finally(() => { analyzingRef.current = false; setIsAnalyzing(false); });
            }}
            disabled={isQueueing || isAnalyzing}
          >
            {isQueueing ? "Saving..." : isAnalyzing ? "Analyzing..." : uploadLabel.endsWith(" images selected") ? `Analyze ${uploadLabel.split(" ")[0]} scans` : "Analyze scan"}
          </button>
        </section>

        <section className="panel">
          <PanelHeader title="Before you upload" />
          <FactList rows={[
            ["Metadata", "Remove names and other identifiers first. The site does not do this for you."],
            ["Purpose", "Research measurements only."],
            ["Image quality", "Checked by the AI service when the file is read."],
            ["Model", "Research model with measured scores in Model Performance. Not clinically validated."],
          ]} />
        </section>
      </div>
    </section>
  );
}

type DemoCaseInput = {
  age: number;
  caseCode: string;
  eye: CaseRecord["eye"];
  scanType: string;
  scanMm: string; // empty: the model estimates it
  sex: "F" | "M";
};

async function createBaselineDemoCase(file: File, input: DemoCaseInput): Promise<{ caseRecord: CaseRecord; sourceFile: File }> {
  if (!Number.isInteger(input.age) || input.age < 0 || input.age > 120) throw new Error("Age must be between 0 and 120.");
  // Spaces become hyphens when the case ID is built (clinical-analysis.ts), so accept them here.
  if (input.caseCode && !/^[A-Z0-9-]{4,64}$/i.test(input.caseCode.trim().replace(/\s+/g, "-"))) throw new Error("Case code must contain 4–64 letters, digits, spaces, or hyphens.");
  const { metrics, analysisReceipt } = await analyzeImage(file, input.scanMm);
  // Decoder-generated preview also supports TIFF without a browser TIFF codec.
  const imageUrl = metrics.visionResult?.previewDataUrl ?? (file.type.includes("tif") ? undefined : URL.createObjectURL(file));
  return { caseRecord: { ...createCaseFromClinicalInput({ ...input, fileName: file.name, metrics, uploadedImageUrl: imageUrl }), analysisReceipt }, sourceFile: file };
}

async function analyzeImage(file: File, scanMm: string) {
  if (!file.size || file.size > MAX_IMAGE_BYTES) throw new Error("Choose a non-empty image up to 4 MB.");
  if (NON_OCT_FILENAME.test(file.name)) throw new Error("Explicit non-OCT photograph filename. Upload an OCT/OCTA scan.");
  const mime = detectImageMime(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!mime || !mimeMatches(file.type, mime)) throw new Error("Image signature must match JPEG, PNG, WebP, or TIFF.");
  const form = new FormData();
  form.append("image", file);
  if (scanMm) form.append("scanMm", scanMm);
  const res = await fetch("/api/analyze", { method: "POST", body: form, cache: "no-store" });
  const body = await res.json().catch(() => null) as { error?: string; analysis?: VisionResult; analysisReceipt?: string } | null;
  if (!res.ok || !body?.analysis) throw new Error(body?.error ?? "Analysis failed. No fallback result was created.");
  if (body.analysis.analysisStatus === "modality_blocked") {
    throw new Error(`This is not an OCTA image. Please upload a real en-face OCTA scan. (${body.analysis.modalityGateReason ?? body.analysis.failureReason ?? "Image check failed"})`);
  }
  return { metrics: metricsFromAnalysis(normalizeAnalysis(body.analysis)), analysisReceipt: body.analysisReceipt };
}
