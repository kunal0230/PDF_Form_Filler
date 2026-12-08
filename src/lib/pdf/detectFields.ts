import type { PDFPageProxy } from "pdfjs-dist";
import { pdfRectToNormalizedRect } from "./coordinates";
import type { NormalizedRect, PageOverlay, PdfPageMeta } from "./types";

const DrawOPS = {
  moveTo: 0,
  lineTo: 1,
  curveTo: 2,
  quadraticCurveTo: 3,
  closePath: 4,
} as const;

type Matrix = [number, number, number, number, number, number];

function multiplyMatrices(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: Matrix, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

interface TextBoxItem {
  text: string;
  rect: NormalizedRect;
}

interface RawCandidate {
  kind: "text" | "checkbox";
  rect: NormalizedRect;
  label?: string;
}

function rectIoU(a: NormalizedRect, b: NormalizedRect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const inter = (x2 - x1) * (y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function rectContainsCenter(outer: NormalizedRect, inner: NormalizedRect): boolean {
  const cx = inner.x + inner.width / 2;
  const cy = inner.y + inner.height / 2;
  return (
    cx >= outer.x + 0.002 &&
    cx <= outer.x + outer.width - 0.002 &&
    cy >= outer.y + 0.002 &&
    cy <= outer.y + outer.height - 0.002
  );
}

function cleanLabelText(raw: string): string {
  return raw
    .replace(/[:*_\[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 42);
}

function findNearbyLabel(
  rect: NormalizedRect,
  textItems: TextBoxItem[]
): string | undefined {
  let bestLabel: string | undefined;
  let bestScore = Infinity;

  const rectCy = rect.y + rect.height / 2;

  for (const item of textItems) {
    const cleaned = cleanLabelText(item.text);
    if (!cleaned || cleaned.length < 2) continue;
    // Skip items that are purely numbers or underscores
    if (/^[_\-.\s]+$/.test(item.text)) continue;

    const itemRight = item.rect.x + item.rect.width;
    const itemBottom = item.rect.y + item.rect.height;
    const itemCy = item.rect.y + item.rect.height / 2;

    // 1. Label immediately to the left on the same row
    const sameRow = Math.abs(itemCy - rectCy) <= Math.max(0.018, rect.height * 0.7);
    const leftGap = rect.x - itemRight;
    if (sameRow && leftGap >= -0.005 && leftGap <= 0.16) {
      const score = Math.max(0, leftGap);
      if (score < bestScore) {
        bestScore = score;
        bestLabel = cleaned;
      }
    }

    // 2. Label immediately above aligned horizontally
    const aboveGap = rect.y - itemBottom;
    const horizOverlap =
      Math.min(rect.x + rect.width, itemRight) - Math.max(rect.x, item.rect.x);
    if (
      aboveGap >= -0.004 &&
      aboveGap <= 0.032 &&
      (horizOverlap > -0.02 || Math.abs(item.rect.x - rect.x) < 0.04)
    ) {
      const score = aboveGap + 0.015;
      if (score < bestScore) {
        bestScore = score;
        bestLabel = cleaned;
      }
    }
  }

  return bestLabel;
}

function extractTextItems(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  textContent: { items: any[] },
  pageMeta: PdfPageMeta
): { labelItems: TextBoxItem[]; textFieldCandidates: RawCandidate[] } {
  const labelItems: TextBoxItem[] = [];
  const textFieldCandidates: RawCandidate[] = [];

  for (const rawItem of textContent.items) {
    if (!rawItem || typeof rawItem.str !== "string" || !Array.isArray(rawItem.transform)) {
      continue;
    }
    const str: string = rawItem.str;
    if (!str.trim()) continue;

    const tx = rawItem.transform as number[];
    const x = tx[4] ?? 0;
    const y = tx[5] ?? 0;
    const width = Math.max(2, Number(rawItem.width) || str.length * 5);
    const height = Math.max(
      8,
      Number(rawItem.height) || Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || 11
    );

    const fullNorm = pdfRectToNormalizedRect(
      { x, y: y - height * 0.15, width, height: height * 1.15 },
      pageMeta
    );

    // Detect checkbox Unicode symbols or "[ ]"
    const checkboxMatches = [...str.matchAll(/(?:[\u2610\u25A1\u25A2\u274F\u2750]|\[\s?\])/g)];
    for (const m of checkboxMatches) {
      if (m.index === undefined) continue;
      const startRatio = m.index / Math.max(1, str.length);
      const lenRatio = m[0].length / Math.max(1, str.length);
      const cbW = Math.max(fullNorm.width * lenRatio, 12 / pageMeta.visualWidth);
      const cbH = Math.max(fullNorm.height * 0.9, 12 / pageMeta.visualHeight);
      textFieldCandidates.push({
        kind: "checkbox",
        rect: {
          x: Math.min(1 - cbW, fullNorm.x + fullNorm.width * startRatio),
          y: fullNorm.y,
          width: Math.min(0.04, cbW),
          height: Math.min(0.04, cbH),
        },
      });
    }

    // Detect underscore or dot fill lines like "_______" or "........"
    const fillMatches = [...str.matchAll(/(?:_{3,}|\.{5,})/g)];
    if (fillMatches.length > 0) {
      for (const m of fillMatches) {
        if (m.index === undefined) continue;
        const startRatio = m.index / Math.max(1, str.length);
        const lenRatio = m[0].length / Math.max(1, str.length);
        const boxW = Math.max(0.05, fullNorm.width * lenRatio);
        const boxH = Math.max(fullNorm.height * 1.4, 18 / pageMeta.visualHeight);
        textFieldCandidates.push({
          kind: "text",
          rect: {
            x: Math.min(1 - boxW, fullNorm.x + fullNorm.width * startRatio),
            y: Math.max(0, fullNorm.y - boxH * 0.2),
            width: boxW,
            height: boxH,
          },
        });
      }
      // Also preserve any non-underscore text portion as a label with its own bounding sub-rect
      const nonFillMatches = [...str.matchAll(/[^_.]+/g)];
      for (const nm of nonFillMatches) {
        const piece = nm[0].trim();
        if (piece.length < 2 || nm.index === undefined) continue;
        const startRatio = nm.index / Math.max(1, str.length);
        const lenRatio = nm[0].length / Math.max(1, str.length);
        labelItems.push({
          text: piece,
          rect: {
            ...fullNorm,
            x: fullNorm.x + fullNorm.width * startRatio,
            width: Math.max(0.01, fullNorm.width * lenRatio),
          },
        });
      }
    } else {
      labelItems.push({
        text: str,
        rect: fullNorm,
      });
    }
  }

  return { labelItems, textFieldCandidates };
}

function extractVectorCandidates(
  opList: { fnArray: number[]; argsArray: unknown[] },
  OPS: Record<string, number>,
  pageMeta: PdfPageMeta
): RawCandidate[] {
  const candidates: RawCandidate[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];

  const isStrokeOrFillRectOp = (subOp: number) =>
    subOp === OPS.stroke ||
    subOp === OPS.closeStroke ||
    subOp === OPS.fillStroke ||
    subOp === OPS.eoFillStroke ||
    subOp === OPS.closeFillStroke ||
    subOp === OPS.closeEOFillStroke ||
    subOp === OPS.fill ||
    subOp === OPS.eoFill;

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      stack.push([...ctm] as Matrix);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = multiplyMatrices(ctm, args as Matrix);
    } else if (fn === OPS.constructPath && Array.isArray(args)) {
      const subOp = args[0] as number;
      if (!isStrokeOrFillRectOp(subOp)) continue;

      const dataContainer = args[1] as ArrayLike<Float32Array | number[]> | undefined;
      const pathData = dataContainer?.[0];
      if (!pathData || pathData.length === 0) continue;

      // Split into subpaths on moveTo
      type Pt = { x: number; y: number };
      const subpaths: Array<{ points: Pt[]; closed: boolean }> = [];
      let current: { points: Pt[]; closed: boolean } | null = null;

      for (let p = 0; p < pathData.length; ) {
        const cmd = pathData[p++];
        if (cmd === DrawOPS.moveTo) {
          if (current && current.points.length > 0) subpaths.push(current);
          const pt = applyMatrix(ctm, pathData[p++], pathData[p++]);
          current = { points: [pt], closed: false };
        } else if (cmd === DrawOPS.lineTo) {
          const pt = applyMatrix(ctm, pathData[p++], pathData[p++]);
          if (!current) current = { points: [], closed: false };
          current.points.push(pt);
        } else if (cmd === DrawOPS.curveTo) {
          p += 4;
          const pt = applyMatrix(ctm, pathData[p++], pathData[p++]);
          if (!current) current = { points: [], closed: false };
          current.points.push(pt);
        } else if (cmd === DrawOPS.quadraticCurveTo) {
          p += 2;
          const pt = applyMatrix(ctm, pathData[p++], pathData[p++]);
          if (!current) current = { points: [], closed: false };
          current.points.push(pt);
        } else if (cmd === DrawOPS.closePath) {
          if (current) current.closed = true;
        } else {
          break;
        }
      }
      if (current && current.points.length > 0) subpaths.push(current);

      for (const sp of subpaths) {
        const pts = sp.points;
        if (pts.length < 2) continue;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const pt of pts) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const w = maxX - minX;
        const h = maxY - minY;

        // Case 1: Horizontal fill line (2 points on roughly same Y, wide enough)
        if (pts.length === 2 && h <= 2 && w >= 40 && w <= pageMeta.cropBox.width * 0.92) {
          const lineBoxH = 18;
          const norm = pdfRectToNormalizedRect(
            { x: minX, y: minY + 1, width: w, height: lineBoxH },
            pageMeta
          );
          candidates.push({ kind: "text", rect: norm });
          continue;
        }

        // Case 2: Axis-aligned rectangle (4-5 vertices, closed or nearly closed)
        if (pts.length >= 4 && pts.length <= 6) {
          // Skip full-page outer frames
          if (
            w > pageMeta.cropBox.width * 0.88 &&
            h > pageMeta.cropBox.height * 0.88
          ) {
            continue;
          }

          // Small square -> checkbox
          if (w >= 8 && w <= 24 && h >= 8 && h <= 24 && Math.abs(w - h) <= 5) {
            const norm = pdfRectToNormalizedRect(
              { x: minX, y: minY, width: w, height: h },
              pageMeta
            );
            candidates.push({ kind: "checkbox", rect: norm });
            continue;
          }

          // Rectangular input box
          if (w >= 36 && h >= 12 && h <= 165) {
            const norm = pdfRectToNormalizedRect(
              { x: minX, y: minY, width: w, height: h },
              pageMeta
            );
            candidates.push({ kind: "text", rect: norm });
          }
        }
      }
    }
  }

  return candidates;
}

/**
 * Fallback detector for scanned / image-only PDFs: renders the page onto an
 * offscreen canvas at scale 1 and finds dark horizontal fill lines and rectangles.
 */
async function detectScannedPageCandidates(
  page: PDFPageProxy
): Promise<RawCandidate[]> {
  if (typeof document === "undefined") return [];
  const viewport = page.getViewport({ scale: 1 });
  const w = Math.round(viewport.width);
  const h = Math.round(viewport.height);
  if (w < 50 || h < 50) return [];

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  const img = ctx.getImageData(0, 0, w, h).data;

  const isDark = (px: number, py: number) => {
    const idx = (py * w + px) * 4;
    const luma = img[idx] * 0.299 + img[idx + 1] * 0.587 + img[idx + 2] * 0.114;
    return luma < 155;
  };

  // Scan every 2nd row for horizontal line segments >= 45px
  const candidates: RawCandidate[] = [];
  for (let y = 16; y < h - 16; y += 2) {
    let runStart = -1;
    for (let x = 8; x < w - 8; x++) {
      if (isDark(x, y)) {
        if (runStart === -1) runStart = x;
      } else {
        if (runStart !== -1 && x - runStart >= 48 && x - runStart <= w * 0.85) {
          // Verify above the line is mostly blank paper (not a solid black banner)
          let darkAbove = 0;
          const midX = Math.floor((runStart + x) / 2);
          for (let dy = 4; dy <= 14; dy += 2) {
            if (isDark(midX, y - dy)) darkAbove++;
          }
          if (darkAbove <= 1) {
            const boxH = 18;
            candidates.push({
              kind: "text",
              rect: {
                x: runStart / w,
                y: Math.max(0, (y - boxH) / h),
                width: (x - runStart) / w,
                height: boxH / h,
              },
            });
          }
        }
        runStart = -1;
      }
    }
  }

  return candidates;
}

export async function detectFieldsOnPage(
  page: PDFPageProxy,
  pageMeta: PdfPageMeta,
  existingRects: NormalizedRect[],
  OPS: Record<string, number>
): Promise<PageOverlay[]> {
  const [textContent, opList] = await Promise.all([
    page.getTextContent(),
    page.getOperatorList(),
  ]);

  const { labelItems, textFieldCandidates } = extractTextItems(
    textContent,
    pageMeta
  );
  const vectorCandidates = extractVectorCandidates(opList, OPS, pageMeta);

  let rawCandidates = [...textFieldCandidates, ...vectorCandidates];

  // If flat page has almost no text or vectors, try scanned pixel fallback
  if (rawCandidates.length === 0 && labelItems.length <= 4) {
    const scanned = await detectScannedPageCandidates(page);
    rawCandidates = [...rawCandidates, ...scanned];
  }

  // Filter out candidates overlapping printed text (other than underscores) or existing fields
  const filtered: RawCandidate[] = [];
  for (const cand of rawCandidates) {
    if (cand.kind === "text") {
      const hasPrintedTextInside = labelItems.some((lbl) =>
        rectContainsCenter(cand.rect, lbl.rect)
      );
      if (hasPrintedTextInside) continue;
    }

    const overlapsExisting = existingRects.some(
      (ex) => rectIoU(ex, cand.rect) > 0.25
    );
    if (overlapsExisting) continue;

    // Deduplicate against already accepted candidates (prefer checkboxes over enclosing boxes, etc.)
    const dupIndex = filtered.findIndex(
      (accepted) =>
        accepted.kind === cand.kind && rectIoU(accepted.rect, cand.rect) > 0.35
    );
    if (dupIndex !== -1) continue;

    // Also skip overlapping horizontal lines stacked within 6pt vertically
    const nearLine = filtered.some(
      (accepted) =>
        accepted.kind === "text" &&
        cand.kind === "text" &&
        Math.abs(accepted.rect.y - cand.rect.y) < 0.012 &&
        Math.min(
          accepted.rect.x + accepted.rect.width,
          cand.rect.x + cand.rect.width
        ) -
          Math.max(accepted.rect.x, cand.rect.x) >
          0.03
    );
    if (nearLine) continue;

    const label = findNearbyLabel(cand.rect, labelItems);
    filtered.push({ ...cand, label });
  }

  // Sort top-to-bottom, left-to-right
  filtered.sort((a, b) => {
    const dy = a.rect.y - b.rect.y;
    if (Math.abs(dy) > 0.012) return dy;
    return a.rect.x - b.rect.x;
  });

  // Cap per page at 60 to prevent accidental clutter on dense tables
  const capped = filtered.slice(0, 60);

  return capped.map((cand, idx) => {
    const id = `det-${pageMeta.pageIndex}-${Date.now()}-${idx}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;

    if (cand.kind === "checkbox") {
      return {
        id,
        type: "checkmark",
        pageIndex: pageMeta.pageIndex,
        rect: cand.rect,
        color: "#0f172a",
        strokeWidth: 1.8,
        checked: false,
        autoDetected: true,
        label: cand.label ?? "Detected checkbox",
      };
    }

    const isDateLabel =
      cand.label !== undefined && /\bdate\b/i.test(cand.label);
    const fontSize = Math.max(
      5,
      Math.min(
        12,
        Math.round(cand.rect.height * pageMeta.visualHeight * 0.56)
      )
    );

    return {
      id,
      type: isDateLabel ? "date" : "text",
      pageIndex: pageMeta.pageIndex,
      rect: cand.rect,
      text: "",
      placeholder: cand.label ? cand.label : "Click to type",
      autoDetected: true,
      fontSize,
      fontFamily: "sans",
      bold: false,
      color: "#0f172a",
      align: "left",
      whiteBackground: false,
    };
  });
}
