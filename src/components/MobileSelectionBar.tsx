"use client";

import React from "react";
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
  X,
} from "lucide-react";
import type { OverlayFontFamily, PageOverlay, TextOverlay } from "@/lib/pdf/types";

interface MobileSelectionBarProps {
  overlay: PageOverlay;
  pageWidthPt: number;
  onUpdate: (updated: PageOverlay, commitHistory?: boolean) => void;
  onDuplicate: (overlay: PageOverlay) => void;
  onDelete: (id: string) => void;
  onTypeOver: (overlay: PageOverlay) => void;
  onDeselect: () => void;
}

const TEXT_COLORS = ["#0f172a", "#1e3a8a", "#b91c1c", "#15803d"];
const WHITEOUT_COLORS = [
  { label: "White", hex: "#ffffff" },
  { label: "Off-White", hex: "#f8fafc" },
  { label: "Cream", hex: "#fefce8" },
  { label: "Redact", hex: "#0f172a" },
];

export function MobileSelectionBar({
  overlay,
  pageWidthPt,
  onUpdate,
  onDuplicate,
  onDelete,
  onTypeOver,
  onDeselect,
}: MobileSelectionBarProps) {
  const isTextLike = overlay.type === "text" || overlay.type === "date";

  const updateText = (patch: Partial<TextOverlay>, commit = true) => {
    if (!isTextLike) return;
    onUpdate({ ...overlay, ...patch }, commit);
  };

  return (
    <div className="border-t border-slate-200 bg-white px-2.5 py-2 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] md:hidden">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {isTextLike && (
          <>
            <button
              type="button"
              onClick={() => {
                const step = overlay.fontSize <= 8 ? 0.5 : 1;
                updateText({
                  fontSize: Math.max(2, Number((overlay.fontSize - step).toFixed(1))),
                });
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              aria-label="Decrease font size"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-11 shrink-0 text-center text-xs font-semibold text-slate-800">
              {overlay.fontSize}pt
            </span>
            <button
              type="button"
              onClick={() => {
                const step = overlay.fontSize < 8 ? 0.5 : 1;
                updateText({
                  fontSize: Math.min(72, Number((overlay.fontSize + step).toFixed(1))),
                });
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              aria-label="Increase font size"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => updateText({ bold: !overlay.bold })}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                overlay.bold
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
              aria-label="Bold"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>

            <select
              value={overlay.fontFamily}
              onChange={(e) =>
                updateText({ fontFamily: e.target.value as OverlayFontFamily })
              }
              aria-label="Font family"
              className="h-8 shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 outline-none"
            >
              <option value="sans">Sans</option>
              <option value="serif">Serif</option>
              <option value="mono">Mono</option>
            </select>

            <button
              type="button"
              onClick={() =>
                updateText({
                  align:
                    overlay.align === "left"
                      ? "center"
                      : overlay.align === "center"
                      ? "right"
                      : "left",
                })
              }
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              aria-label="Alignment"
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
                updateText({ whiteBackground: !overlay.whiteBackground })
              }
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                overlay.whiteBackground
                  ? "border-blue-500 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
              aria-label="White background mask"
            >
              <Square className="h-3.5 w-3.5" />
            </button>

            {TEXT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => updateText({ color: hex })}
                className={`h-6 w-6 shrink-0 rounded-full border ${
                  overlay.color === hex
                    ? "border-slate-900 ring-2 ring-blue-400"
                    : "border-slate-300"
                }`}
                style={{ backgroundColor: hex }}
                aria-label="Text color"
              />
            ))}
          </>
        )}

        {(overlay.type === "checkmark" || overlay.type === "cross") && (
          <>
            <button
              type="button"
              onClick={() => {
                const newW = Math.max(8 / pageWidthPt, overlay.rect.width * 0.84);
                const newH = overlay.rect.height * 0.84;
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              aria-label="Smaller mark"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-10 shrink-0 text-center text-xs font-semibold text-slate-800">
              {Math.round(overlay.rect.width * pageWidthPt)}pt
            </span>
            <button
              type="button"
              onClick={() => {
                const newW = Math.min(0.25, overlay.rect.width * 1.18);
                const newH = Math.min(0.25, overlay.rect.height * 1.18);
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
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              aria-label="Larger mark"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>

            {[
              { label: "Thin", val: 1.3 },
              { label: "Med", val: 1.8 },
              { label: "Bold", val: 2.6 },
            ].map((w) => (
              <button
                key={w.label}
                type="button"
                onClick={() => onUpdate({ ...overlay, strokeWidth: w.val }, true)}
                className={`h-8 shrink-0 rounded-lg border px-2 text-xs font-medium ${
                  Math.abs((overlay.strokeWidth || 1.8) - w.val) < 0.2
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                {w.label}
              </button>
            ))}

            {TEXT_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onUpdate({ ...overlay, color: hex }, true)}
                className={`h-6 w-6 shrink-0 rounded-full border ${
                  overlay.color === hex
                    ? "border-slate-900 ring-2 ring-blue-400"
                    : "border-slate-300"
                }`}
                style={{ backgroundColor: hex }}
                aria-label="Mark color"
              />
            ))}
          </>
        )}

        {overlay.type === "whiteout" && (
          <>
            {WHITEOUT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => onUpdate({ ...overlay, color: c.hex }, true)}
                className={`h-7 w-7 shrink-0 rounded-full border ${
                  overlay.color === c.hex
                    ? "border-blue-600 ring-2 ring-blue-400"
                    : "border-slate-300"
                }`}
                style={{ backgroundColor: c.hex }}
                title={c.label}
              />
            ))}
            <button
              type="button"
              onClick={() => onTypeOver(overlay)}
              className="h-8 shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700"
            >
              + Type Over
            </button>
          </>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1 pl-1">
          <button
            type="button"
            onClick={() => onDuplicate(overlay)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
            aria-label="Duplicate"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(overlay.id)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600"
            aria-label="Delete"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeselect}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Done editing item"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
