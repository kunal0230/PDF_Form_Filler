import type { AcroFieldValues, PageOverlay } from "../pdf/types";

export interface FormDataProfile {
  version: 1;
  fileName: string;
  fingerprint: string;
  exportedAt: string;
  acroValues: AcroFieldValues;
  overlays: PageOverlay[];
  deletedFields?: string[];
}

export function serializeFormProfile(
  fileName: string,
  fingerprint: string,
  acroValues: AcroFieldValues,
  overlays: PageOverlay[],
  deletedFields: string[] = []
): string {
  const payload: FormDataProfile = {
    version: 1,
    fileName,
    fingerprint,
    exportedAt: new Date().toISOString(),
    acroValues,
    overlays,
    deletedFields,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseFormProfile(
  jsonText: string
): { profile: FormDataProfile } | { error: string } {
  try {
    const parsed = JSON.parse(jsonText);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      parsed.version !== 1 ||
      typeof parsed.acroValues !== "object" ||
      parsed.acroValues === null ||
      !Array.isArray(parsed.overlays)
    ) {
      return {
        error:
          "Invalid form data file. Expected a PDF Form Filler JSON export (version 1).",
      };
    }

    const sanitizedOverlays: PageOverlay[] = parsed.overlays.filter(
      (o: unknown): o is PageOverlay =>
        typeof o === "object" &&
        o !== null &&
        typeof (o as PageOverlay).id === "string" &&
        typeof (o as PageOverlay).pageIndex === "number" &&
        typeof (o as PageOverlay).rect === "object" &&
        (o as PageOverlay).rect !== null
    );

    return {
      profile: {
        version: 1,
        fileName: typeof parsed.fileName === "string" ? parsed.fileName : "",
        fingerprint: typeof parsed.fingerprint === "string" ? parsed.fingerprint : "",
        exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
        acroValues: parsed.acroValues as AcroFieldValues,
        overlays: sanitizedOverlays,
        deletedFields: Array.isArray(parsed.deletedFields)
          ? parsed.deletedFields.filter((x: unknown): x is string => typeof x === "string")
          : [],
      },
    };
  } catch {
    return { error: "Could not parse JSON file. Ensure it is valid JSON." };
  }
}
