import {
  PDFArray,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFTextField,
  TextAlignment,
} from "pdf-lib";
import { getVisualPageSize, normalizeRotation, pdfRectToNormalizedRect } from "./coordinates";
import type {
  AcroFieldValues,
  AcroFormFieldInfo,
  AcroWidgetPlacement,
  LoadedPdfDocument,
  PdfPageMeta,
} from "./types";

export class PdfLoadError extends Error {
  readonly code: "ENCRYPTED" | "CORRUPT" | "EMPTY";

  constructor(code: "ENCRYPTED" | "CORRUPT" | "EMPTY", message: string) {
    super(message);
    this.name = "PdfLoadError";
    this.code = code;
  }
}

export async function computePdfFingerprint(
  bytes: Uint8Array,
  fileName: string
): Promise<string> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
      const hex = Array.from(new Uint8Array(digest))
        .slice(0, 12)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return `${hex}-${bytes.byteLength}`;
    }
  } catch {
    // Fallback below if crypto.subtle is unavailable
  }
  return `${fileName}-${bytes.byteLength}`;
}

export function cleanFieldLabel(name: string): string {
  // Turn hierarchical PDF names like "topmostSubform[0].Page1[0].f1_01[0]" or "first_name"
  // into a readable label while preserving enough context.
  const segments = name.split(".").filter(Boolean);
  const last = segments[segments.length - 1] ?? name;
  return last
    .replace(/\[\d+\]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim() || name;
}

export async function inspectPdfDocument(
  bytes: Uint8Array,
  fileName: string
): Promise<LoadedPdfDocument> {
  if (!bytes || bytes.byteLength === 0) {
    throw new PdfLoadError("EMPTY", "The selected PDF file is empty.");
  }

  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("encrypt")) {
      throw new PdfLoadError(
        "ENCRYPTED",
        "This PDF is password-protected or encrypted. Please unlock/decrypt it first before filling."
      );
    }
    throw new PdfLoadError(
      "CORRUPT",
      "Could not parse this PDF file. Please check that it is a valid PDF document."
    );
  }

  const pdfPages = pdfDoc.getPages();
  if (pdfPages.length === 0) {
    throw new PdfLoadError("EMPTY", "This PDF has 0 pages.");
  }

  const warnings: string[] = [];

  // Build page metadata + ref lookup maps so widget-to-page mapping works even if /P is omitted
  const pageRefToIndex = new Map<string, number>();
  const annotRefToPageIndex = new Map<string, number>();
  const pages: PdfPageMeta[] = pdfPages.map((page, pageIndex) => {
    pageRefToIndex.set(page.ref.toString(), pageIndex);

    const annots = page.node.Annots();
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i);
        if (ref instanceof PDFRef) {
          annotRefToPageIndex.set(ref.toString(), pageIndex);
        }
      }
    }

    const cropBox = page.getCropBox() ?? page.getMediaBox();
    const rotation = normalizeRotation(page.getRotation().angle);
    const { visualWidth, visualHeight } = getVisualPageSize(
      cropBox.width,
      cropBox.height,
      rotation
    );

    return {
      pageIndex,
      visualWidth,
      visualHeight,
      cropBox: {
        x: cropBox.x,
        y: cropBox.y,
        width: cropBox.width,
        height: cropBox.height,
      },
      rotation,
    };
  });

  const form = pdfDoc.getForm();
  const hasXfa = form.hasXFA();
  if (hasXfa) {
    warnings.push(
      "This PDF contains Adobe XFA data. Standard interactive fields are loaded below, and you can also place Text, Checkmark, Date, and Signature overlays anywhere on the page."
    );
  }

  const rawFields = form.getFields();
  const fields: AcroFormFieldInfo[] = [];
  const initialValues: AcroFieldValues = {};

  for (const field of rawFields) {
    const name = field.getName();
    let type: AcroFormFieldInfo["type"] | null = null;
    let multiline = false;
    let password = false;
    let maxLength: number | undefined;
    let alignment: AcroFormFieldInfo["alignment"] = "left";
    let options: string[] | undefined;
    let isEditable = false;
    let isMultiselect = false;

    if (field instanceof PDFTextField) {
      type = "text";
      multiline = field.isMultiline();
      password = field.isPassword();
      maxLength = field.getMaxLength();
      const align = field.getAlignment();
      if (align === TextAlignment.Center) alignment = "center";
      else if (align === TextAlignment.Right) alignment = "right";
      else alignment = "left";
      initialValues[name] = field.getText() ?? "";
    } else if (field instanceof PDFCheckBox) {
      type = "checkbox";
      initialValues[name] = field.isChecked();
    } else if (field instanceof PDFRadioGroup) {
      type = "radio";
      options = field.getOptions();
      initialValues[name] = field.getSelected() ?? null;
    } else if (field instanceof PDFDropdown) {
      type = "dropdown";
      options = field.getOptions();
      isEditable = field.isEditable();
      isMultiselect = field.isMultiselect();
      const sel = field.getSelected();
      initialValues[name] = isMultiselect ? sel : (sel[0] ?? "");
    } else if (field instanceof PDFOptionList) {
      type = "optionlist";
      options = field.getOptions();
      isMultiselect = field.isMultiselect();
      initialValues[name] = field.getSelected();
    } else {
      // Unsupported field type like PDFButton / PDFSignature placeholder — skip interactive input
      // Users can still place drawn/typed/uploaded signatures via the Signature overlay tool.
      continue;
    }

    const widgets = field.acroField.getWidgets();
    const exportValues =
      field instanceof PDFRadioGroup
        ? field.acroField.getExportValues()
        : undefined;
    const placements: AcroWidgetPlacement[] = [];

    widgets.forEach((widget, widgetIndex) => {
      let pageIndex: number | undefined;

      // Strategy 1: widget.P() page ref
      const pRef = widget.P();
      if (pRef) {
        pageIndex = pageRefToIndex.get(pRef.toString());
      }

      // Strategy 2: lookup widget dict ref in page Annots arrays
      if (pageIndex === undefined) {
        const widgetRef = pdfDoc.context.getObjectRef(widget.dict);
        if (widgetRef) {
          pageIndex = annotRefToPageIndex.get(widgetRef.toString());
        }
      }

      // Strategy 3: fallback to page 0 if single-page PDF
      if (pageIndex === undefined && pages.length === 1) {
        pageIndex = 0;
      }

      if (pageIndex === undefined || !pages[pageIndex]) {
        return;
      }

      const rect = widget.getRectangle();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      const normRect = pdfRectToNormalizedRect(rect, pages[pageIndex]);

      let onValue: string | undefined;
      if (type === "radio") {
        if (exportValues && exportValues[widgetIndex]) {
          onValue = exportValues[widgetIndex].decodeText();
        } else {
          const rawOn = widget.getOnValue();
          if (rawOn instanceof PDFName) {
            onValue = rawOn.decodeText();
          } else if (options && options[widgetIndex] !== undefined) {
            onValue = options[widgetIndex];
          }
        }
      }

      placements.push({
        id: `${name}__w${widgetIndex}`,
        pageIndex,
        rect: normRect,
        onValue,
      });
    });

    if (placements.length === 0) {
      continue;
    }

    // Attempt to inspect fontSize from default appearance (/DA) if available
    let fontSize: number | undefined;
    try {
      const da = field.acroField.getDefaultAppearance();
      if (da) {
        const match = da.match(/(\d+(?:\.\d+)?)\s+Tf/);
        if (match) {
          const parsed = parseFloat(match[1]);
          if (parsed > 0 && parsed <= 72) {
            fontSize = parsed;
          }
        }
      }
    } catch {
      // ignore DA parse errors
    }

    fields.push({
      name,
      type,
      label: cleanFieldLabel(name),
      required: field.isRequired(),
      readOnly: field.isReadOnly(),
      multiline,
      password,
      maxLength,
      fontSize,
      alignment,
      options,
      isEditable,
      isMultiselect,
      widgets: placements,
    });
  }

  // Sort fields top-to-bottom, left-to-right by their first widget so Tab order & Inspector are logical
  fields.sort((a, b) => {
    const wa = a.widgets[0];
    const wb = b.widgets[0];
    if (wa.pageIndex !== wb.pageIndex) return wa.pageIndex - wb.pageIndex;
    const yDiff = wa.rect.y - wb.rect.y;
    if (Math.abs(yDiff) > 0.012) return yDiff;
    return wa.rect.x - wb.rect.x;
  });

  const fingerprint = await computePdfFingerprint(bytes, fileName);

  return {
    fileName,
    fileSize: bytes.byteLength,
    fingerprint,
    pageCount: pages.length,
    pages,
    fields,
    initialValues,
    hasXfa,
    warnings,
  };
}
