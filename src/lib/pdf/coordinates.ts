import type { NormalizedRect, PdfPageMeta } from "./types";

export function normalizeRotation(deg: number): 0 | 90 | 180 | 270 {
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  if (normalized === 90) return 90;
  if (normalized === 180) return 180;
  if (normalized === 270) return 270;
  return 0;
}

export function getVisualPageSize(
  cropWidth: number,
  cropHeight: number,
  rotation: 0 | 90 | 180 | 270
): { visualWidth: number; visualHeight: number } {
  if (rotation === 90 || rotation === 270) {
    return { visualWidth: cropHeight, visualHeight: cropWidth };
  }
  return { visualWidth: cropWidth, visualHeight: cropHeight };
}

/**
 * Converts a point in PDF user space (unrotated, origin at PDF (0,0), +y up)
 * to visual page coordinates in PDF points (top-left of CropBox, +y down).
 */
export function pdfPointToVisualPoint(
  pdfX: number,
  pdfY: number,
  pageMeta: PdfPageMeta
): { vx: number; vy: number } {
  const { x: cropX, y: cropY, width: cropW, height: cropH } = pageMeta.cropBox;
  const relX = pdfX - cropX;
  const relY = pdfY - cropY;

  switch (pageMeta.rotation) {
    case 90:
      return { vx: relY, vy: relX };
    case 180:
      return { vx: cropW - relX, vy: relY };
    case 270:
      return { vx: cropH - relY, vy: cropW - relX };
    case 0:
    default:
      return { vx: relX, vy: cropH - relY };
  }
}

/**
 * Converts a visual point in PDF points (top-left of CropBox, +y down)
 * to PDF user space (unrotated, +y up).
 */
export function visualPointToPdfPoint(
  vx: number,
  vy: number,
  pageMeta: PdfPageMeta
): { x: number; y: number } {
  const { x: cropX, y: cropY, width: cropW, height: cropH } = pageMeta.cropBox;

  switch (pageMeta.rotation) {
    case 90:
      return { x: cropX + vy, y: cropY + vx };
    case 180:
      return { x: cropX + cropW - vx, y: cropY + vy };
    case 270:
      return { x: cropX + cropW - vy, y: cropY + cropH - vx };
    case 0:
    default:
      return { x: cropX + vx, y: cropY + cropH - vy };
  }
}

/**
 * Converts a PDF rectangle { x, y, width, height } (where x,y is unrotated bottom-left
 * or any corner with positive width/height) to a NormalizedRect [0,1] in visual space.
 */
export function pdfRectToNormalizedRect(
  pdfRect: { x: number; y: number; width: number; height: number },
  pageMeta: PdfPageMeta
): NormalizedRect {
  const p1 = pdfPointToVisualPoint(pdfRect.x, pdfRect.y, pageMeta);
  const p2 = pdfPointToVisualPoint(
    pdfRect.x + pdfRect.width,
    pdfRect.y + pdfRect.height,
    pageMeta
  );

  const left = Math.min(p1.vx, p2.vx);
  const right = Math.max(p1.vx, p2.vx);
  const top = Math.min(p1.vy, p2.vy);
  const bottom = Math.max(p1.vy, p2.vy);

  const vw = pageMeta.visualWidth || 1;
  const vh = pageMeta.visualHeight || 1;

  return {
    x: clamp01(left / vw),
    y: clamp01(top / vh),
    width: Math.max(0.002, Math.min(1, (right - left) / vw)),
    height: Math.max(0.002, Math.min(1, (bottom - top) / vh)),
  };
}

/**
 * Converts a NormalizedRect [0,1] in visual space to visual points { vx, vy, vw, vh }.
 */
export function normalizedRectToVisualPoints(
  rect: NormalizedRect,
  pageMeta: PdfPageMeta
): { vx: number; vy: number; vw: number; vh: number } {
  return {
    vx: rect.x * pageMeta.visualWidth,
    vy: rect.y * pageMeta.visualHeight,
    vw: rect.width * pageMeta.visualWidth,
    vh: rect.height * pageMeta.visualHeight,
  };
}

/**
 * Converts a NormalizedRect [0,1] into pdf-lib drawImage / drawRectangle placement
 * (origin at visual bottom-left, rotated by pageMeta.rotation CCW so it appears upright).
 */
export function normalizedRectToPdfDrawBox(
  rect: NormalizedRect,
  pageMeta: PdfPageMeta
): { x: number; y: number; width: number; height: number; rotateDegrees: number } {
  const { vx, vy, vw, vh } = normalizedRectToVisualPoints(rect, pageMeta);
  const bottomLeft = visualPointToPdfPoint(vx, vy + vh, pageMeta);
  return {
    x: bottomLeft.x,
    y: bottomLeft.y,
    width: vw,
    height: vh,
    rotateDegrees: pageMeta.rotation,
  };
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}
