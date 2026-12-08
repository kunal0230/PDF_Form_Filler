import type {
  AcroFieldValues,
  AcroFormFieldInfo,
  PageOverlay,
  ValidationIssue,
} from "./types";

export function isAcroFieldFilled(
  field: AcroFormFieldInfo,
  values: AcroFieldValues
): boolean {
  const val = values[field.name];
  if (field.type === "checkbox") {
    return val === true;
  }
  if (field.type === "radio") {
    return typeof val === "string" && val.trim().length > 0;
  }
  if (field.type === "dropdown" || field.type === "optionlist") {
    if (Array.isArray(val)) return val.length > 0;
    return typeof val === "string" && val.trim().length > 0;
  }
  return typeof val === "string" && val.trim().length > 0;
}

export function validateFormBeforeExport(
  fields: AcroFormFieldInfo[],
  values: AcroFieldValues,
  overlays: PageOverlay[],
  deletedFields: string[] = []
): ValidationIssue[] {
  const deletedSet = new Set(deletedFields);
  const issues: ValidationIssue[] = [];

  for (const field of fields) {
    if (deletedSet.has(field.name)) continue;
    const firstPage = field.widgets[0]?.pageIndex ?? 0;
    const val = values[field.name];

    if (field.required && !field.readOnly && !isAcroFieldFilled(field, values)) {
      issues.push({
        id: `req-${field.name}`,
        severity: "error",
        fieldName: field.name,
        pageIndex: firstPage,
        message: `Required field "${field.label}" is empty.`,
      });
    }

    if (field.type === "text" && typeof val === "string") {
      if (field.maxLength !== undefined && field.maxLength > 0 && val.length > field.maxLength) {
        issues.push({
          id: `maxlen-${field.name}`,
          severity: "warning",
          fieldName: field.name,
          pageIndex: firstPage,
          message: `"${field.label}" exceeds max length (${val.length}/${field.maxLength} chars) and will be truncated.`,
        });
      }

      // Check for potential email/date typos if field label clearly expects one
      const lowerLabel = field.label.toLowerCase();
      if (
        lowerLabel.includes("email") &&
        val.trim().length > 0 &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim())
      ) {
        issues.push({
          id: `email-${field.name}`,
          severity: "warning",
          fieldName: field.name,
          pageIndex: firstPage,
          message: `"${field.label}" does not look like a valid email address.`,
        });
      }
    }
  }

  for (const overlay of overlays) {
    if (
      (overlay.type === "text" || overlay.type === "date") &&
      !overlay.text.trim() &&
      !overlay.whiteBackground &&
      !overlay.placeholder
    ) {
      issues.push({
        id: `empty-overlay-${overlay.id}`,
        severity: "warning",
        pageIndex: overlay.pageIndex,
        message: `Empty ${overlay.type === "date" ? "date" : "text"} box on Page ${overlay.pageIndex + 1}.`,
      });
    }
  }

  return issues;
}
