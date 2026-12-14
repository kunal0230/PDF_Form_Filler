import fontkit from "@pdf-lib/fontkit";
import {
  degrees,
  LineCapStyle,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFImage,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  rgb,
  StandardFonts,
} from "pdf-lib";
import {
  normalizedRectToPdfDrawBox,
  normalizedRectToVisualPoints,
  visualPointToPdfPoint,
} from "./coordinates";
import {
  FontBytesBundle,
  hexToRgbComponents,
  loadBrowserFontBytes,
  sanitizeTextForFont,
} from "./fonts";
import type {
  AcroFieldValues,
  ExportOptions,
  ExportResult,
  PageOverlay,
  PdfPageMeta,
  TextOverlay,
} from "./types";

export interface InternalExportContext {
  fontBytes?: FontBytesBundle;
}

function dataUrlToBytes(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid image data URL");
  }
  const mime = match[1].toLowerCase();
  const b64 = match[2];
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime, bytes };
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safeMaxWidth = Math.max(maxWidth, fontSize);
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para === "") {
      lines.push("");
      continue;
    }

    const words = para.split(/(\s+)/);
    let currentLine = "";

    for (const token of words) {
      const candidate = currentLine + token;
      const width = font.widthOfTextAtSize(candidate, fontSize);
      if (width <= safeMaxWidth) {
        currentLine = candidate;
      } else if (currentLine.trim() !== "") {
        lines.push(currentLine.trimEnd());
        const trimmed = token.trimStart();
        if (font.widthOfTextAtSize(trimmed, fontSize) <= safeMaxWidth) {
          currentLine = trimmed;
        } else {
          // Break single oversized token (e.g. URL or long ID) across lines
          let chunk = "";
          for (const ch of trimmed) {
            if (
              font.widthOfTextAtSize(chunk + ch, fontSize) <= safeMaxWidth ||
              chunk === ""
            ) {
              chunk += ch;
            } else {
              lines.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        }
      } else {
        // currentLine is empty/whitespace and single token exceeds safeMaxWidth
        let chunk = "";
        for (const ch of token.trimStart()) {
          if (
            font.widthOfTextAtSize(chunk + ch, fontSize) <= safeMaxWidth ||
            chunk === ""
          ) {
            chunk += ch;
          } else {
            lines.push(chunk);
            chunk = ch;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine.length > 0) {
      lines.push(currentLine.trimEnd());
    }
  }

  return lines;
}

export async function exportFilledPdf(
  originalBytes: Uint8Array,
  pagesMeta: PdfPageMeta[],
  acroValues: AcroFieldValues,
  overlays: PageOverlay[],
  options: ExportOptions,
  context?: InternalExportContext,
  deletedFields: string[] = []
): Promise<ExportResult> {
  const warnings: string[] = [];
  const pdfDoc = await PDFDocument.load(originalBytes, {
    ignoreEncryption: false,
    updateMetadata: false,
  });

  pdfDoc.registerFontkit(fontkit);

  const fontBytes = context?.fontBytes ?? (await loadBrowserFontBytes());
  const sansRegular = await pdfDoc.embedFont(fontBytes.regular, {
    subset: options.flatten,
  });
  const sansBold = await pdfDoc.embedFont(fontBytes.bold, {
    subset: options.flatten,
  });

  let serifRegular: PDFFont | null = null;
  let serifBold: PDFFont | null = null;
  let monoRegular: PDFFont | null = null;
  let monoBold: PDFFont | null = null;

  const getOverlayFont = async (overlay: TextOverlay): Promise<PDFFont> => {
    if (overlay.fontFamily === "serif") {
      if (overlay.bold) {
        serifBold ??= await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
        return serifBold;
      }
      serifRegular ??= await pdfDoc.embedFont(StandardFonts.TimesRoman);
      return serifRegular;
    }
    if (overlay.fontFamily === "mono") {
      if (overlay.bold) {
        monoBold ??= await pdfDoc.embedFont(StandardFonts.CourierBold);
        return monoBold;
      }
      monoRegular ??= await pdfDoc.embedFont(StandardFonts.Courier);
      return monoRegular;
    }
    return overlay.bold ? sansBold : sansRegular;
  };

  // 1. Remove deleted AcroForm fields & apply AcroForm values
  const form = pdfDoc.getForm();
  const deletedSet = new Set(deletedFields);
  if (deletedSet.size > 0) {
    for (const field of [...form.getFields()]) {
      const name = field.getName();
      if (!deletedSet.has(name)) continue;
      try {
        form.removeField(field);
      } catch {
        // Fallback if widget lacks /P: clear field value and remove widget refs from pages
        try {
          if (field instanceof PDFTextField) field.setText(undefined);
          else if (field instanceof PDFCheckBox) field.uncheck();
          else if (
            field instanceof PDFRadioGroup ||
            field instanceof PDFDropdown ||
            field instanceof PDFOptionList
          ) {
            field.clear();
          }
          const widgets = field.acroField.getWidgets();
          for (const w of widgets) {
            const wRef = pdfDoc.context.getObjectRef(w.dict);
            if (wRef) {
              for (const p of pdfDoc.getPages()) {
                p.node.removeAnnot(wRef);
              }
            }
          }
        } catch {
          warnings.push(`Could not fully remove field "${name}".`);
        }
      }
    }
  }

  const fields = form.getFields();

  for (const field of fields) {
    const name = field.getName();
    if (!(name in acroValues)) continue;
    const rawVal = acroValues[name];

    try {
      if (field instanceof PDFTextField) {
        let text = typeof rawVal === "string" ? rawVal : rawVal == null ? "" : String(rawVal);
        const sanitized = sanitizeTextForFont(text, sansRegular);
        if (sanitized.replacedCount > 0) {
          warnings.push(
            `Field "${name}" contained ${sanitized.replacedCount} unsupported character(s) replaced with "?".`
          );
        }
        text = sanitized.text;

        const maxLen = field.getMaxLength();
        if (maxLen !== undefined && maxLen > 0 && text.length > maxLen) {
          warnings.push(
            `Field "${name}" exceeded max length (${maxLen}) and was truncated to fit.`
          );
          text = text.slice(0, maxLen);
        }

        field.setText(text || undefined);
      } else if (field instanceof PDFCheckBox) {
        if (Boolean(rawVal)) {
          field.check();
        } else {
          field.uncheck();
        }
      } else if (field instanceof PDFRadioGroup) {
        const opts = field.getOptions();
        if (typeof rawVal === "string" && opts.includes(rawVal)) {
          field.select(rawVal);
        } else {
          field.clear();
        }
      } else if (field instanceof PDFDropdown) {
        if (Array.isArray(rawVal)) {
          if (rawVal.length > 0) field.select(rawVal);
          else field.clear();
        } else if (typeof rawVal === "string" && rawVal !== "") {
          field.select(rawVal);
        } else {
          field.clear();
        }
      } else if (field instanceof PDFOptionList) {
        if (Array.isArray(rawVal) && rawVal.length > 0) {
          field.select(rawVal);
        } else if (typeof rawVal === "string" && rawVal !== "") {
          field.select(rawVal);
        } else {
          field.clear();
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`Could not update field "${name}": ${msg}`);
    }
  }

  // Update appearance streams with Unicode font so text renders reliably everywhere
  if (fields.length > 0) {
    try {
      form.updateFieldAppearances(sansRegular);
    } catch {
      // Fallback per-field appearance update if one exotic field fails
      for (const field of fields) {
        try {
          if (
            field instanceof PDFTextField ||
            field instanceof PDFDropdown ||
            field instanceof PDFOptionList
          ) {
            field.updateAppearances(sansRegular);
          } else if (
            field instanceof PDFCheckBox ||
            field instanceof PDFRadioGroup
          ) {
            field.updateAppearances();
          }
        } catch {
          // Non-fatal: keep existing or partial appearance
        }
      }
      warnings.push(
        "Some legacy form field appearances could not be regenerated; verify the exported PDF visually."
      );
    }

    if (options.flatten) {
      try {
        form.flatten();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Could not flatten all interactive fields: ${msg}`);
      }
    }
  }

  // 2. Render custom overlays (whiteout boxes FIRST so text/marks/signatures sit cleanly on top)
  const pdfPages = pdfDoc.getPages();
  const embeddedImages = new Map<string, PDFImage>();

  const orderedOverlays = [
    ...overlays.filter((o) => o.type === "whiteout"),
    ...overlays.filter((o) => o.type !== "whiteout"),
  ];

  for (const overlay of orderedOverlays) {
    const page = pdfPages[overlay.pageIndex];
    const pageMeta = pagesMeta[overlay.pageIndex];
    if (!page || !pageMeta) continue;

    if (overlay.type === "whiteout") {
      const drawBox = normalizedRectToPdfDrawBox(overlay.rect, pageMeta);
      const { r, g, b } = hexToRgbComponents(overlay.color || "#ffffff");
      page.drawRectangle({
        x: drawBox.x,
        y: drawBox.y,
        width: drawBox.width,
        height: drawBox.height,
        color: rgb(r, g, b),
        rotate: degrees(drawBox.rotateDegrees),
      });
    } else if (overlay.type === "text" || overlay.type === "date") {
      if (!overlay.text.trim() && !overlay.whiteBackground) continue;

      const drawBox = normalizedRectToPdfDrawBox(overlay.rect, pageMeta);
      if (overlay.whiteBackground) {
        page.drawRectangle({
          x: drawBox.x,
          y: drawBox.y,
          width: drawBox.width,
          height: drawBox.height,
          color: rgb(1, 1, 1),
          rotate: degrees(drawBox.rotateDegrees),
        });
      }

      if (!overlay.text) continue;

      const font = await getOverlayFont(overlay);
      const sanitized = sanitizeTextForFont(overlay.text, font);
      if (sanitized.replacedCount > 0) {
        warnings.push(
          `Text overlay on page ${overlay.pageIndex + 1} had ${sanitized.replacedCount} unsupported character(s) replaced with "?".`
        );
      }

      const { vx, vy, vw, vh } = normalizedRectToVisualPoints(
        overlay.rect,
        pageMeta
      );
      const padX = Math.min(4, vw * 0.08);
      const padY = Math.min(3, vh * 0.12);
      const fontSize = Math.max(2, Math.min(72, overlay.fontSize));
      const lineHeight = fontSize * 1.2;
      const lines = wrapTextLines(sanitized.text, font, fontSize, vw - padX * 2);
      const { r, g, b } = hexToRgbComponents(overlay.color);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const vyBaseline = vy + padY + fontSize * 0.85 + i * lineHeight;
        if (i > 0 && vyBaseline > vy + vh + fontSize * 0.25) break;

        let vxStart = vx + padX;
        if (overlay.align === "center") {
          const lineWidth = font.widthOfTextAtSize(line, fontSize);
          vxStart = vx + Math.max(padX, (vw - lineWidth) / 2);
        } else if (overlay.align === "right") {
          const lineWidth = font.widthOfTextAtSize(line, fontSize);
          vxStart = vx + Math.max(padX, vw - padX - lineWidth);
        }

        const pdfPos = visualPointToPdfPoint(vxStart, vyBaseline, pageMeta);
        page.drawText(line, {
          x: pdfPos.x,
          y: pdfPos.y,
          size: fontSize,
          font,
          color: rgb(r, g, b),
          rotate: degrees(pageMeta.rotation),
        });
      }
    } else if (overlay.type === "checkmark" || overlay.type === "cross") {
      if (overlay.checked === false) continue;
      const { vx, vy, vw, vh } = normalizedRectToVisualPoints(
        overlay.rect,
        pageMeta
      );
      const { r, g, b } = hexToRgbComponents(overlay.color);
      const baseStroke = overlay.strokeWidth || 1.8;
      const boxScale = Math.max(0.5, Math.min(3.5, Math.min(vw, vh) / 16));
      const stroke = Math.max(0.8, Math.min(5, baseStroke * boxScale));

      if (overlay.type === "checkmark") {
        // Crisp formal checkmark with classic 1 : 2 arm ratio
        const p1 = visualPointToPdfPoint(vx + vw * 0.16, vy + vh * 0.55, pageMeta);
        const p2 = visualPointToPdfPoint(vx + vw * 0.39, vy + vh * 0.78, pageMeta);
        const p3 = visualPointToPdfPoint(vx + vw * 0.85, vy + vh * 0.22, pageMeta);

        page.drawLine({
          start: p1,
          end: p2,
          thickness: stroke,
          color: rgb(r, g, b),
          lineCap: LineCapStyle.Butt,
        });
        page.drawLine({
          start: p2,
          end: p3,
          thickness: stroke,
          color: rgb(r, g, b),
          lineCap: LineCapStyle.Projecting,
        });
      } else {
        const a1 = visualPointToPdfPoint(vx + vw * 0.22, vy + vh * 0.22, pageMeta);
        const a2 = visualPointToPdfPoint(vx + vw * 0.78, vy + vh * 0.78, pageMeta);
        const b1 = visualPointToPdfPoint(vx + vw * 0.78, vy + vh * 0.22, pageMeta);
        const b2 = visualPointToPdfPoint(vx + vw * 0.22, vy + vh * 0.78, pageMeta);

        page.drawLine({
          start: a1,
          end: a2,
          thickness: stroke,
          color: rgb(r, g, b),
          lineCap: LineCapStyle.Butt,
        });
        page.drawLine({
          start: b1,
          end: b2,
          thickness: stroke,
          color: rgb(r, g, b),
          lineCap: LineCapStyle.Butt,
        });
      }
    } else if (overlay.type === "signature") {
      try {
        let image = embeddedImages.get(overlay.dataUrl);
        if (!image) {
          const { mime, bytes } = dataUrlToBytes(overlay.dataUrl);
          if (mime.includes("jpeg") || mime.includes("jpg")) {
            image = await pdfDoc.embedJpg(bytes);
          } else {
            image = await pdfDoc.embedPng(bytes);
          }
          embeddedImages.set(overlay.dataUrl, image);
        }

        const drawBox = normalizedRectToPdfDrawBox(overlay.rect, pageMeta);
        page.drawImage(image, {
          x: drawBox.x,
          y: drawBox.y,
          width: drawBox.width,
          height: drawBox.height,
          rotate: degrees(drawBox.rotateDegrees),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(
          `Could not embed signature on page ${overlay.pageIndex + 1}: ${msg}`
        );
      }
    }
  }

  const savedBytes = await pdfDoc.save({ useObjectStreams: true });
  return {
    bytes: new Uint8Array(savedBytes),
    warnings,
  };
}
