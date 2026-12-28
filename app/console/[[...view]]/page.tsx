import type { ViewId } from "@/features/clinical-console/types";

const viewIds: ViewId[] = [
  "dashboard",
  "tasks",
  "demo",
  "cases",
  "patients",
  "analysis",
  "report",
  "insights",
  "performance",
  "governance",
  "settings",
];

// Prebuilt, so changing page does not wait for the server; any other address is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ view: [] as string[] }, ...viewIds.map((view) => ({ view: [view as string] }))];
}

export default function ConsolePage() {
  return null;
}
