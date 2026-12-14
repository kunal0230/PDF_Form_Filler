"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eraser, PenTool, Trash2, Type, Upload, X } from "lucide-react";
import {
  deleteSignatureFromStorage,
  getSavedSignatures,
  saveSignatureToStorage,
  type SavedSignature,
} from "@/lib/storage/signatures";

interface SignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectSignature: (
    dataUrl: string,
    label?: string,
    aspectRatio?: number
  ) => void;
}

const INK_COLORS = [
  { name: "Black", hex: "#0f172a" },
  { name: "Ink Blue", hex: "#1e3a8a" },
  { name: "Slate", hex: "#334155" },
];

const SIGNATURE_FONTS = [
  { name: "Classic Script", css: "'Brush Script MT', 'Segoe Script', cursive", italic: true },
  { name: "Formal Serif", css: "Georgia, 'Times New Roman', serif", italic: true },
  { name: "Clean Cursive", css: "'Snell Roundhand', 'Apple Chancery', cursive", italic: false },
  { name: "Executive Sans", css: "system-ui, -apple-system, sans-serif", italic: false },
];

function trimTransparentCanvas(
  source: HTMLCanvasElement
): { dataUrl: string; aspectRatio: number } | null {
  const ctx = source.getContext("2d");
  if (!ctx) return null;
  const { width, height } = source;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const pad = 12;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

  const out = document.createElement("canvas");
  out.width = cropW;
  out.height = cropH;
  const outCtx = out.getContext("2d");
  if (!outCtx) return null;
  outCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return {
    dataUrl: out.toDataURL("image/png"),
    aspectRatio: cropW / Math.max(1, cropH),
  };
}

export function SignatureModal({
  isOpen,
  onClose,
  onSelectSignature,
}: SignatureModalProps) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [inkColor, setInkColor] = useState("#0f172a");
  const [hasDrawn, setHasDrawn] = useState(false);
  const [typedText, setTypedText] = useState("");
  const [fontIdx, setFontIdx] = useState(0);
  const [uploadPreview, setUploadPreview] = useState<{
    dataUrl: string;
    aspectRatio: number;
  } | null>(null);
  const [rawUploadDataUrl, setRawUploadDataUrl] = useState<string | null>(null);
  const [removeWhiteBg, setRemoveWhiteBg] = useState(true);
  const [saveForReuse, setSaveForReuse] = useState(true);
  const [savedList, setSavedList] = useState<SavedSignature[]>(() =>
    getSavedSignatures()
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isOpen || tab !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Initialize crisp high-res drawing surface
    if (canvas.width !== 960 || canvas.height !== 320) {
      canvas.width = 960;
      canvas.height = 320;
    }
  }, [isOpen, tab]);

  if (!isOpen) return null;

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    lastPointRef.current = pt;

    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) {
      ctx.fillStyle = inkColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      setHasDrawn(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;

    const pt = getCanvasPoint(e);
    const prev = lastPointRef.current;
    const midX = (prev.x + pt.x) / 2;
    const midY = (prev.y + pt.y) / 2;

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastPointRef.current = pt;
    setHasDrawn(true);
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    lastPointRef.current = null;
  };

  const renderTypedSignatureDataUrl = (): {
    dataUrl: string;
    aspectRatio: number;
  } | null => {
    const text = typedText.trim();
    if (!text) return null;
    const offscreen = document.createElement("canvas");
    offscreen.width = 960;
    offscreen.height = 280;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;

    const fontChoice = SIGNATURE_FONTS[fontIdx] ?? SIGNATURE_FONTS[0];
    let size = 112;
    ctx.font = `${fontChoice.italic ? "italic " : ""}${size}px ${fontChoice.css}`;
    while (ctx.measureText(text).width > 860 && size > 36) {
      size -= 6;
      ctx.font = `${fontChoice.italic ? "italic " : ""}${size}px ${fontChoice.css}`;
    }

    ctx.fillStyle = inkColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(text, offscreen.width / 2, offscreen.height / 2);

    return trimTransparentCanvas(offscreen);
  };

  const renderUploadPreview = (rawSrc: string, stripWhite: boolean) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);

      if (stripWhite) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          if (r > 218 && g > 218 && b > 218) {
            d[i + 3] = 0;
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const trimmed = trimTransparentCanvas(c);
      setUploadPreview(
        trimmed ?? {
          dataUrl: c.toDataURL("image/png"),
          aspectRatio: w / Math.max(1, h),
        }
      );
    };
    img.onerror = () => setUploadError("Could not decode the uploaded image.");
    img.src = rawSrc;
  };

  const processUploadedFile = (file: File) => {
    setUploadError(null);
    if (!file.type.startsWith("image/")) {
      setUploadError("Please upload a PNG or JPEG image file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Image must be under 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      setRawUploadDataUrl(src);
      renderUploadPreview(src, removeWhiteBg);
    };
    reader.readAsDataURL(file);
  };

  const handleConfirm = () => {
    let resolved: { dataUrl: string; aspectRatio: number } | null = null;
    let label = "Signature";

    if (tab === "draw") {
      if (!canvasRef.current || !hasDrawn) return;
      resolved = trimTransparentCanvas(canvasRef.current);
      label = "Drawn Signature";
    } else if (tab === "type") {
      resolved = renderTypedSignatureDataUrl();
      label = typedText.trim() || "Typed Signature";
    } else {
      resolved = uploadPreview;
      label = "Uploaded Signature";
    }

    if (!resolved) return;
    if (saveForReuse) {
      setSavedList(saveSignatureToStorage(label, resolved.dataUrl));
    }
    onSelectSignature(resolved.dataUrl, label, resolved.aspectRatio);
    onClose();
  };

  const canApply =
    (tab === "draw" && hasDrawn) ||
    (tab === "type" && typedText.trim().length > 0) ||
    (tab === "upload" && uploadPreview !== null);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Create or choose signature"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-3.5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Add Signature or Initials
            </h2>
            <p className="text-xs text-slate-500">
              Processed locally in your browser — never uploaded anywhere.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close signature modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Saved signatures strip */}
        {savedList.length > 0 && (
          <div className="border-b border-slate-200 bg-slate-50/80 px-5 py-3">
            <div className="mb-2 text-xs font-medium text-slate-600">
              Saved Signatures (click to place)
            </div>
            <div className="flex flex-wrap gap-2">
              {savedList.map((sig) => (
                <div
                  key={sig.id}
                  className="group relative flex items-center rounded-lg border border-slate-200 bg-white p-1.5 shadow-2xs hover:border-blue-500"
                >
                  <button
                    type="button"
                    onClick={() => {
                      const img = new Image();
                      img.onload = () => {
                        onSelectSignature(
                          sig.dataUrl,
                          sig.label,
                          img.naturalWidth / Math.max(1, img.naturalHeight)
                        );
                        onClose();
                      };
                      img.onerror = () => {
                        onSelectSignature(sig.dataUrl, sig.label);
                        onClose();
                      };
                      img.src = sig.dataUrl;
                    }}
                    className="flex h-10 w-28 items-center justify-center overflow-hidden"
                    title={`Use ${sig.label}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sig.dataUrl}
                      alt={sig.label}
                      className="max-h-9 max-w-26 object-contain"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavedList(deleteSignatureFromStorage(sig.id))}
                    className="ml-1 rounded p-1 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-red-50 hover:text-red-600"
                    title="Delete saved signature"
                    aria-label="Delete saved signature"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mode tabs + Ink Color */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-2.5">
          <div className="flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("draw")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "draw"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              Draw
            </button>
            <button
              type="button"
              onClick={() => setTab("type")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "type"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Type className="h-3.5 w-3.5" />
              Type
            </button>
            <button
              type="button"
              onClick={() => setTab("upload")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                tab === "upload"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Image
            </button>
          </div>

          {tab !== "upload" && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Ink:</span>
              {INK_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setInkColor(c.hex)}
                  className={`h-6 w-6 rounded-full border-2 transition ${
                    inkColor === c.hex
                      ? "scale-110 border-blue-500 ring-2 ring-blue-200"
                      : "border-slate-300"
                  }`}
                  style={{ backgroundColor: c.hex }}
                  title={c.name}
                  aria-label={`Ink color ${c.name}`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Tab content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {tab === "draw" && (
            <div>
              <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="h-44 w-full cursor-crosshair touch-none"
                />
                {!hasDrawn && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                    <span className="text-sm font-medium">
                      Sign here using mouse, trackpad, or touch
                    </span>
                  </div>
                )}
                <div className="pointer-events-none absolute right-8 bottom-7 left-8 border-b border-slate-300/80" />
              </div>
              <div className="mt-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Clear Pad
                </button>
              </div>
            </div>
          )}

          {tab === "type" && (
            <div className="space-y-3">
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Type your full name or initials..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-sm"
                autoFocus
              />
              <div className="grid grid-cols-2 gap-2.5">
                {SIGNATURE_FONTS.map((f, idx) => (
                  <button
                    key={f.name}
                    type="button"
                    onClick={() => setFontIdx(idx)}
                    className={`flex h-20 flex-col items-center justify-center rounded-xl border p-2 transition ${
                      fontIdx === idx
                        ? "border-blue-600 bg-blue-50/40 ring-2 ring-blue-100"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <span
                      className="max-w-full truncate text-2xl"
                      style={{
                        fontFamily: f.css,
                        fontStyle: f.italic ? "italic" : "normal",
                        color: inkColor,
                      }}
                    >
                      {typedText.trim() || "Jane Doe"}
                    </span>
                    <span className="mt-1 text-[10px] font-medium text-slate-400">
                      {f.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "upload" && (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:border-blue-400 hover:bg-blue-50/30">
                <Upload className="mb-2 h-6 w-6 text-slate-400" />
                <span className="text-sm font-medium text-slate-700">
                  Choose PNG or JPG signature image
                </span>
                <span className="mt-0.5 text-xs text-slate-500">
                  White paper backgrounds can be removed automatically
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) processUploadedFile(file);
                  }}
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={removeWhiteBg}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRemoveWhiteBg(next);
                    if (rawUploadDataUrl) {
                      renderUploadPreview(rawUploadDataUrl, next);
                    }
                  }}
                  className="rounded border-slate-300 text-blue-600"
                />
                Auto-remove light/white background (make transparent)
              </label>

              {uploadError && (
                <p className="text-xs font-medium text-red-600">{uploadError}</p>
              )}

              {uploadPreview && (
                <div className="flex h-28 items-center justify-center rounded-xl border border-slate-200 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={uploadPreview.dataUrl}
                    alt="Uploaded signature preview"
                    className="max-h-24 object-contain"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={saveForReuse}
              onChange={(e) => setSaveForReuse(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Save signature in this browser for reuse
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={handleConfirm}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Use Signature (Click Page to Place)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
