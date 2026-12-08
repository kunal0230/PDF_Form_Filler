"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  CircleDot,
  FileText,
  Layers,
  RotateCcw,
  ScanSearch,
  Search,
  Trash2,
  Type,
} from "lucide-react";
import { isAcroFieldFilled } from "@/lib/pdf/validation";
import type {
  AcroFieldValue,
  AcroFieldValues,
  AcroFormFieldInfo,
  PageOverlay,
  ValidationIssue,
} from "@/lib/pdf/types";

interface FieldInspectorProps {
  fields: AcroFormFieldInfo[];
  deletedFields: string[];
  acroValues: AcroFieldValues;
  overlays: PageOverlay[];
  issues: ValidationIssue[];
  activeFieldName: string | null;
  selectedOverlayId: string | null;
  onJumpToField: (fieldName: string, pageIndex: number) => void;
  onChangeAcroField: (
    fieldName: string,
    value: AcroFieldValue,
    commitHistory?: boolean
  ) => void;
  onDeleteAcroField: (fieldName: string) => void;
  onRestoreAcroField: (fieldName: string) => void;
  onAutoDetectFields?: () => void;
  onClearAutoDetected?: () => void;
  isDetectingFields?: boolean;
  onSelectOverlay: (id: string, pageIndex: number) => void;
  onDeleteOverlay: (id: string) => void;
}

type FilterMode = "all" | "unfilled" | "required";

export function FieldInspector({
  fields,
  deletedFields,
  acroValues,
  overlays,
  issues,
  activeFieldName,
  selectedOverlayId,
  onJumpToField,
  onChangeAcroField,
  onDeleteAcroField,
  onRestoreAcroField,
  onAutoDetectFields,
  onClearAutoDetected,
  isDetectingFields,
  onSelectOverlay,
  onDeleteOverlay,
}: FieldInspectorProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [tab, setTab] = useState<"fields" | "overlays">("fields");

  const deletedSet = useMemo(() => new Set(deletedFields), [deletedFields]);
  const activeFields = useMemo(
    () => fields.filter((f) => !deletedSet.has(f.name)),
    [fields, deletedSet]
  );

  const filteredFields = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeFields.filter((f) => {
      if (filter === "required" && !f.required) return false;
      if (filter === "unfilled" && isAcroFieldFilled(f, acroValues)) return false;
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)
      );
    });
  }, [activeFields, acroValues, filter, query]);

  const autoDetectedCount = useMemo(
    () =>
      overlays.filter(
        (o) => (o.type === "text" || o.type === "date" || o.type === "checkmark" || o.type === "cross") && o.autoDetected
      ).length,
    [overlays]
  );

  const filledCount = useMemo(
    () => activeFields.filter((f) => isAcroFieldFilled(f, acroValues)).length,
    [activeFields, acroValues]
  );

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;

  const fieldIcon = (type: AcroFormFieldInfo["type"]) => {
    switch (type) {
      case "checkbox":
        return <CheckSquare className="h-3.5 w-3.5 text-blue-600" />;
      case "radio":
        return <CircleDot className="h-3.5 w-3.5 text-indigo-600" />;
      case "dropdown":
      case "optionlist":
        return <ChevronDown className="h-3.5 w-3.5 text-violet-600" />;
      default:
        return <Type className="h-3.5 w-3.5 text-slate-500" />;
    }
  };

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
      {/* Header Tabs */}
      <div className="flex border-b border-slate-200 px-3 pt-2.5">
        <button
          type="button"
          onClick={() => setTab("fields")}
          className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition ${
            tab === "fields"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
          Form Fields ({filledCount}/{activeFields.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("overlays")}
          className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition ${
            tab === "overlays"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Added Items ({overlays.length})
        </button>
      </div>

      {tab === "fields" && (
        <>
          <div className="space-y-2 border-b border-slate-200 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search form fields..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="flex gap-1">
              {(["all", "unfilled", "required"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFilter(mode)}
                  className={`flex-1 rounded-md py-1 text-[11px] font-medium capitalize transition ${
                    filter === mode
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {activeFields.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center">
                <p className="text-xs font-medium text-slate-700">
                  No fillable AcroForm fields detected
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  This appears to be a flat or scanned PDF. Auto-detect lines,
                  boxes, and checkboxes, or use{" "}
                  <span className="font-semibold text-slate-700">Erase</span>,{" "}
                  <span className="font-semibold text-slate-700">Text</span>,{" "}
                  <span className="font-semibold text-slate-700">Check</span>, and{" "}
                  <span className="font-semibold text-slate-700">Sign</span>.
                </p>
                {onAutoDetectFields && (
                  <button
                    type="button"
                    disabled={isDetectingFields}
                    onClick={onAutoDetectFields}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-blue-700 disabled:opacity-50"
                  >
                    <ScanSearch className="h-3.5 w-3.5" />
                    {isDetectingFields ? "Scanning PDF..." : "Auto-Detect Fields"}
                  </button>
                )}
              </div>
            ) : filteredFields.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No fields match your filter.
              </p>
            ) : (
              filteredFields.map((field) => {
                const pageIndex = field.widgets[0]?.pageIndex ?? 0;
                const val = acroValues[field.name];
                const isActive = activeFieldName === field.name;
                const filled = isAcroFieldFilled(field, acroValues);

                return (
                  <div
                    key={field.name}
                    onClick={() => onJumpToField(field.name, pageIndex)}
                    className={`cursor-pointer rounded-xl border p-2.5 transition ${
                      isActive
                        ? "border-blue-500 bg-blue-50/40 ring-1 ring-blue-200"
                        : field.required && !filled
                        ? "border-rose-200 bg-rose-50/30 hover:border-rose-300"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {fieldIcon(field.type)}
                        <span
                          className="truncate text-xs font-medium text-slate-800"
                          title={field.name}
                        >
                          {field.label}
                        </span>
                        {field.required && (
                          <span
                            className="text-xs font-bold text-rose-600"
                            title="Required"
                          >
                            *
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          P{pageIndex + 1}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteAcroField(field.name);
                          }}
                          className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          title="Delete this form field"
                          aria-label={`Delete field ${field.label}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div onClick={(e) => e.stopPropagation()}>
                      {field.type === "text" && (
                        <>
                          {field.multiline ? (
                            <textarea
                              rows={2}
                              value={typeof val === "string" ? val : ""}
                              readOnly={field.readOnly}
                              maxLength={field.maxLength}
                              onChange={(e) =>
                                onChangeAcroField(field.name, e.target.value, false)
                              }
                              onBlur={() =>
                                onChangeAcroField(
                                  field.name,
                                  typeof val === "string" ? val : "",
                                  true
                                )
                              }
                              placeholder="Enter text..."
                              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500"
                            />
                          ) : (
                            <input
                              type={field.password ? "password" : "text"}
                              value={typeof val === "string" ? val : ""}
                              readOnly={field.readOnly}
                              maxLength={field.maxLength}
                              onChange={(e) =>
                                onChangeAcroField(field.name, e.target.value, false)
                              }
                              onBlur={() =>
                                onChangeAcroField(
                                  field.name,
                                  typeof val === "string" ? val : "",
                                  true
                                )
                              }
                              placeholder="Enter value..."
                              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500"
                            />
                          )}
                          {field.maxLength !== undefined && (
                            <div className="mt-0.5 text-right text-[10px] text-slate-400">
                              {(typeof val === "string" ? val : "").length}/
                              {field.maxLength}
                            </div>
                          )}
                        </>
                      )}

                      {field.type === "checkbox" && (
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            disabled={field.readOnly}
                            checked={Boolean(val)}
                            onChange={(e) =>
                              onChangeAcroField(field.name, e.target.checked, true)
                            }
                            className="rounded border-slate-300 text-blue-600"
                          />
                          {Boolean(val) ? "Checked" : "Unchecked"}
                        </label>
                      )}

                      {field.type === "radio" && (
                        <div className="flex flex-wrap gap-1.5">
                          {(field.options ?? []).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              disabled={field.readOnly}
                              onClick={() =>
                                onChangeAcroField(
                                  field.name,
                                  val === opt ? null : opt,
                                  true
                                )
                              }
                              className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                                val === opt
                                  ? "border-blue-600 bg-blue-600 text-white"
                                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}

                      {(field.type === "dropdown" || field.type === "optionlist") && (
                        <select
                          disabled={field.readOnly}
                          value={
                            Array.isArray(val)
                              ? val[0] ?? ""
                              : typeof val === "string"
                              ? val
                              : ""
                          }
                          onChange={(e) =>
                            onChangeAcroField(field.name, e.target.value, true)
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500"
                        >
                          <option value="">— Select —</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {deletedFields.length > 0 && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                  Deleted Fields ({deletedFields.length})
                </div>
                <div className="space-y-1">
                  {deletedFields.map((name) => {
                    const f = fields.find((x) => x.name === name);
                    return (
                      <div
                        key={name}
                        className="flex items-center justify-between gap-2 text-[11px] text-slate-600"
                      >
                        <span className="truncate">{f?.label ?? name}</span>
                        <button
                          type="button"
                          onClick={() => onRestoreAcroField(name)}
                          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium text-blue-600 hover:bg-blue-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Restore
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {tab === "overlays" && (
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {autoDetectedCount > 0 && onClearAutoDetected && (
            <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px]">
              <span className="font-medium text-indigo-900">
                {autoDetectedCount} auto-detected
              </span>
              <button
                type="button"
                onClick={onClearAutoDetected}
                className="rounded bg-white px-2 py-0.5 font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50"
              >
                Remove All
              </button>
            </div>
          )}
          {overlays.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No added text boxes, checkmarks, or signatures yet.
            </p>
          ) : (
            overlays.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectOverlay(item.id, item.pageIndex)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 transition ${
                  selectedOverlayId === item.id
                    ? "border-blue-500 bg-blue-50/40"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 capitalize">
                    <span>{item.type}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                      P{item.pageIndex + 1}
                    </span>
                  </div>
                  {(item.type === "text" || item.type === "date") && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {item.text || "(empty)"}
                    </p>
                  )}
                  {item.type === "signature" && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                      {item.label ?? "Signature"}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteOverlay(item.id);
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  title="Remove item"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Validation Footer */}
      <div className="border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px]">
        {errorCount === 0 && warningCount === 0 ? (
          <div className="flex items-center gap-1.5 font-medium text-emerald-700">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
            Ready to verify & export
          </div>
        ) : (
          <div className="space-y-1">
            {errorCount > 0 && (
              <div className="flex items-center gap-1.5 font-medium text-rose-700">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {errorCount} required {errorCount === 1 ? "field" : "fields"} unfilled
              </div>
            )}
            {warningCount > 0 && (
              <div className="flex items-center gap-1.5 font-medium text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {warningCount} {warningCount === 1 ? "warning" : "warnings"} to check
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
