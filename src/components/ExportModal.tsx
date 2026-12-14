"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  Printer,
  Unlock,
  X,
} from "lucide-react";
import type { ValidationIssue } from "@/lib/pdf/types";

interface ExportModalProps {
  isOpen: boolean;
  defaultFileName: string;
  issues: ValidationIssue[];
  filledCount: number;
  totalFields: number;
  overlayCount: number;
  isExporting: boolean;
  exportWarnings: string[];
  onClose: () => void;
  onJumpToIssue: (issue: ValidationIssue) => void;
  onDownload: (options: { flatten: boolean; fileName: string }) => Promise<void>;
  onPrint: (options: { flatten: boolean; fileName: string }) => Promise<void>;
}

export function ExportModal({
  isOpen,
  defaultFileName,
  issues,
  filledCount,
  totalFields,
  overlayCount,
  isExporting,
  exportWarnings,
  onClose,
  onJumpToIssue,
  onDownload,
  onPrint,
}: ExportModalProps) {
  const [flatten, setFlatten] = useState(true);
  const [fileName, setFileName] = useState(defaultFileName);
  const [acknowledgeErrors, setAcknowledgeErrors] = useState(false);

  if (!isOpen) return null;

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const blockedByRequired = errors.length > 0 && !acknowledgeErrors;

  const safeName = (fileName.trim() || defaultFileName).endsWith(".pdf")
    ? fileName.trim() || defaultFileName
    : `${fileName.trim() || defaultFileName}.pdf`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Verify and export PDF"
    >
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Verify & Export PDF
              </h2>
              <p className="text-xs text-slate-500">
                Pre-flight check before generating your final document
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close export modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Summary */}
          <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
            <div>
              <div className="text-lg font-bold text-slate-900">
                {filledCount}/{totalFields}
              </div>
              <div className="text-[11px] text-slate-500">Form Fields Filled</div>
            </div>
            <div>
              <div className="text-lg font-bold text-slate-900">{overlayCount}</div>
              <div className="text-[11px] text-slate-500">Added Overlays</div>
            </div>
            <div>
              <div
                className={`text-lg font-bold ${
                  errors.length > 0 ? "text-rose-600" : "text-emerald-600"
                }`}
              >
                {errors.length}
              </div>
              <div className="text-[11px] text-slate-500">Required Missing</div>
            </div>
          </div>

          {/* Issues list */}
          {issues.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-3 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              All validation checks passed. No missing required fields or format issues found.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                Verification Checklist (click an item to jump & fix)
              </div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {errors.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => {
                      onJumpToIssue(issue);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-left text-xs text-rose-800 transition hover:bg-rose-100/70"
                  >
                    <span className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                      {issue.message}
                    </span>
                    <span className="shrink-0 font-semibold text-rose-700">
                      Page {issue.pageIndex + 1} →
                    </span>
                  </button>
                ))}
                {warnings.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => {
                      onJumpToIssue(issue);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-left text-xs text-amber-900 transition hover:bg-amber-100/70"
                  >
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                      {issue.message}
                    </span>
                    <span className="shrink-0 font-semibold text-amber-800">
                      Page {issue.pageIndex + 1} →
                    </span>
                  </button>
                ))}
              </div>
              {errors.length > 0 && (
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={acknowledgeErrors}
                    onChange={(e) => setAcknowledgeErrors(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Export anyway with {errors.length} unfilled required{" "}
                  {errors.length === 1 ? "field" : "fields"}
                </label>
              )}
            </div>
          )}

          {/* Output mode */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700">Output Mode</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFlatten(true)}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  flatten
                    ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Flattened PDF (Recommended)
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                    Locks all values & signatures into the page so they look identical everywhere and cannot be accidentally altered.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFlatten(false)}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                  !flatten
                    ? "border-blue-600 bg-blue-50/50 ring-1 ring-blue-600"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <Unlock className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Editable PDF
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                    Keeps form fields interactive so you or a recipient can continue editing in Preview or Acrobat.
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Filename */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Output Filename
            </label>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-xs"
            />
          </div>

          {exportWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="font-semibold">Export Notes:</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {exportWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5 sm:py-3.5">
          <button
            type="button"
            disabled={blockedByRequired || isExporting}
            onClick={() => onPrint({ flatten, fileName: safeName })}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Printer className="h-4 w-4" />
            Print Ready
          </button>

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
              disabled={blockedByRequired || isExporting}
              onClick={() => onDownload({ flatten, fileName: safeName })}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Download className="h-4 w-4" />
              {isExporting ? "Generating PDF..." : "Download PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
