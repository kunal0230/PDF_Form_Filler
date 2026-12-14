"use client";

import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { GuideLine } from "@/lib/pdf/snapGuides";
import type {
  AcroFieldValue,
  AcroFieldValues,
  AcroFormFieldInfo,
  NormalizedRect,
  PageOverlay,
  PdfPageMeta,
} from "@/lib/pdf/types";
import { OverlayItem } from "./OverlayItem";

export type ActiveTool =
  | "select"
  | "text"
  | "date"
  | "checkmark"
  | "cross"
  | "signature"
  | "whiteout";

interface PdfPageViewProps {
  pdfProxy: PDFDocumentProxy;
  pageMeta: PdfPageMeta;
  scale: number;
  fieldsOnPage: Array<{
    field: AcroFormFieldInfo;
    widget: AcroFormFieldInfo["widgets"][number];
  }>;
  deletedFields: string[];
  acroValues: AcroFieldValues;
  overlays: PageOverlay[];
  activeTool: ActiveTool;
  pendingSignature: { dataUrl: string; label?: string } | null;
  activeFieldName: string | null;
  selectedOverlayId: string | null;
  autoEditOverlayId: string | null;
  onConsumeAutoEdit: () => void;
  onFocusField: (fieldName: string) => void;
  onChangeAcroField: (
    fieldName: string,
    value: AcroFieldValue,
    commitHistory?: boolean
  ) => void;
  onPlaceOverlayAt: (pageIndex: number, normX: number, normY: number) => void;
  onPlaceRectOverlay: (pageIndex: number, rect: NormalizedRect) => void;
  onSelectOverlay: (id: string | null) => void;
  onUpdateOverlay: (updated: PageOverlay, commitHistory?: boolean) => void;
  onDuplicateOverlay: (overlay: PageOverlay) => void;
  onDeleteOverlay: (id: string) => void;
  onTypeOver: (overlay: PageOverlay) => void;
  registerPageRef: (pageIndex: number, el: HTMLDivElement | null) => void;
  registerFieldInputRef: (fieldName: string, el: HTMLElement | null) => void;
}

export function PdfPageView({
  pdfProxy,
  pageMeta,
  scale,
  fieldsOnPage,
  deletedFields,
  acroValues,
  overlays,
  activeTool,
  pendingSignature,
  activeFieldName,
  selectedOverlayId,
  autoEditOverlayId,
  onConsumeAutoEdit,
  onFocusField,
  onChangeAcroField,
  onPlaceOverlayAt,
  onPlaceRectOverlay,
  onSelectOverlay,
  onUpdateOverlay,
  onDuplicateOverlay,
  onDeleteOverlay,
  onTypeOver,
  registerPageRef,
  registerFieldInputRef,
}: PdfPageViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageMeta.pageIndex < 3);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [drawBoxPreview, setDrawBoxPreview] = useState<NormalizedRect | null>(null);
  const [activeGuides, setActiveGuides] = useState<GuideLine[]>([]);

  const pageWidthPx = Math.round(pageMeta.visualWidth * scale);
  const pageHeightPx = Math.round(pageMeta.visualHeight * scale);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsNearViewport(true);
        }
      },
      { rootMargin: "700px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNearViewport) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    const render = async () => {
      try {
        setRenderError(null);
        const page = await pdfProxy.getPage(pageMeta.pageIndex + 1);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const viewport = page.getViewport({ scale });
        const outputScale = dpr;

        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const transform =
          outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform,
        });

        await renderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "RenderingCancelledException") return;
        setRenderError("Failed to render page.");
      }
    };

    render();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore cancel errors
      }
    };
  }, [pdfProxy, pageMeta.pageIndex, scale, isNearViewport]);

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool !== "whiteout") return;
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    const surface = e.currentTarget;
    const rect = surface.getBoundingClientRect();
    const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    let currentRect: NormalizedRect = { x: startX, y: startY, width: 0, height: 0 };

    const handleMove = (mv: PointerEvent) => {
      const curX = Math.max(0, Math.min(1, (mv.clientX - rect.left) / rect.width));
      const curY = Math.max(0, Math.min(1, (mv.clientY - rect.top) / rect.height));
      currentRect = {
        x: Math.min(startX, curX),
        y: Math.min(startY, curY),
        width: Math.abs(curX - startX),
        height: Math.abs(curY - startY),
      };
      setDrawBoxPreview(currentRect);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      setDrawBoxPreview(null);
      if (currentRect.width * rect.width > 8 && currentRect.height * rect.height > 8) {
        onPlaceRectOverlay(pageMeta.pageIndex, currentRect);
      } else {
        onPlaceOverlayAt(pageMeta.pageIndex, startX, startY);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  };

  const handleSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool === "whiteout") return;
    if (e.target !== e.currentTarget && activeTool === "select") {
      return;
    }

    if (activeTool === "select") {
      onSelectOverlay(null);
      return;
    }

    if (activeTool === "signature" && !pendingSignature) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const normX = Math.max(0, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    onPlaceOverlayAt(pageMeta.pageIndex, normX, normY);
  };

  const placementCursor =
    activeTool === "text" || activeTool === "date"
      ? "cursor-text"
      : activeTool === "checkmark" ||
        activeTool === "cross" ||
        activeTool === "whiteout" ||
        (activeTool === "signature" && pendingSignature)
      ? "cursor-crosshair"
      : "cursor-default";

  const deletedSet = new Set(deletedFields);
  const visibleFieldsOnPage = fieldsOnPage.filter(
    ({ field }) => !deletedSet.has(field.name)
  );

  const widgetStyle = (r: NormalizedRect): React.CSSProperties => ({
    left: `${r.x * 100}%`,
    top: `${r.y * 100}%`,
    width: `${r.width * 100}%`,
    height: `${r.height * 100}%`,
  });

  return (
    <div
      ref={(el) => {
        containerRef.current = el;
        registerPageRef(pageMeta.pageIndex, el);
      }}
      className="relative mx-auto flex flex-col items-center"
    >
      <div className="mb-1.5 flex w-full items-center justify-between px-1 text-[11px] font-medium text-slate-500">
        <span>Page {pageMeta.pageIndex + 1}</span>
        <span>
          {Math.round(pageMeta.visualWidth)} × {Math.round(pageMeta.visualHeight)} pt
          {pageMeta.rotation !== 0 ? ` • ${pageMeta.rotation}°` : ""}
        </span>
      </div>

      <div
        style={{ width: pageWidthPx, height: pageHeightPx }}
        className="relative overflow-hidden rounded-sm bg-white shadow-[0_4px_24px_rgba(15,23,42,0.14)] ring-1 ring-slate-300/80"
      >
        <canvas ref={canvasRef} className="block select-none" />

        {renderError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-xs text-red-600">
            {renderError}
          </div>
        )}

        {/* Interactive Overlay Surface */}
        <div
          onPointerDown={handleSurfacePointerDown}
          onClick={handleSurfaceClick}
          className={`absolute inset-0 ${placementCursor} ${
            activeTool === "whiteout" ? "touch-none" : ""
          }`}
        >
          {/* Drag-to-erase live preview */}
          {drawBoxPreview && (
            <div
              style={widgetStyle(drawBoxPreview)}
              className="pointer-events-none absolute z-30 border-2 border-dashed border-blue-600 bg-white/85"
            />
          )}

          {/* AcroForm Widgets */}
          {visibleFieldsOnPage.map(({ field, widget }, idx) => {
            const val = acroValues[field.name];
            const isActive = activeFieldName === field.name;
            const boxW = widget.rect.width * pageWidthPx;
            const boxH = widget.rect.height * pageHeightPx;
            const fontPx = field.fontSize
              ? Math.max(3, field.fontSize * scale)
              : field.multiline
              ? Math.max(6, 10.5 * scale)
              : Math.min(15 * scale, Math.max(4, boxH * 0.62));

            const isFirstWidget = idx === visibleFieldsOnPage.findIndex((x) => x.field.name === field.name);

            if (field.type === "text") {
              const strVal = typeof val === "string" ? val : "";
              const isEmptyRequired = field.required && !strVal.trim();
              const isOverLimit =
                field.maxLength !== undefined && strVal.length > field.maxLength;

              const baseClasses = `w-full h-full px-1 outline-none transition-colors ${
                field.readOnly
                  ? "cursor-not-allowed bg-slate-100/70 text-slate-500"
                  : isOverLimit
                  ? "bg-amber-50/95 ring-1 ring-amber-500 text-slate-900"
                  : isActive
                  ? "bg-white ring-2 ring-blue-600 text-slate-900 shadow-xs"
                  : strVal
                  ? "bg-white/95 ring-1 ring-blue-400/50 text-slate-900 hover:ring-blue-500"
                  : isEmptyRequired
                  ? "bg-rose-50/60 ring-1 ring-rose-400/80 text-slate-900 hover:bg-rose-50/90"
                  : "bg-blue-50/40 ring-1 ring-blue-300/60 text-slate-900 hover:bg-blue-50/75"
              }`;

              return (
                <div
                  key={widget.id}
                  style={widgetStyle(widget.rect)}
                  className="absolute z-10"
                  onClick={(e) => {
                    if (activeTool !== "select") return;
                    e.stopPropagation();
                  }}
                >
                  {field.multiline ? (
                    <textarea
                      ref={
                        isFirstWidget
                          ? (el) => registerFieldInputRef(field.name, el)
                          : undefined
                      }
                      value={strVal}
                      readOnly={field.readOnly}
                      maxLength={field.maxLength}
                      aria-label={field.label}
                      title={`${field.label}${field.required ? " (Required)" : ""}`}
                      onFocus={() => onFocusField(field.name)}
                      onChange={(e) =>
                        onChangeAcroField(field.name, e.target.value, false)
                      }
                      onBlur={() =>
                        onChangeAcroField(field.name, strVal, true)
                      }
                      style={{
                        fontSize: `${fontPx}px`,
                        lineHeight: 1.2,
                        textAlign: field.alignment ?? "left",
                      }}
                      className={`${baseClasses} resize-none py-0.5 leading-tight`}
                    />
                  ) : (
                    <input
                      ref={
                        isFirstWidget
                          ? (el) => registerFieldInputRef(field.name, el)
                          : undefined
                      }
                      type={field.password ? "password" : "text"}
                      value={strVal}
                      readOnly={field.readOnly}
                      maxLength={field.maxLength}
                      aria-label={field.label}
                      title={`${field.label}${field.required ? " (Required)" : ""}`}
                      onFocus={() => onFocusField(field.name)}
                      onChange={(e) =>
                        onChangeAcroField(field.name, e.target.value, false)
                      }
                      onBlur={() =>
                        onChangeAcroField(field.name, strVal, true)
                      }
                      style={{
                        fontSize: `${fontPx}px`,
                        textAlign: field.alignment ?? "left",
                      }}
                      className={baseClasses}
                    />
                  )}
                </div>
              );
            }

            if (field.type === "checkbox") {
              const checked = Boolean(val);
              return (
                <button
                  key={widget.id}
                  ref={
                    isFirstWidget
                      ? (el) => registerFieldInputRef(field.name, el)
                      : undefined
                  }
                  type="button"
                  disabled={field.readOnly}
                  aria-label={field.label}
                  aria-pressed={checked}
                  title={`${field.label}${field.required ? " (Required)" : ""}`}
                  style={widgetStyle(widget.rect)}
                  onClick={(e) => {
                    if (activeTool !== "select") return;
                    e.stopPropagation();
                    onFocusField(field.name);
                    onChangeAcroField(field.name, !checked, true);
                  }}
                  className={`absolute z-10 flex items-center justify-center rounded-[2px] transition ${
                    isActive ? "ring-2 ring-blue-600 ring-offset-1" : ""
                  } ${
                    checked
                      ? "bg-blue-600 text-white"
                      : field.required
                      ? "bg-rose-50/75 ring-1 ring-rose-400 hover:bg-blue-100/70"
                      : "bg-blue-50/45 ring-1 ring-blue-400/70 hover:bg-blue-100/70"
                  }`}
                >
                  {checked && (
                    <svg
                      viewBox="0 0 16 16"
                      className="h-[82%] w-[82%]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="3 8.5 6.5 12 13 4.5" />
                    </svg>
                  )}
                </button>
              );
            }

            if (field.type === "radio") {
              const optionVal = widget.onValue ?? "";
              const isSelected = val === optionVal && optionVal !== "";
              return (
                <button
                  key={widget.id}
                  ref={
                    isFirstWidget
                      ? (el) => registerFieldInputRef(field.name, el)
                      : undefined
                  }
                  type="button"
                  disabled={field.readOnly}
                  aria-label={`${field.label}: ${optionVal}`}
                  aria-pressed={isSelected}
                  title={`${field.label}: ${optionVal}`}
                  style={widgetStyle(widget.rect)}
                  onClick={(e) => {
                    if (activeTool !== "select") return;
                    e.stopPropagation();
                    onFocusField(field.name);
                    onChangeAcroField(
                      field.name,
                      isSelected ? null : optionVal,
                      true
                    );
                  }}
                  className={`absolute z-10 flex items-center justify-center rounded-full transition ${
                    isActive ? "ring-2 ring-blue-600 ring-offset-1" : ""
                  } ${
                    isSelected
                      ? "bg-white ring-2 ring-blue-600"
                      : field.required && !val
                      ? "bg-rose-50/75 ring-1 ring-rose-400 hover:bg-blue-100/70"
                      : "bg-blue-50/50 ring-1 ring-blue-400/75 hover:bg-blue-100/70"
                  }`}
                >
                  {isSelected && (
                    <span
                      className="block rounded-full bg-blue-600"
                      style={{
                        width: Math.max(5, Math.min(boxW, boxH) * 0.55),
                        height: Math.max(5, Math.min(boxW, boxH) * 0.55),
                      }}
                    />
                  )}
                </button>
              );
            }

            if (field.type === "dropdown" || field.type === "optionlist") {
              const current = Array.isArray(val)
                ? val[0] ?? ""
                : typeof val === "string"
                ? val
                : "";
              return (
                <div
                  key={widget.id}
                  style={widgetStyle(widget.rect)}
                  className="absolute z-10"
                  onClick={(e) => {
                    if (activeTool !== "select") return;
                    e.stopPropagation();
                  }}
                >
                  <select
                    ref={
                      isFirstWidget
                        ? (el) => registerFieldInputRef(field.name, el)
                        : undefined
                    }
                    value={current}
                    disabled={field.readOnly}
                    aria-label={field.label}
                    title={field.label}
                    onFocus={() => onFocusField(field.name)}
                    onChange={(e) =>
                      onChangeAcroField(field.name, e.target.value, true)
                    }
                    style={{ fontSize: `${fontPx}px` }}
                    className={`h-full w-full px-1 outline-none ${
                      isActive
                        ? "bg-white ring-2 ring-blue-600 text-slate-900"
                        : "bg-white/95 ring-1 ring-blue-400/60 text-slate-900 hover:ring-blue-500"
                    }`}
                  >
                    <option value="">— Select —</option>
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              );
            }

            return null;
          })}

          {/* Custom User Overlays */}
          {overlays.map((overlay) => {
            const snapTargets: NormalizedRect[] = [
              ...overlays
                .filter((other) => other.id !== overlay.id)
                .map((other) => other.rect),
              ...visibleFieldsOnPage.map(({ widget }) => widget.rect),
            ];
            return (
              <OverlayItem
                key={overlay.id}
                overlay={overlay}
                pageWidthPx={pageWidthPx}
                pageHeightPx={pageHeightPx}
                scale={scale}
                selected={selectedOverlayId === overlay.id}
                autoEdit={autoEditOverlayId === overlay.id}
                snapTargets={snapTargets}
                onSnapGuidesChange={setActiveGuides}
                onConsumeAutoEdit={onConsumeAutoEdit}
                onSelect={() => onSelectOverlay(overlay.id)}
                onUpdate={onUpdateOverlay}
                onDuplicate={onDuplicateOverlay}
                onDelete={onDeleteOverlay}
                onTypeOver={onTypeOver}
              />
            );
          })}

          {/* Canva-style Smart Alignment Guidelines */}
          {activeGuides.map((g, idx) =>
            g.orientation === "vertical" ? (
              <div
                key={`vg-${idx}-${g.pos}`}
                style={{
                  left: `${g.pos * 100}%`,
                  top: `${g.start * 100}%`,
                  height: `${Math.max(0.01, g.end - g.start) * 100}%`,
                }}
                className={`pointer-events-none absolute z-40 -translate-x-1/2 ${
                  g.kind === "page-center"
                    ? "w-0 border-l border-dashed border-indigo-500"
                    : "w-px bg-pink-500 shadow-[0_0_2px_rgba(236,72,153,0.45)]"
                }`}
              />
            ) : (
              <div
                key={`hg-${idx}-${g.pos}`}
                style={{
                  top: `${g.pos * 100}%`,
                  left: `${g.start * 100}%`,
                  width: `${Math.max(0.01, g.end - g.start) * 100}%`,
                }}
                className={`pointer-events-none absolute z-40 -translate-y-1/2 ${
                  g.kind === "page-center"
                    ? "h-0 border-t border-dashed border-indigo-500"
                    : "h-px bg-pink-500 shadow-[0_0_2px_rgba(236,72,153,0.45)]"
                }`}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}
