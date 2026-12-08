import type { NormalizedRect } from "./types";

export interface GuideLine {
  orientation: "vertical" | "horizontal";
  /** Position in [0, 1] along perpendicular axis (x for vertical, y for horizontal) */
  pos: number;
  /** Span start in [0, 1] along line axis */
  start: number;
  /** Span end in [0, 1] along line axis */
  end: number;
  kind: "element" | "page-center";
}

export interface SnapTarget {
  rect: NormalizedRect;
  kind?: "element" | "page-center";
}

interface AxisMatch {
  delta: number;
  pos: number;
  kind: "element" | "page-center";
  spanStart: number;
  spanEnd: number;
}

const DEFAULT_SNAP_PX = 6;

/**
 * Computes Canva-style magnetic snap adjustment and visual guide lines while dragging an overlay.
 */
export function computeDragSnap(
  movingRect: NormalizedRect,
  otherRects: NormalizedRect[],
  pageWidthPx: number,
  pageHeightPx: number,
  disableSnap = false
): { rect: NormalizedRect; guides: GuideLine[] } {
  if (disableSnap || pageWidthPx <= 0 || pageHeightPx <= 0) {
    return { rect: movingRect, guides: [] };
  }

  const tolX = DEFAULT_SNAP_PX / pageWidthPx;
  const tolY = DEFAULT_SNAP_PX / pageHeightPx;

  const movingLeft = movingRect.x;
  const movingCenterX = movingRect.x + movingRect.width / 2;
  const movingRight = movingRect.x + movingRect.width;

  const movingTop = movingRect.y;
  const movingCenterY = movingRect.y + movingRect.height / 2;
  const movingBottom = movingRect.y + movingRect.height;

  // Candidate X targets: all other rects' left/center/right + page center (0.5)
  const xMatches: AxisMatch[] = [];
  const yMatches: AxisMatch[] = [];

  const checkX = (
    movingEdge: number,
    targetPos: number,
    kind: "element" | "page-center",
    spanStart: number,
    spanEnd: number
  ) => {
    const delta = targetPos - movingEdge;
    if (Math.abs(delta) <= tolX) {
      xMatches.push({ delta, pos: targetPos, kind, spanStart, spanEnd });
    }
  };

  const checkY = (
    movingEdge: number,
    targetPos: number,
    kind: "element" | "page-center",
    spanStart: number,
    spanEnd: number
  ) => {
    const delta = targetPos - movingEdge;
    if (Math.abs(delta) <= tolY) {
      yMatches.push({ delta, pos: targetPos, kind, spanStart, spanEnd });
    }
  };

  // Page center lines
  checkX(movingCenterX, 0.5, "page-center", 0, 1);
  checkY(movingCenterY, 0.5, "page-center", 0, 1);

  for (const t of otherRects) {
    const tLeft = t.x;
    const tCenterX = t.x + t.width / 2;
    const tRight = t.x + t.width;

    const tTop = t.y;
    const tCenterY = t.y + t.height / 2;
    const tBottom = t.y + t.height;

    const spanYStart = Math.max(0, Math.min(movingTop, tTop) - 0.01);
    const spanYEnd = Math.min(1, Math.max(movingBottom, tBottom) + 0.01);

    for (const mEdge of [movingLeft, movingRight]) {
      checkX(mEdge, tLeft, "element", spanYStart, spanYEnd);
      checkX(mEdge, tRight, "element", spanYStart, spanYEnd);
    }
    checkX(movingCenterX, tCenterX, "element", spanYStart, spanYEnd);

    const spanXStart = Math.max(0, Math.min(movingLeft, tLeft) - 0.01);
    const spanXEnd = Math.min(1, Math.max(movingRight, tRight) + 0.01);

    for (const mEdge of [movingTop, movingBottom]) {
      checkY(mEdge, tTop, "element", spanXStart, spanXEnd);
      checkY(mEdge, tBottom, "element", spanXStart, spanXEnd);
    }
    checkY(movingCenterY, tCenterY, "element", spanXStart, spanXEnd);
  }

  let nextX = movingRect.x;
  let nextY = movingRect.y;
  const guides: GuideLine[] = [];

  if (xMatches.length > 0) {
    xMatches.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
    const bestX = xMatches[0];
    const candidateX = movingRect.x + bestX.delta;
    if (candidateX >= 0 && candidateX + movingRect.width <= 1) {
      nextX = candidateX;
      // Collect all matching guides at this snapped delta
      const matchedAtDelta = xMatches.filter(
        (m) => Math.abs(m.delta - bestX.delta) < 1e-4
      );
      for (const m of matchedAtDelta) {
        guides.push({
          orientation: "vertical",
          pos: m.pos,
          start: m.spanStart,
          end: m.spanEnd,
          kind: m.kind,
        });
      }
    }
  }

  if (yMatches.length > 0) {
    yMatches.sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
    const bestY = yMatches[0];
    const candidateY = movingRect.y + bestY.delta;
    if (candidateY >= 0 && candidateY + movingRect.height <= 1) {
      nextY = candidateY;
      const matchedAtDelta = yMatches.filter(
        (m) => Math.abs(m.delta - bestY.delta) < 1e-4
      );
      for (const m of matchedAtDelta) {
        guides.push({
          orientation: "horizontal",
          pos: m.pos,
          start: m.spanStart,
          end: m.spanEnd,
          kind: m.kind,
        });
      }
    }
  }

  return {
    rect: {
      ...movingRect,
      x: nextX,
      y: nextY,
    },
    guides: deduplicateGuides(guides),
  };
}

/**
 * Computes Canva-style magnetic snap for right/bottom edges while resizing an overlay.
 */
export function computeResizeSnap(
  resizingRect: NormalizedRect,
  otherRects: NormalizedRect[],
  pageWidthPx: number,
  pageHeightPx: number,
  disableSnap = false
): { rect: NormalizedRect; guides: GuideLine[] } {
  if (disableSnap || pageWidthPx <= 0 || pageHeightPx <= 0) {
    return { rect: resizingRect, guides: [] };
  }

  const tolX = DEFAULT_SNAP_PX / pageWidthPx;
  const tolY = DEFAULT_SNAP_PX / pageHeightPx;

  const rightEdge = resizingRect.x + resizingRect.width;
  const bottomEdge = resizingRect.y + resizingRect.height;

  let bestX: AxisMatch | null = null;
  let bestY: AxisMatch | null = null;

  for (const t of otherRects) {
    const spanYStart = Math.max(0, Math.min(resizingRect.y, t.y) - 0.01);
    const spanYEnd = Math.min(
      1,
      Math.max(bottomEdge, t.y + t.height) + 0.01
    );

    for (const targetX of [t.x, t.x + t.width / 2, t.x + t.width]) {
      const delta = targetX - rightEdge;
      if (Math.abs(delta) <= tolX) {
        if (!bestX || Math.abs(delta) < Math.abs(bestX.delta)) {
          bestX = {
            delta,
            pos: targetX,
            kind: "element",
            spanStart: spanYStart,
            spanEnd: spanYEnd,
          };
        }
      }
    }

    const spanXStart = Math.max(0, Math.min(resizingRect.x, t.x) - 0.01);
    const spanXEnd = Math.min(1, Math.max(rightEdge, t.x + t.width) + 0.01);

    for (const targetY of [t.y, t.y + t.height / 2, t.y + t.height]) {
      const delta = targetY - bottomEdge;
      if (Math.abs(delta) <= tolY) {
        if (!bestY || Math.abs(delta) < Math.abs(bestY.delta)) {
          bestY = {
            delta,
            pos: targetY,
            kind: "element",
            spanStart: spanXStart,
            spanEnd: spanXEnd,
          };
        }
      }
    }
  }

  let nextWidth = resizingRect.width;
  let nextHeight = resizingRect.height;
  const guides: GuideLine[] = [];

  if (bestX) {
    const candidateW = resizingRect.width + bestX.delta;
    if (candidateW >= 0.015 && resizingRect.x + candidateW <= 1) {
      nextWidth = candidateW;
      guides.push({
        orientation: "vertical",
        pos: bestX.pos,
        start: bestX.spanStart,
        end: bestX.spanEnd,
        kind: bestX.kind,
      });
    }
  }

  if (bestY) {
    const candidateH = resizingRect.height + bestY.delta;
    if (candidateH >= 0.012 && resizingRect.y + candidateH <= 1) {
      nextHeight = candidateH;
      guides.push({
        orientation: "horizontal",
        pos: bestY.pos,
        start: bestY.spanStart,
        end: bestY.spanEnd,
        kind: bestY.kind,
      });
    }
  }

  return {
    rect: {
      ...resizingRect,
      width: nextWidth,
      height: nextHeight,
    },
    guides: deduplicateGuides(guides),
  };
}

function deduplicateGuides(guides: GuideLine[]): GuideLine[] {
  const result: GuideLine[] = [];
  for (const g of guides) {
    const existing = result.find(
      (r) =>
        r.orientation === g.orientation &&
        r.kind === g.kind &&
        Math.abs(r.pos - g.pos) < 1e-4
    );
    if (existing) {
      existing.start = Math.min(existing.start, g.start);
      existing.end = Math.max(existing.end, g.end);
    } else {
      result.push({ ...g });
    }
  }
  return result;
}
