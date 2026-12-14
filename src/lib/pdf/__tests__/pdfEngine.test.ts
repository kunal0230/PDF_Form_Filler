import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { degrees, PDFDocument } from "pdf-lib";
import {
  getVisualPageSize,
  normalizedRectToPdfDrawBox,
  pdfPointToVisualPoint,
  pdfRectToNormalizedRect,
  visualPointToPdfPoint,
} from "../coordinates";
import { detectFieldsOnPage } from "../detectFields";
import { exportFilledPdf } from "../export";
import { computeDragSnap, computeResizeSnap } from "../snapGuides";
import { inspectPdfDocument, PdfLoadError } from "../load";
import { generateSampleInteractiveForm } from "../samplePdf";
import { validateFormBeforeExport } from "../validation";
import {
  createInitialHistory,
  pushSnapshot,
  redoSnapshot,
  undoSnapshot,
} from "../../storage/history";
import { parseFormProfile, serializeFormProfile } from "../../storage/jsonProfile";
import type { PageOverlay, PdfPageMeta } from "../types";

const FONT_BUNDLE = {
  regular: new Uint8Array(
    fs.readFileSync(
      path.resolve(process.cwd(), "public/fonts/LiberationSans-Regular.ttf")
    )
  ),
  bold: new Uint8Array(
    fs.readFileSync(
      path.resolve(process.cwd(), "public/fonts/LiberationSans-Bold.ttf")
    )
  ),
};

// Valid 2x2 opaque PNG data URL for signature tests
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACCKAoFFnQ92AAAAAElFTkSuQmCC";

describe("PDF Coordinate & Rotation Math", () => {
  const rotations: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];

  for (const rot of rotations) {
    it(`round-trips points and boxes accurately for rotation ${rot}° with non-zero CropBox`, () => {
      const cropBox = { x: 40, y: 60, width: 500, height: 700 };
      const { visualWidth, visualHeight } = getVisualPageSize(
        cropBox.width,
        cropBox.height,
        rot
      );
      const pageMeta: PdfPageMeta = {
        pageIndex: 0,
        visualWidth,
        visualHeight,
        cropBox,
        rotation: rot,
      };

      const testVisualPts = [
        { vx: 0, vy: 0 },
        { vx: visualWidth, vy: 0 },
        { vx: 0, vy: visualHeight },
        { vx: 125.5, vy: 240.25 },
      ];

      for (const pt of testVisualPts) {
        const pdfPt = visualPointToPdfPoint(pt.vx, pt.vy, pageMeta);
        const back = pdfPointToVisualPoint(pdfPt.x, pdfPt.y, pageMeta);
        expect(back.vx).toBeCloseTo(pt.vx, 6);
        expect(back.vy).toBeCloseTo(pt.vy, 6);
      }

      const samplePdfRect = { x: 100, y: 150, width: 120, height: 30 };
      const norm = pdfRectToNormalizedRect(samplePdfRect, pageMeta);
      expect(norm.x).toBeGreaterThanOrEqual(0);
      expect(norm.y).toBeGreaterThanOrEqual(0);
      expect(norm.width).toBeGreaterThan(0);
      expect(norm.height).toBeGreaterThan(0);

      const drawBox = normalizedRectToPdfDrawBox(norm, pageMeta);
      expect(drawBox.rotateDegrees).toBe(rot);
      expect(drawBox.width).toBeGreaterThan(0);
      expect(drawBox.height).toBeGreaterThan(0);
    });
  }

  it("matches pdfjs-dist PageViewport coordinate mapping across all 4 rotations", async () => {
    const pdfDoc = await PDFDocument.create();
    const rotations: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];

    for (const rot of rotations) {
      const page = pdfDoc.addPage([600, 800]);
      page.setCropBox(40, 60, 500, 700);
      page.setRotation(degrees(rot));
      const form = pdfDoc.getForm();
      const tf = form.createTextField(`field_${rot}`);
      tf.addToPage(page, { x: 120, y: 200, width: 180, height: 40, borderWidth: 0 });
    }

    const bytes = new Uint8Array(await pdfDoc.save());
    const loaded = await inspectPdfDocument(bytes, "rotated-test.pdf");

    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
    const proxy = await loadingTask.promise;

    for (let i = 0; i < rotations.length; i++) {
      const page = await proxy.getPage(i + 1);
      const viewport = page.getViewport({ scale: 1 });
      const [vx1, vy1] = viewport.convertToViewportPoint(120, 200);
      const [vx2, vy2] = viewport.convertToViewportPoint(120 + 180, 200 + 40);
      const expectedLeft = Math.min(vx1, vx2) / viewport.width;
      const expectedTop = Math.min(vy1, vy2) / viewport.height;
      const expectedWidth = Math.abs(vx2 - vx1) / viewport.width;
      const expectedHeight = Math.abs(vy2 - vy1) / viewport.height;

      const field = loaded.fields.find((f) => f.name === `field_${rotations[i]}`);
      expect(field).toBeDefined();
      const rect = field!.widgets[0].rect;

      expect(rect.x).toBeCloseTo(expectedLeft, 3);
      expect(rect.y).toBeCloseTo(expectedTop, 3);
      expect(rect.width).toBeCloseTo(expectedWidth, 3);
      expect(rect.height).toBeCloseTo(expectedHeight, 3);
    }

    await loadingTask.destroy();
  });
});

describe("AcroForm Inspection, Filling, Unicode & Flattening", () => {
  it("inspects sample interactive form and round-trips values in editable mode", async () => {
    const sampleBytes = await generateSampleInteractiveForm();
    const loaded = await inspectPdfDocument(sampleBytes, "sample.pdf");

    expect(loaded.pageCount).toBe(2);
    expect(loaded.fields.length).toBe(11);
    expect(loaded.hasXfa).toBe(false);

    const radio = loaded.fields.find((f) => f.name === "Tax_Classification");
    expect(radio?.type).toBe("radio");
    expect(radio?.widgets.length).toBe(5);
    expect(radio?.widgets.map((w) => w.onValue)).toEqual([
      "Individual",
      "C_Corp",
      "S_Corp",
      "LLC",
      "Nonprofit",
    ]);

    const updatedValues = {
      ...loaded.initialValues,
      Full_Legal_Name: "José García — “Alpha” €100",
      Tax_ID_Number: "123-45-6789-EXTRA", // exceeds maxLength 11 -> should safely truncate with warning!
      Email_Address: "jose@example.com",
      Country: "Canada",
      Tax_Classification: "LLC",
      Certify_US_Person: true,
      Consent_Electronic_Delivery: false,
      Additional_Notes: "Line 1\nLine 2 with accents: café résumé",
      Signatory_Printed_Name: "José García",
      Signature_Date: "2026-12-08",
    };

    const overlays: PageOverlay[] = [
      {
        id: "ov-text",
        type: "text",
        pageIndex: 0,
        rect: { x: 0.1, y: 0.88, width: 0.3, height: 0.05 },
        text: "Reviewed & Verified",
        fontSize: 11,
        fontFamily: "sans",
        bold: true,
        color: "#1e3a8a",
        align: "left",
        whiteBackground: true,
      },
      {
        id: "ov-check",
        type: "checkmark",
        pageIndex: 0,
        rect: { x: 0.5, y: 0.88, width: 0.03, height: 0.03 },
        color: "#15803d",
        strokeWidth: 2,
      },
      {
        id: "ov-sig",
        type: "signature",
        pageIndex: 1,
        rect: { x: 0.1, y: 0.3, width: 0.25, height: 0.08 },
        dataUrl: TINY_PNG_DATA_URL,
        label: "Test Sig",
      },
    ];

    const editableResult = await exportFilledPdf(
      sampleBytes,
      loaded.pages,
      updatedValues,
      overlays,
      { flatten: false, fileName: "out-editable.pdf" },
      { fontBytes: FONT_BUNDLE }
    );

    expect(editableResult.bytes.byteLength).toBeGreaterThan(1000);
    expect(
      editableResult.warnings.some((w) => w.includes("exceeded max length"))
    ).toBe(true);

    // Re-inspect exported editable PDF to confirm persistence
    const reinspected = await inspectPdfDocument(
      editableResult.bytes,
      "out-editable.pdf"
    );
    expect(reinspected.initialValues["Full_Legal_Name"]).toBe(
      "José García — “Alpha” €100"
    );
    expect(reinspected.initialValues["Tax_ID_Number"]).toBe("123-45-6789");
    expect(reinspected.initialValues["Country"]).toBe("Canada");
    expect(reinspected.initialValues["Tax_Classification"]).toBe("LLC");
    expect(reinspected.initialValues["Certify_US_Person"]).toBe(true);
    expect(reinspected.initialValues["Consent_Electronic_Delivery"]).toBe(false);

    // Export flattened PDF and confirm no interactive fields remain
    const flatResult = await exportFilledPdf(
      sampleBytes,
      loaded.pages,
      updatedValues,
      overlays,
      { flatten: true, fileName: "out-flat.pdf" },
      { fontBytes: FONT_BUNDLE }
    );

    const flatReinspected = await inspectPdfDocument(
      flatResult.bytes,
      "out-flat.pdf"
    );
    expect(flatReinspected.fields.length).toBe(0);
  });

  it("exports whiteout erase boxes on flat PDFs with no AcroForm fields and deletes AcroForm fields when requested", async () => {
    // 1. Flat PDF with zero AcroForm fields
    const flatPdf = await PDFDocument.create();
    const page = flatPdf.addPage([612, 792]);
    page.drawText("Old printed text to erase", { x: 72, y: 700, size: 14 });
    const flatBytes = new Uint8Array(await flatPdf.save());
    const loadedFlat = await inspectPdfDocument(flatBytes, "flat.pdf");
    expect(loadedFlat.fields.length).toBe(0);

    const flatOverlays: PageOverlay[] = [
      {
        id: "wo-1",
        type: "whiteout",
        pageIndex: 0,
        rect: { x: 0.1, y: 0.08, width: 0.4, height: 0.05 },
        color: "#ffffff",
      },
      {
        id: "txt-over",
        type: "text",
        pageIndex: 0,
        rect: { x: 0.1, y: 0.08, width: 0.12, height: 0.02 },
        text: "LONG_UNBROKEN_TRACKING_ID_1234567890",
        fontSize: 4.5,
        fontFamily: "sans",
        bold: false,
        color: "#0f172a",
        align: "left",
        whiteBackground: false,
      },
    ];

    const flatExport = await exportFilledPdf(
      flatBytes,
      loadedFlat.pages,
      {},
      flatOverlays,
      { flatten: true, fileName: "flat-erased.pdf" },
      { fontBytes: FONT_BUNDLE }
    );
    expect(flatExport.bytes.byteLength).toBeGreaterThan(500);

    // 2. Interactive PDF with deleted AcroForm field
    const sampleBytes = await generateSampleInteractiveForm();
    const loadedSample = await inspectPdfDocument(sampleBytes, "sample.pdf");
    const issuesAfterDelete = validateFormBeforeExport(
      loadedSample.fields,
      loadedSample.initialValues,
      [],
      ["Full_Legal_Name"]
    );
    expect(
      issuesAfterDelete.some((i) => i.fieldName === "Full_Legal_Name")
    ).toBe(false);

    const deletedExport = await exportFilledPdf(
      sampleBytes,
      loadedSample.pages,
      loadedSample.initialValues,
      [],
      { flatten: false, fileName: "deleted-field.pdf" },
      { fontBytes: FONT_BUNDLE },
      ["Full_Legal_Name"]
    );
    const reinspected = await inspectPdfDocument(
      deletedExport.bytes,
      "deleted-field.pdf"
    );
    expect(
      reinspected.fields.some((f) => f.name === "Full_Legal_Name")
    ).toBe(false);
    expect(reinspected.fields.length).toBe(loadedSample.fields.length - 1);
  });

  it("auto-detects flat lines, input boxes, checkboxes, and underscore runs on PDFs without AcroForm fields", async () => {
    const flatPdf = await PDFDocument.create();
    const page = flatPdf.addPage([612, 792]);

    // 1. Label + horizontal fill line
    page.drawText("Full Name:", { x: 50, y: 700, size: 11 });
    page.drawLine({
      start: { x: 130, y: 698 },
      end: { x: 350, y: 698 },
      thickness: 1,
    });

    // 2. Label + rectangular Date input box
    page.drawText("Date:", { x: 50, y: 650, size: 11 });
    page.drawRectangle({
      x: 130,
      y: 642,
      width: 150,
      height: 22,
      borderWidth: 1,
    });

    // 3. Square checkbox + label
    page.drawRectangle({
      x: 50,
      y: 600,
      width: 14,
      height: 14,
      borderWidth: 1,
    });
    page.drawText("Agree to terms", { x: 72, y: 603, size: 11 });

    // 4. Underscore placeholder text
    page.drawText("Email: _______________", { x: 50, y: 550, size: 11 });

    const bytes = new Uint8Array(await flatPdf.save());
    const loaded = await inspectPdfDocument(bytes, "flat-form.pdf");
    expect(loaded.fields.length).toBe(0);

    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
    const proxy = await loadingTask.promise;
    const pdfjsPage = await proxy.getPage(1);

    const detected = await detectFieldsOnPage(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pdfjsPage as any,
      loaded.pages[0],
      [],
      pdfjsLib.OPS as unknown as Record<string, number>
    );
    await loadingTask.destroy();

    expect(detected.length).toBeGreaterThanOrEqual(4);
    expect(detected.some((d) => d.type === "text" && d.placeholder?.includes("Full Name"))).toBe(true);
    expect(detected.some((d) => d.type === "date" && d.placeholder?.includes("Date"))).toBe(true);
    expect(detected.some((d) => d.type === "checkmark" && d.checked === false)).toBe(true);
    expect(detected.some((d) => d.type === "text" && d.placeholder?.includes("Email"))).toBe(true);
  });

  it("handles unsupported emoji characters gracefully without throwing", async () => {
    const sampleBytes = await generateSampleInteractiveForm();
    const loaded = await inspectPdfDocument(sampleBytes, "sample.pdf");

    const result = await exportFilledPdf(
      sampleBytes,
      loaded.pages,
      {
        ...loaded.initialValues,
        Full_Legal_Name: "Alex 😀🎉",
      },
      [],
      { flatten: true, fileName: "emoji.pdf" },
      { fontBytes: FONT_BUNDLE }
    );

    expect(result.bytes.byteLength).toBeGreaterThan(0);
    expect(result.warnings.some((w) => w.includes("unsupported character"))).toBe(
      true
    );
  });

  it("rejects empty or corrupt PDFs with typed PdfLoadError", async () => {
    await expect(
      inspectPdfDocument(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(PdfLoadError);

    await expect(
      inspectPdfDocument(new Uint8Array([1, 2, 3, 4]), "bad.pdf")
    ).rejects.toThrow(PdfLoadError);
  });
});

describe("Validation, Undo/Redo History & JSON Profiles", () => {
  it("flags missing required fields, maxLength overflows, and invalid emails", async () => {
    const sampleBytes = await generateSampleInteractiveForm();
    const loaded = await inspectPdfDocument(sampleBytes, "sample.pdf");

    const issues = validateFormBeforeExport(
      loaded.fields,
      {
        ...loaded.initialValues,
        Email_Address: "not-an-email",
        Tax_ID_Number: "1234567890123",
      },
      []
    );

    expect(issues.some((i) => i.severity === "error" && i.fieldName === "Full_Legal_Name")).toBe(true);
    expect(issues.some((i) => i.severity === "warning" && i.fieldName === "Email_Address")).toBe(true);
    expect(issues.some((i) => i.severity === "warning" && i.fieldName === "Tax_ID_Number")).toBe(true);
  });

  it("supports undo and redo snapshots accurately", () => {
    let h = createInitialHistory({ acroValues: { a: "" }, overlays: [] });
    h = pushSnapshot(h, { acroValues: { a: "one" }, overlays: [] });
    h = pushSnapshot(h, { acroValues: { a: "two" }, overlays: [] });

    expect(h.present.acroValues.a).toBe("two");
    h = undoSnapshot(h);
    expect(h.present.acroValues.a).toBe("one");
    h = undoSnapshot(h);
    expect(h.present.acroValues.a).toBe("");
    h = redoSnapshot(h);
    expect(h.present.acroValues.a).toBe("one");
  });

  it("serializes and validates JSON data profiles safely", () => {
    const json = serializeFormProfile(
      "test.pdf",
      "fp-123",
      { Name: "Alice", Agree: true },
      []
    );
    const parsed = parseFormProfile(json);
    expect("profile" in parsed).toBe(true);
    if ("profile" in parsed) {
      expect(parsed.profile.acroValues.Name).toBe("Alice");
      expect(parsed.profile.acroValues.Agree).toBe(true);
    }

    const bad = parseFormProfile('{"version": 99}');
    expect("error" in bad).toBe(true);
  });

  it("snaps dragging and resizing overlays to sibling edges and page center with guide lines", () => {
    const target = { x: 0.2, y: 0.3, width: 0.25, height: 0.05 };

    // Drag slightly offset from target's left edge and top edge -> should snap to both!
    const dragResult = computeDragSnap(
      { x: 0.204, y: 0.303, width: 0.15, height: 0.02 },
      [target],
      612,
      792
    );
    expect(dragResult.rect.x).toBeCloseTo(0.2, 5);
    expect(dragResult.rect.y).toBeCloseTo(0.3, 5);
    expect(dragResult.guides.some((g) => g.orientation === "vertical" && g.pos === 0.2)).toBe(true);
    expect(dragResult.guides.some((g) => g.orientation === "horizontal" && g.pos === 0.3)).toBe(true);

    // Center-to-center snap when centers are closest
    const centerToCenter = computeDragSnap(
      { x: 0.204, y: 0.303, width: 0.15, height: 0.04 },
      [target],
      612,
      792
    );
    expect(centerToCenter.rect.y + centerToCenter.rect.height / 2).toBeCloseTo(0.325, 5);

    // Drag near page horizontal center (0.5)
    const centerResult = computeDragSnap(
      { x: 0.402, y: 0.1, width: 0.2, height: 0.04 },
      [],
      612,
      792
    );
    expect(centerResult.rect.x + centerResult.rect.width / 2).toBeCloseTo(0.5, 5);
    expect(centerResult.guides.some((g) => g.kind === "page-center" && g.orientation === "vertical")).toBe(true);

    // Alt bypass disables snapping
    const bypassed = computeDragSnap(
      { x: 0.204, y: 0.303, width: 0.15, height: 0.04 },
      [target],
      612,
      792,
      true
    );
    expect(bypassed.rect.x).toBe(0.204);
    expect(bypassed.guides.length).toBe(0);

    // Resize snaps right edge to target's right edge (0.45)
    const resizeResult = computeResizeSnap(
      { x: 0.2, y: 0.3, width: 0.246, height: 0.05 },
      [target],
      612,
      792
    );
    expect(resizeResult.rect.x + resizeResult.rect.width).toBeCloseTo(0.45, 5);
    expect(resizeResult.guides.some((g) => g.orientation === "vertical")).toBe(true);
  });
});
