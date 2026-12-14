"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Copy,
  Minus,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import {
  computeDragSnap,
  computeResizeSnap,
  type GuideLine,
} from "@/lib/pdf/snapGuides";
import type {
  NormalizedRect,
  OverlayFontFamily,
  PageOverlay,
  TextOverlay,
} from "@/lib/pdf/types";

interface OverlayItemProps {
  overlay: PageOverlay;
  pageWidthPx: number;
  pageHeightPx: number;
  scale: number;
  selected: boolean;
  autoEdit?: boolean;
  snapTargets: NormalizedRect[];
  onSnapGuidesChange: (guides: GuideLine[]) => void;
  onConsumeAutoEdit?: () => void;
  onSelect: () => void;
  onUpdate: (updated: PageOverlay, commitHistory?: boolean) => void;
  onDuplicate: (overlay: PageOverlay) => void;
  onDelete: (id: string) => void;
  onTypeOver?: (overlay: PageOverlay) => void;
}

const FONT_FAMILY_CSS: Record<OverlayFontFamily, string> = {
  sans: "'Liberation Sans', Arial, Helvetica, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'Courier New', Courier, monospace",
};

const TEXT_COLORS = ["#0f172a", "#1e3a8a", "#b91c1c", "#15803d"];
const WHITEOUT_COLORS = [
  { label: "Paper White", hex: "#ffffff" },
  { label: "Off-White", hex: "#f8fafc" },
  { label: "Cream", hex: "#fefce8" },
  { label: "Redact Black", hex: "#0f172a" },
];

export function OverlayItem({
  overlay,
  pageWidthPx,
  pageHeightPx,
  scale,
  selected,
  autoEdit,
  snapTargets,
  onSnapGuidesChange,
  onConsumeAutoEdit,
  onSelect,
  onUpdate,
  onDuplicate,
  onDelete,
  onTypeOver,
}: OverlayItemProps) {
  const [editing, setEditing] = useState(false);
  const [fontSizeDraft, setFontSizeDraft] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isEditing = selected && (editing || Boolean(autoEdit));

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  const startDrag = (e: React.PointerEvent) => {
    if (isEditing) return;
    e.stopPropagation();
    onSelect();

    const startX = e.clientX;
    const startY = e.clientY;
    const initialRect = { ...overlay.rect };
    let draft = overlay;
    let moved = false;

    const handleMove = (mv: PointerEvent) => {
      const dx = (mv.clientX - startX) / pageWidthPx;
      const dy = (mv.clientY - startY) / pageHeightPx;
      if (Math.abs(mv.clientX - startX) > 2 || Math.abs(mv.clientY - startY) > 2) {
        moved = true;
      }
      const rawRect: NormalizedRect = {
        ...initialRect,
        x: Math.max(0, Math.min(1 - initialRect.width, initialRect.x + dx)),
        y: Math.max(0, Math.min(1 - initialRect.height, initialRect.y + dy)),
      };
      const { rect: snappedRect, guides } = computeDragSnap(
        rawRect,
        snapTargets,
        pageWidthPx,
        pageHeightPx,
        mv.altKey
      );
      onSnapGuidesChange(guides);
      draft = {
        ...draft,
        rect: snappedRect,
      };
      onUpdate(draft, false);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      onSnapGuidesChange([]);
      if (moved) {
        onUpdate(draft, true);
      } else if (isTextLike) {
        setEditing(true);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect();

    const startX = e.clientX;
    const startY = e.clientY;
    const initialRect = { ...overlay.rect };
    let draft = overlay;
    const aspect =
      (initialRect.width * pageWidthPx) /
      Math.max(1, initialRect.height * pageHeightPx);
    const preserveAspect = overlay.type === "signature" || overlay.type === "checkmark" || overlay.type === "cross";

    const handleMove = (mv: PointerEvent) => {
      const dx = (mv.clientX - startX) / pageWidthPx;
      const dy = (mv.clientY - startY) / pageHeightPx;

      const rawW = Math.max(0.02, Math.min(1 - initialRect.x, initialRect.width + dx));
      let rawH = Math.max(0.015, Math.min(1 - initialRect.y, initialRect.height + dy));

      if (preserveAspect && !mv.shiftKey) {
        const wPx = rawW * pageWidthPx;
        const hPx = wPx / aspect;
        rawH = Math.max(0.015, Math.min(1 - initialRect.y, hPx / pageHeightPx));
      }

      const rawRect: NormalizedRect = {
        ...initialRect,
        width: rawW,
        height: rawH,
      };

      const { rect: snappedRect, guides } = computeResizeSnap(
        rawRect,
        snapTargets,
        pageWidthPx,
        pageHeightPx,
        mv.altKey
      );

      let finalRect = snappedRect;
      if (preserveAspect && !mv.shiftKey) {
        const wPx = snappedRect.width * pageWidthPx;
        const hPx = wPx / aspect;
        finalRect = {
          ...snappedRect,
          height: Math.max(0.015, Math.min(1 - initialRect.y, hPx / pageHeightPx)),
        };
      }

      onSnapGuidesChange(guides);
      draft = {
        ...draft,
        rect: finalRect,
      };
      onUpdate(draft, false);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      onSnapGuidesChange([]);
      onUpdate(draft, true);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const isTextLike = overlay.type === "text" || overlay.type === "date";
  const fontSizePx = isTextLike ? Math.max(2, overlay.fontSize * scale) : 14;

  const updateTextOverlay = (patch: Partial<TextOverlay>, commit = true) => {
    if (!isTextLike) return;
    onUpdate({ ...overlay, ...patch }, commit);
  };

  return (
    <div
      style={{
        left: `${overlay.rect.x * 100}%`,
        top: `${overlay.rect.y * 100}%`,
        width: `${overlay.rect.width * 100}%`,
        height: `${overlay.rect.height * 100}%`,
      }}
      onPointerDown={startDrag}
      onDoubleClick={(e) => {
        if (isTextLike) {
          e.stopPropagation();
          onSelect();
          setEditing(true);
        }
      }}
      onClick={(e) => {
        if (overlay.type === "checkmark" && overlay.checked !== undefined) {
          e.stopPropagation();
          onSelect();
          onUpdate({ ...overlay, checked: !overlay.checked }, true);
        }
      }}
      className={`group absolute select-none ${
        selected
          ? `z-30 ring-2 ring-blue-600 ring-offset-1 ${!isEditing ? "touch-none" : ""}`
          : overlay.type === "whiteout"
          ? "z-15 hover:ring-1 hover:ring-blue-400/80"
          : isTextLike && overlay.placeholder && !overlay.text
          ? "z-20 bg-blue-50/45 ring-1 ring-blue-400/75 hover:bg-blue-50/75"
          : "z-20 hover:ring-1 hover:ring-blue-400/80"
      } ${isEditing ? "cursor-text" : (overlay.type === "checkmark" || overlay.type === "cross") && overlay.checked !== undefined ? "cursor-pointer" : "cursor-move"}`}
    >
      {/* Floating toolbar when selected (desktop/tablet; mobile uses bottom MobileSelectionBar) */}
      {selected && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute -top-10 left-0 z-40 hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 whitespace-nowrap shadow-lg md:flex"
        >
          {isTextLike && (
            <>
              <button
                type="button"
                onClick={() => {
                  const step = overlay.fontSize <= 8 ? 0.5 : 1;
                  updateTextOverlay({
                    fontSize: Math.max(2, Number((overlay.fontSize - step).toFixed(1))),
                  });
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                title="Decrease font size (min 2pt)"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <label className="flex items-center gap-0.5 text-[11px] font-medium text-slate-700">
                <input
                  type="number"
                  min={2}
                  max={72}
                  step={0.5}
                  value={fontSizeDraft ?? String(overlay.fontSize)}
                  aria-label="Font size in points"
                  onFocus={(e) => {
                    setFontSizeDraft(String(overlay.fontSize));
                    e.currentTarget.select();
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setFontSizeDraft(raw);
                    const parsed = parseFloat(raw);
                    if (!Number.isNaN(parsed) && parsed >= 2 && parsed <= 72) {
                      updateTextOverlay({ fontSize: parsed }, false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseFloat(fontSizeDraft ?? "");
                    const clamped = Number.isNaN(parsed)
                      ? overlay.fontSize
                      : Math.max(2, Math.min(72, parsed));
                    setFontSizeDraft(null);
                    updateTextOverlay({ fontSize: clamped }, true);
                  }}
                  className="w-10 rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-center text-[11px] font-medium text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
                />
                <span>pt</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  const step = overlay.fontSize < 8 ? 0.5 : 1;
                  updateTextOverlay({
                    fontSize: Math.min(72, Number((overlay.fontSize + step).toFixed(1))),
                  });
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                title="Increase font size"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              <div className="mx-0.5 h-4 w-px bg-slate-200" />

              <button
                type="button"
                onClick={() => updateTextOverlay({ bold: !overlay.bold })}
                className={`rounded p-1 ${
                  overlay.bold
                    ? "bg-blue-100 text-blue-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Bold"
              >
                <Bold className="h-3.5 w-3.5" />
              </button>

              <select
                value={overlay.fontFamily}
                onChange={(e) =>
                  updateTextOverlay({
                    fontFamily: e.target.value as OverlayFontFamily,
                  })
                }
                className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[11px] text-slate-700 outline-none"
                title="Font family"
              >
                <option value="sans">Sans</option>
                <option value="serif">Serif</option>
                <option value="mono">Mono</option>
              </select>

              <button
                type="button"
                onClick={() =>
                  updateTextOverlay({
                    align:
                      overlay.align === "left"
                        ? "center"
                        : overlay.align === "center"
                        ? "right"
                        : "left",
                  })
                }
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                title={`Align: ${overlay.align}`}
              >
                {overlay.align === "center" ? (
                  <AlignCenter className="h-3.5 w-3.5" />
                ) : overlay.align === "right" ? (
                  <AlignRight className="h-3.5 w-3.5" />
                ) : (
                  <AlignLeft className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() =>
                  updateTextOverlay({ whiteBackground: !overlay.whiteBackground })
                }
                className={`rounded p-1 ${
                  overlay.whiteBackground
                    ? "bg-blue-100 text-blue-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Toggle solid white background mask"
              >
                <Square className="h-3.5 w-3.5" />
              </button>

              <div className="flex items-center gap-1 px-0.5">
                {TEXT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => updateTextOverlay({ color: hex })}
                    className={`h-3.5 w-3.5 rounded-full border ${
                      overlay.color === hex
                        ? "border-slate-900 ring-1 ring-blue-500"
                        : "border-slate-300"
                    }`}
                    style={{ backgroundColor: hex }}
                    title="Text color"
                  />
                ))}
              </div>
              <div className="mx-0.5 h-4 w-px bg-slate-200" />
            </>
          )}

          {(overlay.type === "checkmark" || overlay.type === "cross") && (
            <>
              <button
                type="button"
                onClick={() => {
                  const factor = 0.84;
                  const minSide = 8 / Math.max(1, pageWidthPx / scale);
                  const newW = Math.max(minSide, overlay.rect.width * factor);
                  const newH = Math.max(
                    8 / Math.max(1, pageHeightPx / scale),
                    overlay.rect.height * factor
                  );
                  const cx = overlay.rect.x + overlay.rect.width / 2;
                  const cy = overlay.rect.y + overlay.rect.height / 2;
                  onUpdate(
                    {
                      ...overlay,
                      rect: {
                        x: Math.max(0, cx - newW / 2),
                        y: Math.max(0, cy - newH / 2),
                        width: newW,
                        height: newH,
                      },
                    },
                    true
                  );
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                title="Smaller mark"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-8 text-center text-[11px] font-medium text-slate-700">
                {Math.round((overlay.rect.width * pageWidthPx) / scale)}pt
              </span>
              <button
                type="button"
                onClick={() => {
                  const factor = 1.18;
                  const newW = Math.min(0.25, overlay.rect.width * factor);
                  const newH = Math.min(0.25, overlay.rect.height * factor);
                  const cx = overlay.rect.x + overlay.rect.width / 2;
                  const cy = overlay.rect.y + overlay.rect.height / 2;
                  onUpdate(
                    {
                      ...overlay,
                      rect: {
                        x: Math.max(0, Math.min(1 - newW, cx - newW / 2)),
                        y: Math.max(0, Math.min(1 - newH, cy - newH / 2)),
                        width: newW,
                        height: newH,
                      },
                    },
                    true
                  );
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100"
                title="Larger mark"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              <div className="mx-0.5 h-4 w-px bg-slate-200" />

              {[
                { label: "Thin", val: 1.3 },
                { label: "Med", val: 1.8 },
                { label: "Bold", val: 2.6 },
              ].map((w) => (
                <button
                  key={w.label}
                  type="button"
                  onClick={() =>
                    onUpdate({ ...overlay, strokeWidth: w.val }, true)
                  }
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    Math.abs((overlay.strokeWidth || 1.8) - w.val) < 0.2
                      ? "bg-blue-100 text-blue-700"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {w.label}
                </button>
              ))}

              <div className="mx-0.5 h-4 w-px bg-slate-200" />

              <div className="flex items-center gap-1 px-0.5">
                {TEXT_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onUpdate({ ...overlay, color: hex }, true)}
                    className={`h-3.5 w-3.5 rounded-full border ${
                      overlay.color === hex
                        ? "border-slate-900 ring-1 ring-blue-500"
                        : "border-slate-300"
                    }`}
                    style={{ backgroundColor: hex }}
                    title="Mark color"
                  />
                ))}
              </div>
              <div className="mx-0.5 h-4 w-px bg-slate-200" />
            </>
          )}

          {overlay.type === "whiteout" && (
            <>
              <div className="flex items-center gap-1 px-0.5">
                {WHITEOUT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => onUpdate({ ...overlay, color: c.hex }, true)}
                    className={`h-4 w-4 rounded-full border ${
                      overlay.color === c.hex
                        ? "border-blue-600 ring-1 ring-blue-500"
                        : "border-slate-300"
                    }`}
                    style={{ backgroundColor: c.hex }}
                    title={c.label}
                  />
                ))}
              </div>
              {onTypeOver && (
                <>
                  <div className="mx-0.5 h-4 w-px bg-slate-200" />
                  <button
                    type="button"
                    onClick={() => onTypeOver(overlay)}
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
                    title="Add a text box directly over this erased area"
                  >
                    + Type Over
                  </button>
                </>
              )}
              <div className="mx-0.5 h-4 w-px bg-slate-200" />
            </>
          )}

          <button
            type="button"
            onClick={() => onDuplicate(overlay)}
            className="rounded p-1 text-slate-600 hover:bg-slate-100"
            title="Duplicate"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(overlay.id)}
            className="rounded p-1 text-red-600 hover:bg-red-50"
            title="Delete (Del)"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Content */}
      {isTextLike && (
        <div
          className={`h-full w-full overflow-hidden ${
            overlay.whiteBackground ? "bg-white" : "bg-transparent"
          }`}
          style={{
            padding: `${Math.max(1, 2 * scale)}px ${Math.max(2, 4 * scale)}px`,
          }}
        >
          {isEditing ? (
            <textarea
              ref={textareaRef}
              value={overlay.text}
              onChange={(e) => updateTextOverlay({ text: e.target.value }, false)}
              onBlur={() => {
                setEditing(false);
                onConsumeAutoEdit?.();
                onUpdate(overlay, true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setEditing(false);
                  onConsumeAutoEdit?.();
                  onUpdate(overlay, true);
                }
              }}
              className="h-full w-full resize-none border-none bg-transparent p-0 outline-none"
              style={{
                fontSize: `${fontSizePx}px`,
                lineHeight: 1.2,
                fontFamily: FONT_FAMILY_CSS[overlay.fontFamily],
                fontWeight: overlay.bold ? 700 : 400,
                color: overlay.color,
                textAlign: overlay.align,
              }}
            />
          ) : (
            <div
              className="h-full w-full whitespace-pre-wrap break-words"
              style={{
                fontSize: `${fontSizePx}px`,
                lineHeight: 1.2,
                fontFamily: FONT_FAMILY_CSS[overlay.fontFamily],
                fontWeight: overlay.bold ? 700 : 400,
                color: overlay.text ? overlay.color : "#94a3b8",
                textAlign: overlay.align,
              }}
            >
              {overlay.text || overlay.placeholder || "Click to type"}
            </div>
          )}
        </div>
      )}

      {(overlay.type === "checkmark" || overlay.type === "cross") && (
        <div
          className={`h-full w-full ${
            overlay.checked !== undefined
              ? overlay.checked
                ? "rounded-[2px] bg-blue-50/60 ring-1 ring-blue-500"
                : "rounded-[2px] bg-blue-50/45 ring-1 ring-blue-400/80 hover:bg-blue-100/70"
              : ""
          }`}
          title={overlay.label}
        >
          {overlay.checked !== false && (
            <svg viewBox="0 0 100 100" className="h-full w-full overflow-visible">
              {overlay.type === "checkmark" ? (
                <path
                  d="M 16 55 L 39 78 L 85 22"
                  fill="none"
                  stroke={overlay.color}
                  strokeWidth={Math.max(4, Math.min(16, (overlay.strokeWidth || 1.8) * 4.8))}
                  strokeLinecap="square"
                  strokeLinejoin="miter"
                />
              ) : (
                <>
                  <line
                    x1="22"
                    y1="22"
                    x2="78"
                    y2="78"
                    stroke={overlay.color}
                    strokeWidth={Math.max(4, Math.min(16, (overlay.strokeWidth || 1.8) * 4.8))}
                    strokeLinecap="butt"
                  />
                  <line
                    x1="78"
                    y1="22"
                    x2="22"
                    y2="78"
                    stroke={overlay.color}
                    strokeWidth={Math.max(4, Math.min(16, (overlay.strokeWidth || 1.8) * 4.8))}
                    strokeLinecap="butt"
                  />
                </>
              )}
            </svg>
          )}
        </div>
      )}

      {overlay.type === "whiteout" && (
        <div
          className="h-full w-full border border-dashed border-slate-300/60 group-hover:border-blue-400/80"
          style={{ backgroundColor: overlay.color || "#ffffff" }}
          title="Whiteout / Erase box (exports as solid borderless fill)"
        />
      )}

      {overlay.type === "signature" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={overlay.dataUrl}
          alt={overlay.label ?? "Signature"}
          draggable={false}
          className="h-full w-full object-fill pointer-events-none"
        />
      )}

      {/* Resize handle (larger touch hit area on mobile) */}
      {selected && (
        <div
          onPointerDown={startResize}
          className="absolute -right-3 -bottom-3 flex h-7 w-7 touch-none cursor-nwse-resize items-center justify-center md:-right-1.5 md:-bottom-1.5 md:h-3.5 md:w-3.5"
          title="Drag to resize"
        >
          <span className="h-3.5 w-3.5 rounded-xs border border-white bg-blue-600 shadow" />
        </div>
      )}
    </div>
  );
}
