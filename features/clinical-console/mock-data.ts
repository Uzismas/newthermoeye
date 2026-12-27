import type { AuditEvent, CaseRecord, ViewId } from "./types";
import { classifyClinicalMetrics, createClinicalMetrics, formatPercent, normalizeCaseRecord } from "./clinical-analysis";
import { referenceCases } from "./reference-cases";

export const navigationItems: Array<{ id: ViewId; label: string; icon: string }> = [
  { id: "dashboard", label: "Dashboard", icon: "pulse-icon" },
  { id: "tasks", label: "Task Manager", icon: "task-icon" },
  { id: "demo", label: "Demo Preview", icon: "demo-icon" },
  { id: "cases", label: "Upload New Scan", icon: "upload-icon" },
  { id: "patients", label: "Patients", icon: "patient-icon" },
  { id: "analysis", label: "Analysis Results", icon: "scan-icon" },
  { id: "report", label: "Reports", icon: "report-icon" },
  { id: "insights", label: "Data Insights", icon: "chart-icon" },
  { id: "performance", label: "Model Performance", icon: "model-icon" },
  { id: "governance", label: "Data Management", icon: "data-icon" },
  { id: "settings", label: "Settings", icon: "settings-icon" },
];

const highRiskMetrics = createClinicalMetrics({
  artifactScore: 18, brightness: 118, confidenceScore: null,
  contrast: 44, imageHeight: 375, imageWidth: 666,
  qualityScore: 96, sharpness: 82, vesselDensity: 20,
});

const moderateRiskMetrics = createClinicalMetrics({
  artifactScore: 11, brightness: 123, confidenceScore: null,
  contrast: 39, imageHeight: 375, imageWidth: 666,
  qualityScore: 91, sharpness: 74, vesselDensity: 39,
});

const normalMetrics = createClinicalMetrics({
  artifactScore: 4, brightness: 130, confidenceScore: null,
  contrast: 36, imageHeight: 375, imageWidth: 666,
  qualityScore: 98, sharpness: 80, vesselDensity: 58,
});

const blockedMetrics = createClinicalMetrics({
  artifactScore: 58, brightness: 184, confidenceScore: null,
  contrast: 18, imageHeight: 375, imageWidth: 666,
  qualityScore: 42, sharpness: 22, vesselDensity: 24,
});

// Synthetic image-measurement fixtures, without disease outcomes.
const drMetrics = createClinicalMetrics({
  artifactScore: 28, brightness: 162, confidenceScore: null,
  contrast: 52, imageHeight: 375, imageWidth: 666,
  qualityScore: 88, sharpness: 76, vesselDensity: 26,
});

const glaucomaMetrics = createClinicalMetrics({
  artifactScore: 12, brightness: 122, confidenceScore: null,
  contrast: 28, imageHeight: 375, imageWidth: 666,
  qualityScore: 93, sharpness: 71, vesselDensity: 34,
});

const amdMetrics = createClinicalMetrics({
  artifactScore: 22, brightness: 168, confidenceScore: null,
  contrast: 45, imageHeight: 375, imageWidth: 666,
  qualityScore: 90, sharpness: 68, vesselDensity: 38,
});

const hypertensiveMetrics = createClinicalMetrics({
  artifactScore: 32, brightness: 138, confidenceScore: null,
  contrast: 62, imageHeight: 375, imageWidth: 666,
  qualityScore: 85, sharpness: 72, vesselDensity: 44,
});

const myopiaMetrics = createClinicalMetrics({
  artifactScore: 8, brightness: 98, confidenceScore: null,
  contrast: 22, imageHeight: 375, imageWidth: 666,
  qualityScore: 92, sharpness: 69, vesselDensity: 30,
});

export const cases: CaseRecord[] = ([
  ...referenceCases,
  {
    id: "TE-2405-0187", age: 67, sex: "F", scanType: "OCTA", eye: "OD",
    riskLevel: classifyClinicalMetrics(highRiskMetrics, 67).riskLevel,
    riskScore: classifyClinicalMetrics(highRiskMetrics, 67).riskScore,
    qualityLabel: "Pass 96", status: "Review pending",
    context: "Synthetic research fixture · 67F · workflow example · OCTA OD", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(highRiskMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(highRiskMetrics, 67).finding,
    analysisMetrics: highRiskMetrics, clinicalClassification: classifyClinicalMetrics(highRiskMetrics, 67),
  },
  {
    id: "TE-2405-0182", age: 73, sex: "M", scanType: "OCT", eye: "OS",
    riskLevel: classifyClinicalMetrics(moderateRiskMetrics, 73).riskLevel,
    riskScore: classifyClinicalMetrics(moderateRiskMetrics, 73).riskScore,
    qualityLabel: "Pass 91", status: "Measurement fixture",
    context: "Synthetic research fixture · 73M · workflow example · OCT OS", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(moderateRiskMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(moderateRiskMetrics, 73).finding,
    analysisMetrics: moderateRiskMetrics, clinicalClassification: classifyClinicalMetrics(moderateRiskMetrics, 73),
  },
  {
    id: "TE-2405-0179", age: 61, sex: "F", scanType: "OCTA", eye: "OU",
    riskLevel: classifyClinicalMetrics(normalMetrics, 61).riskLevel,
    riskScore: classifyClinicalMetrics(normalMetrics, 61).riskScore,
    qualityLabel: "Pass 98", status: "Report ready",
    context: "Synthetic research fixture · 61F · workflow example · OCTA OU", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(normalMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(normalMetrics, 61).finding,
    analysisMetrics: normalMetrics, clinicalClassification: classifyClinicalMetrics(normalMetrics, 61),
  },
  {
    id: "TE-2405-0176", age: 70, sex: "F", scanType: "OCTA", eye: "OS",
    riskLevel: classifyClinicalMetrics(blockedMetrics, 70).riskLevel,
    riskScore: classifyClinicalMetrics(blockedMetrics, 70).riskScore,
    qualityLabel: "Fail 42", status: "Rescan needed",
    context: "Synthetic research fixture · 70F · OCTA OS · quality failure", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(blockedMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(blockedMetrics, 70).finding,
    analysisMetrics: blockedMetrics, clinicalClassification: classifyClinicalMetrics(blockedMetrics, 70),
  },
  {
    id: "TE-2405-0195", age: 55, sex: "M", scanType: "OCTA", eye: "OD",
    riskLevel: classifyClinicalMetrics(drMetrics, 55).riskLevel,
    riskScore: classifyClinicalMetrics(drMetrics, 55).riskScore,
    qualityLabel: "Pass 88", status: "Review pending",
    context: "Synthetic research fixture · 55M · workflow example · OCTA OD", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(drMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(drMetrics, 55).finding,
    analysisMetrics: drMetrics, clinicalClassification: classifyClinicalMetrics(drMetrics, 55),
  },
  {
    id: "TE-2405-0198", age: 62, sex: "F", scanType: "OCTA", eye: "OS",
    riskLevel: classifyClinicalMetrics(glaucomaMetrics, 62).riskLevel,
    riskScore: classifyClinicalMetrics(glaucomaMetrics, 62).riskScore,
    qualityLabel: "Pass 93", status: "Measurement fixture",
    context: "Synthetic research fixture · 62F · workflow example · OCTA OS", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(glaucomaMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(glaucomaMetrics, 62).finding,
    analysisMetrics: glaucomaMetrics, clinicalClassification: classifyClinicalMetrics(glaucomaMetrics, 62),
  },
  {
    id: "TE-2405-0201", age: 74, sex: "F", scanType: "OCTA", eye: "OD",
    riskLevel: classifyClinicalMetrics(amdMetrics, 74).riskLevel,
    riskScore: classifyClinicalMetrics(amdMetrics, 74).riskScore,
    qualityLabel: "Pass 90", status: "Review pending",
    context: "Synthetic research fixture · 74F · workflow example · OCTA OD", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(amdMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(amdMetrics, 74).finding,
    analysisMetrics: amdMetrics, clinicalClassification: classifyClinicalMetrics(amdMetrics, 74),
  },
  {
    id: "TE-2405-0204", age: 48, sex: "M", scanType: "OCT", eye: "OU",
    riskLevel: classifyClinicalMetrics(hypertensiveMetrics, 48).riskLevel,
    riskScore: classifyClinicalMetrics(hypertensiveMetrics, 48).riskScore,
    qualityLabel: "Pass 85", status: "Measurement fixture",
    context: "Synthetic research fixture · 48M · workflow example · OCT OU", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(hypertensiveMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(hypertensiveMetrics, 48).finding,
    analysisMetrics: hypertensiveMetrics, clinicalClassification: classifyClinicalMetrics(hypertensiveMetrics, 48),
  },
  {
    id: "TE-2405-0207", age: 35, sex: "F", scanType: "OCTA", eye: "OS",
    riskLevel: classifyClinicalMetrics(myopiaMetrics, 35).riskLevel,
    riskScore: classifyClinicalMetrics(myopiaMetrics, 35).riskScore,
    qualityLabel: "Pass 92", status: "Measurement fixture",
    context: "Synthetic research fixture · 35F · workflow example · OCTA OS", confidence: null,
    density: `Synthetic vessel density: ${formatPercent(myopiaMetrics.vesselDensity)}`, heatmap: "Unavailable - no disease model",
    note: classifyClinicalMetrics(myopiaMetrics, 35).finding,
    analysisMetrics: myopiaMetrics, clinicalClassification: classifyClinicalMetrics(myopiaMetrics, 35),
  },
] satisfies CaseRecord[]).map(normalizeCaseRecord);

export const initialAuditEvents: AuditEvent[] = [];

export const researchEvidence: { level: 1 | 2 | 3; title: string; source: string; type: string; summary: string; url: string }[] = [
  {
    level: 1,
    title: "Retinal vascular biomarkers in MCI and Alzheimer’s: meta-analysis",
    source: "Mathew et al., Alzheimers Dement (Amst) 2025",
    type: "Alzheimer’s",
    summary: "36 OCTA studies, 4,129 people. Whole-scan vessel density is lower in Alzheimer’s (SMD −0.69, p < 0.01). FAZ is larger, but not significantly (SMD 0.33, p = 0.06).",
    url: "https://doi.org/10.1002/dad2.70132",
  },
  {
    level: 1,
    title: "Retinal imaging biomarkers in amyloid-confirmed Alzheimer’s: meta-analysis",
    source: "Ashraf et al., Alzheimers Dement (Amst) 2023",
    type: "Alzheimer’s",
    summary: "38 studies that confirmed Alzheimer’s by brain amyloid. Evidence for a larger FAZ is weak (p = 0.18, 4 studies).",
    url: "https://doi.org/10.1002/dad2.12421",
  },
  {
    level: 1,
    title: "Retinal microvascular changes in MCI and Alzheimer’s: meta-analysis",
    source: "Frontiers in Aging Neuroscience 2022",
    type: "Alzheimer’s",
    summary: "FAZ larger in Alzheimer’s (SMD 0.54, 95% CI 0.09–0.99, I² 84%). The authors report publication bias for this comparison.",
    url: "https://doi.org/10.3389/fnagi.2022.860759",
  },
  {
    level: 1,
    title: "2026 Alzheimer’s Disease Facts and Figures",
    source: "Alzheimer’s Association",
    type: "Alzheimer’s",
    summary: "US prevalence of Alzheimer’s dementia: 5.2% at 65–74, 13.8% at 75–84, 35.8% at 85 and older. Source of the age baseline.",
    url: "https://doi.org/10.1002/alz.71345",
  },
  {
    level: 2,
    title: "FAZ size in normal eyes on OCT angiography",
    source: "Samara et al., Retina 2015",
    type: "Alzheimer’s",
    summary: "70 healthy eyes on Optovue: superficial FAZ 0.266 ± 0.097 mm², deep 0.495 ± 0.227 mm². Source of the healthy reference.",
    url: "https://doi.org/10.1097/IAE.0000000000000847",
  },
  {
    level: 2,
    title: "Preclinical Alzheimer’s and OCTA findings",
    source: "O’Bryhim et al., JAMA Ophthalmology 2018",
    type: "Alzheimer’s",
    summary: "30 people: FAZ 0.364 mm² with positive biomarkers against 0.275 mm² without (P = .002). Small sample.",
    url: "https://doi.org/10.1001/jamaophthalmol.2018.3556",
  },
  {
    level: 2,
    title: "Global prevalence of young-onset dementia: meta-analysis",
    source: "Hendriks et al., JAMA Neurology 2021",
    type: "Alzheimer’s",
    summary: "Source of the 60–64 age baseline: 663.9 per 100,000 in high-income countries, about a third of it Alzheimer’s.",
    url: "https://doi.org/10.1001/jamaneurol.2021.2161",
  },
  {
    level: 2,
    title: "Dementia Australia retinal imaging brief",
    source: "Dementia Australia",
    type: "Alzheimer’s",
    summary: "Research communication on retinal imaging and dementia-related biomarkers: vessel density, FAZ, and perfusion density.",
    url: "https://www.dementia.org.au/sites/default/files/2024-04/ResearchSheet_DrGraceLidgerwood-2021.pdf",
  },
  {
    level: 2,
    title: "Retinal biomarkers in neurodegeneration",
    source: "PubMed Central",
    type: "Alzheimer’s",
    summary: "Open-access review of OCT/OCTA vascular biomarkers (vessel density, FAZ, perfusion) for neurodegenerative disease screening.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10917008/",
  },
  {
    level: 2,
    title: "DR retinal imaging overview",
    source: "MDPI J. Clin. Med.",
    type: "Diabetic Retinopathy",
    summary: "Comprehensive review of retinal imaging modalities for diabetic retinopathy including OCTA vessel density and IRF metrics.",
    url: "https://www.mdpi.com/2077-0383/9/6/1723",
  },
  {
    level: 2,
    title: "OCTA-Angiography and Glaucoma",
    source: "EyeWiki / AAO",
    type: "Glaucoma",
    summary: "OCTA in glaucoma: vessel density reduction in optic nerve head, peripapillary RNFL thinning, and BMO rim width.",
    url: "https://eyewiki.org/OCT-Angiography_and_Glaucoma",
  },
  {
    level: 2,
    title: "MDPI Sensors — Glaucoma detection OCTA",
    source: "MDPI Sensors",
    type: "Glaucoma",
    summary: "Machine learning approach for glaucoma screening using OCTA vessel density and optic disc parameters.",
    url: "https://www.mdpi.com/1424-8220/25/14/4337",
  },
  {
    level: 2,
    title: "Pathologic Myopia — MDPI Diagnostics",
    source: "MDPI Diagnostics",
    type: "Pathologic Myopia",
    summary: "OCT features of pathologic myopia: chorioretinal atrophy, lacquer cracks, optic disc tilt, and myopic CNV.",
    url: "https://www.mdpi.com/2075-4418/12/6/1418",
  },
  {
    level: 3,
    title: "Duke Eye Center — OCTA Alzheimer screening",
    source: "Duke Eye Center",
    type: "Alzheimer’s",
    summary: "Clinical news on OCTA retinal biomarkers as early Alzheimer’s risk signals before cognitive symptoms appear.",
    url: "https://dukeeyecenter.duke.edu/news/could-eye-doctor-diagnose-alzheimers-you-have-symptoms",
  },
  {
    level: 3,
    title: "OCTA in Diabetic Retinopathy management",
    source: "Retina Specialist",
    type: "Diabetic Retinopathy",
    summary: "OCTA metrics for DR: FAZ enlargement, capillary non-perfusion, microaneurysm detection, and neovascularization mapping.",
    url: "https://www.retina-specialist.com/article/optical-coherence-tomography-in-the-management-of-diabetic-retinopathy",
  },
  {
    level: 3,
    title: "OCT optic nerve evaluation for glaucoma",
    source: "Glaucoma Today",
    type: "Glaucoma",
    summary: "OCT biomarkers for glaucoma: RNFL thickness, BMO minimal rim width, and ganglion cell complex metrics.",
    url: "https://glaucomatoday.com/articles/2015-mar-apr/evaluating-the-optic-nerve-for-glaucomatous-damage-with-oct",
  },
  {
    level: 3,
    title: "OCT in Age-Related Macular Degeneration",
    source: "AMD Book",
    type: "AMD",
    summary: "OCT/OCTA biomarkers for AMD: drusen characterization, CNV detection (lacy-wheel/sea-fan pattern), fluid biomarkers, and RPE integrity.",
    url: "https://amdbook.org/content/optical-coherence-tomography-age-related-macular-degeneration",
  },
  {
    level: 3,
    title: "Retinal Vein Occlusion — Waterloo Eye",
    source: "Waterloo Eye",
    type: "Hypertensive Retinopathy",
    summary: "RVO features: dilated/tortuous veins, flame hemorrhages, cotton wool spots, and macular edema on OCT.",
    url: "https://www.waterlooeye.ca/diseases/retinal-vein-occlusion",
  },
  {
    level: 3,
    title: "OCTA in accelerated hypertension",
    source: "Cureus",
    type: "Hypertensive Retinopathy",
    summary: "OCTA findings in accelerated hypertension: AV nicking, arterial narrowing, capillary rarefaction, and disc edema.",
    url: "https://www.cureus.com/articles/247792-optical-coherence-tomography-angiography-findings-associated-with-accelerated-hypertension",
  },
  {
    level: 3,
    title: "Managing Pathologic Myopia",
    source: "Review of Ophthalmology",
    type: "Pathologic Myopia",
    summary: "Clinical management of pathologic myopia: OCTA biomarkers for chorioretinal atrophy and posterior staphyloma.",
    url: "https://www.reviewofophthalmology.com/article/how-to-manage-pathologic-myopia",
  },
];

export const pipelineSteps = [
  { label: "Upload", caption: "OCTA + metadata", state: "done" },
  { label: "Quarantine", caption: "Raw encrypted", state: "done" },
  { label: "Consent", caption: "Screening allowed", state: "done" },
  { label: "De-ID", caption: "PHI removed", state: "done" },
  { label: "Quality", caption: "Pass 96", state: "done" },
  { label: "AI analysis", caption: "Mock result ready", state: "active" },
  { label: "Doctor review", caption: "Pending", state: "pending" },
  { label: "Report", caption: "Locked", state: "pending" },
];
