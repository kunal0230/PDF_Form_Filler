"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Eraser,
  FileCheck2,
  FileCode2,
  FilePlus2,
  FileUp,
  FolderOpen,
  ListChecks,
  Maximize2,
  MoreVertical,
  MousePointer,
  PenTool,
  Redo2,
  ScanSearch,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { detectFieldsOnPage } from "@/lib/pdf/detectFields";
import { exportFilledPdf } from "@/lib/pdf/export";
import { inspectPdfDocument, PdfLoadError } from "@/lib/pdf/load";
import { generateSampleInteractiveForm } from "@/lib/pdf/samplePdf";
import type {
  AcroFieldValue,
  AcroFieldValues,
  LoadedPdfDocument,
  NormalizedRect,
  PageOverlay,
  ValidationIssue,
} from "@/lib/pdf/types";
import { isAcroFieldFilled, validateFormBeforeExport } from "@/lib/pdf/validation";
import {
  clearActiveDraft,
  loadActiveDraft,
  saveActiveDraft,
  type SavedDraft,
} from "@/lib/storage/drafts";
import {
  createInitialHistory,
  pushSnapshot,
  redoSnapshot,
  undoSnapshot,
  type HistoryState,
} from "@/lib/storage/history";
import {
  parseFormProfile,
  serializeFormProfile,
} from "@/lib/storage/jsonProfile";
import { ExportModal } from "./ExportModal";
import { FieldInspector } from "./FieldInspector";
import { MobileSelectionBar } from "./MobileSelectionBar";
import { PdfPageView, type ActiveTool } from "./PdfPageView";
import { SignatureModal } from "./SignatureModal";

function computeFitScale(pageWidthPt: number): number {
  if (typeof window === "undefined") return 1.1;
  const w = window.innerWidth;
  if (w < 768) {
    const avail = Math.max(260, w - 24);
    return Math.max(0.45, Math.min(1.25, Number((avail / pageWidthPt).toFixed(2))));
  }
  if (w < 1024) {
    const avail = Math.max(320, w - 368);
    return Math.max(0.55, Math.min(1.25, Number((avail / pageWidthPt).toFixed(2))));
  }
  const avail = Math.max(320, w - 520);
  return Math.max(0.65, Math.min(1.25, Number((avail / pageWidthPt).toFixed(2))));
}

function formatTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PdfWorkbench() {
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [docMeta, setDocMeta] = useState<LoadedPdfDocument | null>(null);
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);

  const [history, setHistory] = useState<HistoryState>(() =>
    createInitialHistory({ acroValues: {}, overlays: [], deletedFields: [] })
  );

  const [activeTool, setActiveTool] = useState<ActiveTool>("select");
  const [pendingSignature, setPendingSignature] = useState<{
    dataUrl: string;
    label?: string;
    aspectRatio?: number;
  } | null>(null);
  const [scale, setScale] = useState(1.15);
  const [currentPage, setCurrentPage] = useState(1);
  const [activeFieldName, setActiveFieldName] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [autoEditOverlayId, setAutoEditOverlayId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    type: "info" | "error" | "success";
    message: string;
  } | null>(null);

  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDetectingFields, setIsDetectingFields] = useState(false);
  const [dismissDetectBanner, setDismissDetectBanner] = useState(false);
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);

  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [isDragOver, setIsDragOver] = useState(false);

  const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const fieldInputRefs = useRef<Map<string, HTMLElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const lastCommittedSnapshotRef = useRef<string>("");
  const loadingTaskRef = useRef<{ destroy: () => Promise<void> } | null>(null);

  const acroValues = history.present.acroValues;
  const overlays = history.present.overlays;
  const deletedFields = useMemo(
    () => history.present.deletedFields ?? [],
    [history.present.deletedFields]
  );

  const showToast = useCallback(
    (type: "info" | "error" | "success", message: string) => {
      setToast({ type, message });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Check for existing draft in IndexedDB on mount
  useEffect(() => {
    loadActiveDraft().then((draft) => {
      if (draft && draft.pdfBytes && draft.pdfBytes.byteLength > 0) {
        setSavedDraft(draft);
      }
    });
  }, []);

  // Cleanup pdfjs loadingTask on unmount
  useEffect(() => {
    return () => {
      loadingTaskRef.current?.destroy().catch(() => {});
    };
  }, []);

  const loadDocumentFromBytes = useCallback(
    async (
      bytes: Uint8Array,
      fileName: string,
      restoredState?: {
        acroValues: AcroFieldValues;
        overlays: PageOverlay[];
        deletedFields?: string[];
      }
    ) => {
      setIsLoading(true);
      setLoadError(null);
      setExportWarnings([]);

      try {
        // Clone bytes before passing to pdfjs worker (pdfjs transfers/detaches the buffer!)
        const bytesCopyForInspect = new Uint8Array(bytes);
        const bytesCopyForPdfJs = new Uint8Array(bytes);

        const meta = await inspectPdfDocument(bytesCopyForInspect, fileName);

        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjsLib.getDocument({
          data: bytesCopyForPdfJs,
          standardFontDataUrl: undefined,
        });
        const prevTask = loadingTaskRef.current;
        loadingTaskRef.current = loadingTask;
        const proxy = await loadingTask.promise;
        prevTask?.destroy().catch(() => {});

        const initialAcro = restoredState?.acroValues ?? meta.initialValues;
        const initialOverlays = restoredState?.overlays ?? [];

        // Auto-fit scale nicely on phone, tablet, and desktop viewports
        const firstPageWidth = meta.pages[0]?.visualWidth ?? 612;
        const idealScale = computeFitScale(firstPageWidth);

        setPdfBytes(new Uint8Array(bytes));
        setDocMeta(meta);
        setPdfProxy(proxy);
        const initSnap = {
          acroValues: initialAcro,
          overlays: initialOverlays,
          deletedFields: restoredState?.deletedFields ?? [],
        };
        setHistory(createInitialHistory(initSnap));
        lastCommittedSnapshotRef.current = JSON.stringify(initSnap);
        setScale(idealScale);
        setCurrentPage(1);
        setActiveTool("select");
        setSelectedOverlayId(null);
        setActiveFieldName(null);
        setSavedDraft(null);
        setDismissDetectBanner(false);
      } catch (err) {
        if (err instanceof PdfLoadError) {
          setLoadError(err.message);
        } else {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Unable to load this PDF document."
          );
        }
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const handleFileSelected = useCallback(
    async (file: File) => {
      if (
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf")
      ) {
        setLoadError("Please select a valid .pdf file.");
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        setLoadError("PDF file is larger than 100 MB.");
        return;
      }
      const buffer = await file.arrayBuffer();
      await loadDocumentFromBytes(new Uint8Array(buffer), file.name);
    },
    [loadDocumentFromBytes]
  );

  const handleLoadSample = useCallback(async () => {
    const sampleBytes = await generateSampleInteractiveForm();
    await loadDocumentFromBytes(sampleBytes, "Sample-Contractor-Form-W9X.pdf");
    showToast("info", "Loaded 2-page interactive sample form.");
  }, [loadDocumentFromBytes, showToast]);

  const handleResumeDraft = useCallback(async () => {
    if (!savedDraft) return;
    await loadDocumentFromBytes(savedDraft.pdfBytes, savedDraft.fileName, {
      acroValues: savedDraft.acroValues,
      overlays: savedDraft.overlays,
      deletedFields: savedDraft.deletedFields ?? [],
    });
    showToast("success", `Resumed "${savedDraft.fileName}"`);
  }, [savedDraft, loadDocumentFromBytes, showToast]);

  // Auto-save active session to IndexedDB (debounced)
  useEffect(() => {
    if (!pdfBytes || !docMeta) return;
    const timer = setTimeout(async () => {
      setSaveStatus("saving");
      await saveActiveDraft({
        fingerprint: docMeta.fingerprint,
        fileName: docMeta.fileName,
        pdfBytes,
        acroValues,
        overlays,
        deletedFields,
      });
      setSaveStatus("saved");
    }, 800);
    return () => clearTimeout(timer);
  }, [pdfBytes, docMeta, acroValues, overlays, deletedFields]);

  // History updates
  const updateState = useCallback(
    (
      updater: (prev: {
        acroValues: AcroFieldValues;
        overlays: PageOverlay[];
        deletedFields?: string[];
      }) => {
        acroValues: AcroFieldValues;
        overlays: PageOverlay[];
        deletedFields?: string[];
      },
      commitHistory = true
    ) => {
      setHistory((prev) => {
        const nextPresent = updater(prev.present);
        if (!commitHistory) {
          return { ...prev, present: nextPresent };
        }
        const serialized = JSON.stringify(nextPresent);
        if (serialized === lastCommittedSnapshotRef.current) {
          return { ...prev, present: nextPresent };
        }
        lastCommittedSnapshotRef.current = serialized;
        return pushSnapshot(prev, nextPresent);
      });
    },
    []
  );

  const handleChangeAcroField = useCallback(
    (fieldName: string, value: AcroFieldValue, commitHistory = true) => {
      updateState(
        (prev) => ({
          ...prev,
          acroValues: {
            ...prev.acroValues,
            [fieldName]: value,
          },
        }),
        commitHistory
      );
    },
    [updateState]
  );

  const handlePlaceOverlayAt = useCallback(
    (pageIndex: number, normX: number, normY: number) => {
      if (!docMeta) return;
      const pageMeta = docMeta.pages[pageIndex];
      if (!pageMeta) return;

      const id = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      let newOverlay: PageOverlay | null = null;

      if (activeTool === "text" || activeTool === "date") {
        const w = Math.min(0.28, 180 / pageMeta.visualWidth);
        const h = Math.min(0.08, 28 / pageMeta.visualHeight);
        newOverlay = {
          id,
          type: activeTool,
          pageIndex,
          rect: {
            x: Math.min(1 - w, normX),
            y: Math.min(1 - h, Math.max(0, normY - h / 2)),
            width: w,
            height: h,
          },
          text: activeTool === "date" ? formatTodayIso() : "",
          placeholder: activeTool === "date" ? undefined : "Type here...",
          fontSize: 11,
          fontFamily: "sans",
          bold: false,
          color: "#0f172a",
          align: "left",
          whiteBackground: false,
        };
      } else if (activeTool === "checkmark" || activeTool === "cross") {
        const w = 16 / pageMeta.visualWidth;
        const h = 16 / pageMeta.visualHeight;
        newOverlay = {
          id,
          type: activeTool,
          pageIndex,
          rect: {
            x: Math.max(0, Math.min(1 - w, normX - w / 2)),
            y: Math.max(0, Math.min(1 - h, normY - h / 2)),
            width: w,
            height: h,
          },
          color: "#0f172a",
          strokeWidth: 1.8,
        };
      } else if (activeTool === "whiteout") {
        const w = Math.min(0.28, 160 / pageMeta.visualWidth);
        const h = Math.min(0.06, 24 / pageMeta.visualHeight);
        newOverlay = {
          id,
          type: "whiteout",
          pageIndex,
          rect: {
            x: Math.max(0, Math.min(1 - w, normX - w / 2)),
            y: Math.max(0, Math.min(1 - h, normY - h / 2)),
            width: w,
            height: h,
          },
          color: "#ffffff",
        };
      } else if (activeTool === "signature" && pendingSignature) {
        const aspect = Math.max(0.3, Math.min(8, pendingSignature.aspectRatio ?? 2.8));
        const targetWidthPt = Math.min(pageMeta.visualWidth * 0.34, 175);
        let boxW = targetWidthPt / pageMeta.visualWidth;
        let boxH = (targetWidthPt / aspect) / pageMeta.visualHeight;
        const maxH = 0.22;
        if (boxH > maxH) {
          const factor = maxH / boxH;
          boxH = maxH;
          boxW *= factor;
        }
        newOverlay = {
          id,
          type: "signature",
          pageIndex,
          rect: {
            x: Math.max(0, Math.min(1 - boxW, normX - boxW / 2)),
            y: Math.max(0, Math.min(1 - boxH, normY - boxH / 2)),
            width: boxW,
            height: boxH,
          },
          dataUrl: pendingSignature.dataUrl,
          label: pendingSignature.label,
        };
      }

      if (!newOverlay) return;

      updateState(
        (prev) => ({
          ...prev,
          overlays: [...prev.overlays, newOverlay!],
        }),
        true
      );
      setSelectedOverlayId(newOverlay.id);
      if (newOverlay.type === "text" || newOverlay.type === "date") {
        setAutoEditOverlayId(newOverlay.id);
      }
      setActiveTool("select");
    },
    [activeTool, docMeta, pendingSignature, updateState]
  );

  const handlePlaceRectOverlay = useCallback(
    (pageIndex: number, rect: NormalizedRect) => {
      const id = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const newOverlay: PageOverlay = {
        id,
        type: "whiteout",
        pageIndex,
        rect,
        color: "#ffffff",
      };
      updateState(
        (prev) => ({
          ...prev,
          overlays: [...prev.overlays, newOverlay],
        }),
        true
      );
      setSelectedOverlayId(id);
      setActiveTool("select");
    },
    [updateState]
  );

  const handleTypeOverWhiteout = useCallback(
    (whiteoutOverlay: PageOverlay) => {
      const id = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const textOverlay: PageOverlay = {
        id,
        type: "text",
        pageIndex: whiteoutOverlay.pageIndex,
        rect: {
          ...whiteoutOverlay.rect,
          height: Math.max(whiteoutOverlay.rect.height, 0.03),
        },
        text: "",
        placeholder: "Type here...",
        fontSize: 11,
        fontFamily: "sans",
        bold: false,
        color: "#0f172a",
        align: "left",
        whiteBackground: false,
      };
      updateState(
        (prev) => ({
          ...prev,
          overlays: [...prev.overlays, textOverlay],
        }),
        true
      );
      setSelectedOverlayId(id);
      setAutoEditOverlayId(id);
    },
    [updateState]
  );

  const handleDeleteAcroField = useCallback(
    (fieldName: string) => {
      updateState(
        (prev) => ({
          ...prev,
          deletedFields: Array.from(
            new Set([...(prev.deletedFields ?? []), fieldName])
          ),
        }),
        true
      );
      if (activeFieldName === fieldName) setActiveFieldName(null);
    },
    [activeFieldName, updateState]
  );

  const handleRestoreAcroField = useCallback(
    (fieldName: string) => {
      updateState(
        (prev) => ({
          ...prev,
          deletedFields: (prev.deletedFields ?? []).filter(
            (name) => name !== fieldName
          ),
        }),
        true
      );
    },
    [updateState]
  );

  const handleAutoDetectFields = useCallback(async () => {
    if (!pdfProxy || !docMeta || isDetectingFields) return;
    setIsDetectingFields(true);
    try {
      const pdfjsLib = await import("pdfjs-dist");
      const OPS = pdfjsLib.OPS as unknown as Record<string, number>;
      const detectedAll: PageOverlay[] = [];

      for (const pageMeta of docMeta.pages) {
        const page = await pdfProxy.getPage(pageMeta.pageIndex + 1);
        const existingRects: NormalizedRect[] = [
          ...docMeta.fields
            .filter((f) => !deletedFields.includes(f.name))
            .flatMap((f) =>
              f.widgets
                .filter((w) => w.pageIndex === pageMeta.pageIndex)
                .map((w) => w.rect)
            ),
          ...overlays
            .filter((o) => o.pageIndex === pageMeta.pageIndex)
            .map((o) => o.rect),
        ];
        const found = await detectFieldsOnPage(page, pageMeta, existingRects, OPS);
        detectedAll.push(...found);
      }

      if (detectedAll.length === 0) {
        showToast(
          "info",
          "No new blank boxes, lines, or checkboxes detected on this PDF."
        );
      } else {
        updateState(
          (prev) => ({
            ...prev,
            overlays: [...prev.overlays, ...detectedAll],
          }),
          true
        );
        setDismissDetectBanner(true);
        showToast(
          "success",
          `Detected ${detectedAll.length} fillable field(s). Click any box to type or check!`
        );
      }
    } catch {
      showToast("error", "Could not auto-detect fields on this PDF.");
    } finally {
      setIsDetectingFields(false);
    }
  }, [
    pdfProxy,
    docMeta,
    isDetectingFields,
    deletedFields,
    overlays,
    updateState,
    showToast,
  ]);

  const autoDetectedCount = useMemo(
    () =>
      overlays.filter(
        (o) =>
          (o.type === "text" ||
            o.type === "date" ||
            o.type === "checkmark" ||
            o.type === "cross") &&
          o.autoDetected
      ).length,
    [overlays]
  );

  const handleClearAutoDetected = useCallback(() => {
    updateState(
      (prev) => ({
        ...prev,
        overlays: prev.overlays.filter(
          (o) =>
            !(
              (o.type === "text" ||
                o.type === "date" ||
                o.type === "checkmark" ||
                o.type === "cross") &&
              o.autoDetected
            )
        ),
      }),
      true
    );
    setSelectedOverlayId(null);
    setAutoEditOverlayId(null);
    showToast("info", "Removed all auto-detected fields.");
  }, [updateState, showToast]);

  const handleUpdateOverlay = useCallback(
    (updated: PageOverlay, commitHistory = true) => {
      updateState(
        (prev) => ({
          ...prev,
          overlays: prev.overlays.map((o) =>
            o.id === updated.id ? updated : o
          ),
        }),
        commitHistory
      );
    },
    [updateState]
  );

  const handleDuplicateOverlay = useCallback(
    (overlay: PageOverlay) => {
      const id = `ov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const copy: PageOverlay = {
        ...overlay,
        id,
        rect: {
          ...overlay.rect,
          x: Math.min(1 - overlay.rect.width, overlay.rect.x + 0.025),
          y: Math.min(1 - overlay.rect.height, overlay.rect.y + 0.025),
        },
      };
      updateState(
        (prev) => ({
          ...prev,
          overlays: [...prev.overlays, copy],
        }),
        true
      );
      setSelectedOverlayId(id);
    },
    [updateState]
  );

  const handleDeleteOverlay = useCallback(
    (id: string) => {
      updateState(
        (prev) => ({
          ...prev,
          overlays: prev.overlays.filter((o) => o.id !== id),
        }),
        true
      );
      setSelectedOverlayId((curr) => (curr === id ? null : curr));
    },
    [updateState]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      const next = undoSnapshot(prev);
      lastCommittedSnapshotRef.current = JSON.stringify(next.present);
      return next;
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      const next = redoSnapshot(prev);
      lastCommittedSnapshotRef.current = JSON.stringify(next.present);
      return next;
    });
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    if (!docMeta) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        if (isEditingText) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (e.key === "Escape") {
        setActiveTool("select");
        setSelectedOverlayId(null);
        return;
      }

      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedOverlayId &&
        !isEditingText
      ) {
        e.preventDefault();
        handleDeleteOverlay(selectedOverlayId);
        return;
      }

      if (
        selectedOverlayId &&
        !isEditingText &&
        (e.key === "ArrowUp" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight")
      ) {
        const selectedOv = overlays.find((o) => o.id === selectedOverlayId);
        const pageMeta = selectedOv ? docMeta.pages[selectedOv.pageIndex] : null;
        if (!selectedOv || !pageMeta) return;
        e.preventDefault();
        const stepPt = e.shiftKey ? 8 : 1;
        const dx =
          e.key === "ArrowLeft"
            ? -stepPt / pageMeta.visualWidth
            : e.key === "ArrowRight"
            ? stepPt / pageMeta.visualWidth
            : 0;
        const dy =
          e.key === "ArrowUp"
            ? -stepPt / pageMeta.visualHeight
            : e.key === "ArrowDown"
            ? stepPt / pageMeta.visualHeight
            : 0;
        handleUpdateOverlay(
          {
            ...selectedOv,
            rect: {
              ...selectedOv.rect,
              x: Math.max(0, Math.min(1 - selectedOv.rect.width, selectedOv.rect.x + dx)),
              y: Math.max(0, Math.min(1 - selectedOv.rect.height, selectedOv.rect.y + dy)),
            },
          },
          true
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    docMeta,
    selectedOverlayId,
    overlays,
    handleUndo,
    handleRedo,
    handleDeleteOverlay,
    handleUpdateOverlay,
  ]);

  const scrollToPage = useCallback((pageIndex: number) => {
    const el = pageRefs.current.get(pageIndex);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      setCurrentPage(pageIndex + 1);
    }
  }, []);

  const handleJumpToField = useCallback(
    (fieldName: string, pageIndex: number) => {
      setActiveFieldName(fieldName);
      setSelectedOverlayId(null);
      scrollToPage(pageIndex);
      setTimeout(() => {
        const inputEl = fieldInputRefs.current.get(fieldName);
        inputEl?.focus();
      }, 220);
    },
    [scrollToPage]
  );

  const handleJumpToIssue = useCallback(
    (issue: ValidationIssue) => {
      if (issue.fieldName) {
        handleJumpToField(issue.fieldName, issue.pageIndex);
      } else {
        scrollToPage(issue.pageIndex);
      }
    },
    [handleJumpToField, scrollToPage]
  );

  // Validation & progress
  const validationIssues = useMemo(() => {
    if (!docMeta) return [];
    return validateFormBeforeExport(
      docMeta.fields,
      acroValues,
      overlays,
      deletedFields
    );
  }, [docMeta, acroValues, overlays, deletedFields]);

  const activeFieldCount = useMemo(() => {
    if (!docMeta) return 0;
    const del = new Set(deletedFields);
    return docMeta.fields.filter((f) => !del.has(f.name)).length;
  }, [docMeta, deletedFields]);

  const filledFieldCount = useMemo(() => {
    if (!docMeta) return 0;
    const del = new Set(deletedFields);
    return docMeta.fields.filter(
      (f) => !del.has(f.name) && isAcroFieldFilled(f, acroValues)
    ).length;
  }, [docMeta, acroValues, deletedFields]);

  const activeOverlayCount = useMemo(
    () =>
      overlays.filter((o) => {
        if (o.type === "text" || o.type === "date") {
          return o.text.trim().length > 0 || o.whiteBackground;
        }
        if (o.type === "checkmark" || o.type === "cross") {
          return o.checked !== false;
        }
        return true;
      }).length,
    [overlays]
  );
  const fieldsByPage = useMemo(() => {
    const map = new Map<
      number,
      Array<{
        field: LoadedPdfDocument["fields"][number];
        widget: LoadedPdfDocument["fields"][number]["widgets"][number];
      }>
    >();
    if (!docMeta) return map;
    for (const field of docMeta.fields) {
      for (const widget of field.widgets) {
        const arr = map.get(widget.pageIndex) ?? [];
        arr.push({ field, widget });
        map.set(widget.pageIndex, arr);
      }
    }
    return map;
  }, [docMeta]);

  const generateExportBytes = useCallback(
    async (options: { flatten: boolean; fileName: string }) => {
      if (!pdfBytes || !docMeta) return null;
      setIsExporting(true);
      setExportWarnings([]);
      try {
        const result = await exportFilledPdf(
          pdfBytes,
          docMeta.pages,
          acroValues,
          overlays,
          options,
          undefined,
          deletedFields
        );
        if (result.warnings.length > 0) {
          setExportWarnings(result.warnings);
        }
        return result.bytes;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to generate PDF.";
        showToast("error", msg);
        return null;
      } finally {
        setIsExporting(false);
      }
    },
    [pdfBytes, docMeta, acroValues, overlays, deletedFields, showToast]
  );

  const handleDownloadPdf = useCallback(
    async (options: { flatten: boolean; fileName: string }) => {
      const outBytes = await generateExportBytes(options);
      if (!outBytes) return;

      const copy = new Uint8Array(outBytes.byteLength);
      copy.set(outBytes);
      const blob = new Blob([copy.buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = options.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      showToast("success", `Downloaded ${options.fileName}`);
    },
    [generateExportBytes, showToast]
  );

  const handlePrintPdf = useCallback(
    async (options: { flatten: boolean; fileName: string }) => {
      const outBytes = await generateExportBytes(options);
      if (!outBytes) return;

      const copy = new Uint8Array(outBytes.byteLength);
      copy.set(outBytes);
      const blob = new Blob([copy.buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (win) {
        win.addEventListener("load", () => {
          win.focus();
          win.print();
        });
      } else {
        showToast(
          "info",
          "Pop-up blocked — allow pop-ups or download the PDF to print."
        );
      }
    },
    [generateExportBytes, showToast]
  );

  const handleExportJson = useCallback(() => {
    if (!docMeta) return;
    const json = serializeFormProfile(
      docMeta.fileName,
      docMeta.fingerprint,
      acroValues,
      overlays,
      deletedFields
    );
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${docMeta.fileName.replace(/\.pdf$/i, "")}.formdata.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast("success", "Exported form answers as JSON.");
  }, [docMeta, acroValues, overlays, deletedFields, showToast]);

  const handleImportJson = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = parseFormProfile(text);
      if ("error" in parsed) {
        showToast("error", parsed.error);
        return;
      }
      const { profile } = parsed;
      const maxPage = docMeta ? docMeta.pageCount : Infinity;
      const validOverlays = profile.overlays.filter(
        (o) => o.pageIndex >= 0 && o.pageIndex < maxPage
      );
      const skipped = profile.overlays.length - validOverlays.length;
      updateState(
        (prev) => ({
          acroValues: {
            ...prev.acroValues,
            ...profile.acroValues,
          },
          overlays: validOverlays,
          deletedFields: profile.deletedFields ?? [],
        }),
        true
      );
      if (skipped > 0) {
        showToast(
          "info",
          `Imported JSON (${skipped} overlay(s) skipped because this PDF has fewer pages).`
        );
      } else if (
        docMeta &&
        profile.fingerprint &&
        profile.fingerprint !== docMeta.fingerprint
      ) {
        showToast(
          "info",
          "Imported JSON from a different PDF — please verify field positions."
        );
      } else {
        showToast("success", "Imported form answers from JSON.");
      }
    },
    [docMeta, updateState, showToast]
  );

  const defaultExportName = useMemo(() => {
    if (!docMeta) return "filled-form.pdf";
    const base = docMeta.fileName.replace(/\.pdf$/i, "");
    return `${base}-filled.pdf`;
  }, [docMeta]);

  // ---------------------------------------------------------------------------
  // LANDING / UPLOAD SCREEN
  // ---------------------------------------------------------------------------
  if (!docMeta || !pdfProxy) {
    return (
      <div className="flex min-h-screen flex-col bg-gradient-to-b from-slate-50 via-white to-slate-100 text-slate-900">
        <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <FileCheck2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-slate-900">
                  PDF Form Filler
                </div>
                <div className="text-[11px] text-slate-500">
                  Zero-Upload Private Editor
                </div>
              </div>
            </div>
            <div className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 sm:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              100% Client-Side • Files Never Leave Your Browser
            </div>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-12">
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Fill Important PDF Forms Without Mistakes
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Supports interactive fillable PDFs (AcroForms) and flat/scanned PDFs.
              Type text, check boxes, sign, validate required fields, and export a
              flattened print-ready PDF directly in your browser.
            </p>
          </div>

          {savedDraft && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Resume previous form: {savedDraft.fileName}
                  </div>
                  <div className="text-xs text-slate-600">
                    Auto-saved {new Date(savedDraft.savedAt).toLocaleString()} •{" "}
                    {savedDraft.overlays.length} added item(s)
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await clearActiveDraft();
                    setSavedDraft(null);
                  }}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleResumeDraft}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
                >
                  Resume Editing
                </button>
              </div>
            </div>
          )}

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileSelected(file);
            }}
            className={`relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-10 text-center transition ${
              isDragOver
                ? "border-blue-600 bg-blue-50/70"
                : "border-slate-300 bg-white shadow-sm hover:border-blue-400"
            }`}
          >
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <FileUp className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              {isLoading ? "Loading & inspecting PDF..." : "Drop your PDF form here"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Interactive AcroForms, government/tax forms, applications, or scanned PDFs (up to 100 MB)
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50"
              >
                <FolderOpen className="h-4 w-4" />
                Choose PDF File
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleLoadSample}
                className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4 text-amber-500" />
                Try Sample Interactive Form
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
                e.target.value = "";
              }}
            />

            {loadError && (
              <div className="mt-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {loadError}
              </div>
            )}
          </div>

          {/* Trust & Feature Cards */}
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-900">
                Pre-Flight Verification
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Catches missing required fields, character limit overflows, and email typos before you download.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-900">
                Flattened or Editable Export
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Lock values & signatures permanently into the PDF for official submissions, or keep fields editable.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-900">
                Auto-Save & Undo History
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Drafts auto-save locally to IndexedDB with full Undo/Redo and reusable JSON data profiles.
              </p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // EDITOR WORKBENCH
  // ---------------------------------------------------------------------------
  const requiredUnfilledCount = validationIssues.filter(
    (i) => i.severity === "error"
  ).length;
  const selectedOverlay = selectedOverlayId
    ? overlays.find((o) => o.id === selectedOverlayId) ?? null
    : null;
  const selectedOverlayPageWidth = selectedOverlay
    ? docMeta.pages[selectedOverlay.pageIndex]?.visualWidth ?? 612
    : 612;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-100 text-slate-900">
      {/* Mobile Compact Header (< md) */}
      <header className="relative z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 py-2 shadow-2xs md:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <FileCheck2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-slate-900">
              {docMeta.fileName}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
              {docMeta.pageCount > 1 ? (
                <select
                  aria-label="Jump to page"
                  value={currentPage}
                  onChange={(e) => scrollToPage(Number(e.target.value) - 1)}
                  className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-700 outline-none"
                >
                  {docMeta.pages.map((p) => (
                    <option key={p.pageIndex} value={p.pageIndex + 1}>
                      Page {p.pageIndex + 1}/{docMeta.pageCount}
                    </option>
                  ))}
                </select>
              ) : (
                <span>1 page</span>
              )}
              {saveStatus === "saved" && (
                <span className="text-emerald-600">• Saved</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={history.past.length === 0}
            onClick={handleUndo}
            aria-label="Undo"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={history.future.length === 0}
            onClick={handleRedo}
            aria-label="Redo"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsMobileMoreOpen((v) => !v)}
            aria-label="More options"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <MoreVertical className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setExportWarnings([]);
              setIsExportModalOpen(true);
            }}
            className="flex h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-semibold text-white shadow-xs"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>Export</span>
            {requiredUnfilledCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                {requiredUnfilledCount}
              </span>
            )}
          </button>
        </div>

        {/* Mobile More Popover */}
        {isMobileMoreOpen && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setIsMobileMoreOpen(false)}
            />
            <div className="absolute top-12 right-2.5 z-50 w-56 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-2.5 py-2">
                <button
                  type="button"
                  onClick={() =>
                    setScale((s) => Math.max(0.4, Number((s - 0.15).toFixed(2))))
                  }
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-700"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="text-xs font-semibold text-slate-700">
                  {Math.round(scale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))
                  }
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-700"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScale(
                      computeFitScale(docMeta.pages[0]?.visualWidth ?? 612)
                    );
                    setIsMobileMoreOpen(false);
                  }}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700"
                >
                  Fit
                </button>
              </div>
              <button
                type="button"
                disabled={isDetectingFields}
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  handleAutoDetectFields();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-indigo-700 hover:bg-indigo-50"
              >
                <ScanSearch className="h-4 w-4" />
                {isDetectingFields ? "Detecting..." : "Auto-Detect Fields"}
              </button>
              {autoDetectedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    handleClearAutoDetected();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear Detected ({autoDetectedCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  handleExportJson();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileCode2 className="h-4 w-4" />
                Save Answers (JSON)
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  jsonInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FolderOpen className="h-4 w-4" />
                Load Answers (JSON)
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setDocMeta(null);
                  setPdfBytes(null);
                  setActiveTool("select");
                  loadActiveDraft().then((d) => setSavedDraft(d));
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FilePlus2 className="h-4 w-4" />
                Open Another PDF
              </button>
            </div>
          </>
        )}
      </header>

      {/* Desktop & Tablet Top Toolbar (md+) — preserves existing Desktop UI */}
      <header className="z-30 hidden flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 shadow-2xs md:flex">
        {/* Left: Brand & File Info */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <FileCheck2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="max-w-44 truncate text-xs font-semibold text-slate-900 sm:max-w-60"
                title={docMeta.fileName}
              >
                {docMeta.fileName}
              </span>
              <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline">
                {formatBytes(docMeta.fileSize)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-slate-500">
              <span>
                {docMeta.pageCount} {docMeta.pageCount === 1 ? "page" : "pages"}
              </span>
              {activeFieldCount > 0 && (
                <span>
                  • {filledFieldCount}/{activeFieldCount} fields filled
                </span>
              )}
              {saveStatus === "saved" && (
                <span className="flex items-center gap-0.5 text-emerald-600">
                  • <CheckCircle2 className="h-2.5 w-2.5" /> Saved locally
                </span>
              )}
              {saveStatus === "saving" && <span>• Saving draft...</span>}
            </div>
          </div>
        </div>

        {/* Center: Tools */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
          <ToolButton
            active={activeTool === "select"}
            onClick={() => setActiveTool("select")}
            icon={<MousePointer className="h-3.5 w-3.5" />}
            label="Fill / Select"
          />
          <ToolButton
            active={activeTool === "text"}
            onClick={() => setActiveTool("text")}
            icon={<Type className="h-3.5 w-3.5" />}
            label="Text"
          />
          <ToolButton
            active={activeTool === "date"}
            onClick={() => setActiveTool("date")}
            icon={<Calendar className="h-3.5 w-3.5" />}
            label="Date"
          />
          <ToolButton
            active={activeTool === "checkmark"}
            onClick={() => setActiveTool("checkmark")}
            icon={<Check className="h-3.5 w-3.5" />}
            label="Check"
          />
          <ToolButton
            active={activeTool === "cross"}
            onClick={() => setActiveTool("cross")}
            icon={<X className="h-3.5 w-3.5" />}
            label="Cross"
          />
          <ToolButton
            active={activeTool === "whiteout"}
            onClick={() => setActiveTool("whiteout")}
            icon={<Eraser className="h-3.5 w-3.5" />}
            label="Erase"
          />
          <ToolButton
            active={activeTool === "signature"}
            onClick={() => setIsSignatureModalOpen(true)}
            icon={<PenTool className="h-3.5 w-3.5" />}
            label="Sign"
          />

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            disabled={isDetectingFields}
            onClick={handleAutoDetectFields}
            title="Auto-detect blank lines, boxes, and checkboxes on flat PDFs"
            className="flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
          >
            <ScanSearch className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {isDetectingFields ? "Detecting..." : "Detect Fields"}
            </span>
          </button>

          {autoDetectedCount > 0 && (
            <button
              type="button"
              onClick={handleClearAutoDetected}
              title="Remove all auto-detected fields"
              className="flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                Clear Detected ({autoDetectedCount})
              </span>
            </button>
          )}

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            disabled={history.past.length === 0}
            onClick={handleUndo}
            title="Undo (Ctrl/Cmd+Z)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={history.future.length === 0}
            onClick={handleRedo}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.45, Number((s - 0.15).toFixed(2))))}
            title="Zoom out"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-10 text-center text-[11px] font-semibold text-slate-700">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
            title="Zoom in"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setScale(computeFitScale(docMeta.pages[0]?.visualWidth ?? 612))
            }
            title="Fit page width"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:text-slate-900 lg:hidden"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          {docMeta.pageCount > 1 && (
            <select
              aria-label="Jump to page"
              value={currentPage}
              onChange={(e) => scrollToPage(Number(e.target.value) - 1)}
              className="ml-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 outline-none lg:hidden"
            >
              {docMeta.pages.map((p) => (
                <option key={p.pageIndex} value={p.pageIndex + 1}>
                  P{p.pageIndex + 1}/{docMeta.pageCount}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Right: JSON Data, New File, Verify & Export */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportJson}
            title="Export answers as JSON backup"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 md:flex"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Save JSON
          </button>
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            title="Load answers from a JSON backup"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 md:flex"
          >
            Load JSON
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportJson(f);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            onClick={() => {
              setDocMeta(null);
              setPdfBytes(null);
              setActiveTool("select");
              loadActiveDraft().then((d) => setSavedDraft(d));
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            title="Open another PDF"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Open PDF</span>
          </button>

          <button
            type="button"
            onClick={() => setIsMobileInspectorOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 md:hidden"
          >
            Fields ({filledFieldCount}/{activeFieldCount})
          </button>

          <button
            type="button"
            onClick={() => {
              setExportWarnings([]);
              setIsExportModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            <FileCheck2 className="h-4 w-4" />
            Verify & Download
            {requiredUnfilledCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {requiredUnfilledCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Active Tool Helper Banner */}
      {activeTool !== "select" && (
        <div className="flex items-center justify-center gap-3 border-b border-blue-200 bg-blue-50 px-4 py-1.5 text-xs font-medium text-blue-900">
          <span>
            {activeTool === "signature"
              ? "Click anywhere on the PDF page to place your signature."
              : activeTool === "whiteout"
              ? "Click or drag across any text, box, or old field to erase / whiteout it."
              : `Click anywhere on the PDF page to place a ${activeTool}.`}
          </span>
          <button
            type="button"
            onClick={() => setActiveTool("select")}
            className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-300 hover:bg-blue-100"
          >
            Done (Esc)
          </button>
        </div>
      )}

      {/* Document warnings banner (e.g. XFA) */}
      {docMeta.warnings.length > 0 && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>{docMeta.warnings[0]}</span>
        </div>
      )}

      {/* Flat PDF Auto-Detect Prompt */}
      {docMeta.fields.length === 0 && !dismissDetectBanner && overlays.length === 0 && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-b border-indigo-200 bg-indigo-50/90 px-4 py-2 text-xs text-indigo-950">
          <span>
            No fillable AcroForm fields found — this looks like a flat PDF. Want
            to auto-detect blank lines, boxes, and checkboxes?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDetectingFields}
              onClick={handleAutoDetectFields}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white shadow-2xs hover:bg-indigo-700 disabled:opacity-50"
            >
              <ScanSearch className="h-3.5 w-3.5" />
              {isDetectingFields ? "Scanning..." : "Auto-Detect Fields"}
            </button>
            <button
              type="button"
              onClick={() => setDismissDetectBanner(true)}
              className="rounded px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Pane Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Page Navigator */}
        <aside className="hidden w-40 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="border-b border-slate-200 px-3 py-2.5 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Pages ({docMeta.pageCount})
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
            {docMeta.pages.map((p) => {
              const pFields = fieldsByPage.get(p.pageIndex)?.length ?? 0;
              const pOverlays = overlays.filter(
                (o) => o.pageIndex === p.pageIndex
              ).length;
              const isCurr = currentPage === p.pageIndex + 1;

              return (
                <button
                  key={p.pageIndex}
                  type="button"
                  onClick={() => scrollToPage(p.pageIndex)}
                  className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-2 text-left text-xs transition ${
                    isCurr
                      ? "border-blue-500 bg-blue-50/70 font-semibold text-blue-800"
                      : "border-slate-200 bg-slate-50/50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span>Page {p.pageIndex + 1}</span>
                  {(pFields > 0 || pOverlays > 0) && (
                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                      {pFields + pOverlays}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center PDF Pages Viewport */}
        <main
          ref={viewportContainerRef}
          className="flex-1 overflow-auto bg-slate-200/75 px-3 py-4 sm:px-6 sm:py-6 md:px-8"
        >
          <div className="mx-auto flex max-w-5xl flex-col gap-6 pb-32 sm:gap-8 md:pb-16">
            {docMeta.pages.map((pageMeta) => (
              <PdfPageView
                key={`${docMeta.fingerprint}-${pageMeta.pageIndex}`}
                pdfProxy={pdfProxy}
                pageMeta={pageMeta}
                scale={scale}
                fieldsOnPage={fieldsByPage.get(pageMeta.pageIndex) ?? []}
                deletedFields={deletedFields}
                acroValues={acroValues}
                overlays={overlays.filter(
                  (o) => o.pageIndex === pageMeta.pageIndex
                )}
                activeTool={activeTool}
                pendingSignature={pendingSignature}
                activeFieldName={activeFieldName}
                selectedOverlayId={selectedOverlayId}
                autoEditOverlayId={autoEditOverlayId}
                onConsumeAutoEdit={() => setAutoEditOverlayId(null)}
                onFocusField={(name) => {
                  setActiveFieldName(name);
                  setSelectedOverlayId(null);
                  const field = docMeta.fields.find((f) => f.name === name);
                  if (field?.widgets[0]) {
                    setCurrentPage(field.widgets[0].pageIndex + 1);
                  }
                }}
                onChangeAcroField={handleChangeAcroField}
                onPlaceOverlayAt={handlePlaceOverlayAt}
                onPlaceRectOverlay={handlePlaceRectOverlay}
                onSelectOverlay={(id) => {
                  setSelectedOverlayId(id);
                  if (id) setActiveFieldName(null);
                }}
                onUpdateOverlay={handleUpdateOverlay}
                onDuplicateOverlay={handleDuplicateOverlay}
                onDeleteOverlay={handleDeleteOverlay}
                onTypeOver={handleTypeOverWhiteout}
                registerPageRef={(idx, el) => {
                  if (el) pageRefs.current.set(idx, el);
                  else pageRefs.current.delete(idx);
                }}
                registerFieldInputRef={(name, el) => {
                  if (el) fieldInputRefs.current.set(name, el);
                  else fieldInputRefs.current.delete(name);
                }}
              />
            ))}
          </div>
        </main>

        {/* Right Field Inspector (Desktop) */}
        <div className="hidden md:flex">
          <FieldInspector
            fields={docMeta.fields}
            deletedFields={deletedFields}
            acroValues={acroValues}
            overlays={overlays}
            issues={validationIssues}
            activeFieldName={activeFieldName}
            selectedOverlayId={selectedOverlayId}
            onJumpToField={handleJumpToField}
            onChangeAcroField={handleChangeAcroField}
            onDeleteAcroField={handleDeleteAcroField}
            onRestoreAcroField={handleRestoreAcroField}
            onAutoDetectFields={handleAutoDetectFields}
            onClearAutoDetected={handleClearAutoDetected}
            isDetectingFields={isDetectingFields}
            onSelectOverlay={(id, pageIndex) => {
              setSelectedOverlayId(id);
              setActiveFieldName(null);
              scrollToPage(pageIndex);
            }}
            onDeleteOverlay={handleDeleteOverlay}
          />
        </div>

        {/* Mobile Field Inspector Drawer */}
        {isMobileInspectorOpen && (
          <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/40 md:hidden">
            <div
              className="flex-1"
              onClick={() => setIsMobileInspectorOpen(false)}
            />
            <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
                <span className="text-sm font-semibold text-slate-800">
                  Fields & Items
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileInspectorOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="Close fields drawer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <FieldInspector
                  fields={docMeta.fields}
                  deletedFields={deletedFields}
                  acroValues={acroValues}
                  overlays={overlays}
                  issues={validationIssues}
                  activeFieldName={activeFieldName}
                  selectedOverlayId={selectedOverlayId}
                  isMobileDrawer
                  onJumpToField={(name, pageIdx) => {
                    setIsMobileInspectorOpen(false);
                    handleJumpToField(name, pageIdx);
                  }}
                  onChangeAcroField={handleChangeAcroField}
                  onDeleteAcroField={handleDeleteAcroField}
                  onRestoreAcroField={handleRestoreAcroField}
                  onAutoDetectFields={handleAutoDetectFields}
                  onClearAutoDetected={handleClearAutoDetected}
                  isDetectingFields={isDetectingFields}
                  onSelectOverlay={(id, pageIndex) => {
                    setIsMobileInspectorOpen(false);
                    setSelectedOverlayId(id);
                    setActiveFieldName(null);
                    scrollToPage(pageIndex);
                  }}
                  onUpdateOverlay={handleUpdateOverlay}
                  onDeleteOverlay={handleDeleteOverlay}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Selected Overlay Controls + Thumb-Zone Bottom Dock (< md) */}
      <div className="z-30 shrink-0 md:hidden">
        {selectedOverlay && (
          <MobileSelectionBar
            overlay={selectedOverlay}
            pageWidthPt={selectedOverlayPageWidth}
            onUpdate={handleUpdateOverlay}
            onDuplicate={handleDuplicateOverlay}
            onDelete={handleDeleteOverlay}
            onTypeOver={handleTypeOverWhiteout}
            onDeselect={() => setSelectedOverlayId(null)}
          />
        )}
        <nav
          aria-label="Mobile editing tools"
          className="flex items-center justify-between gap-1 border-t border-slate-200 bg-white px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
        >
          <MobileDockButton
            active={activeTool === "select"}
            onClick={() => setActiveTool("select")}
            icon={<MousePointer className="h-4 w-4" />}
            label="Fill"
          />
          <MobileDockButton
            active={activeTool === "text"}
            onClick={() => setActiveTool("text")}
            icon={<Type className="h-4 w-4" />}
            label="Text"
          />
          <MobileDockButton
            active={activeTool === "date"}
            onClick={() => setActiveTool("date")}
            icon={<Calendar className="h-4 w-4" />}
            label="Date"
          />
          <MobileDockButton
            active={activeTool === "checkmark"}
            onClick={() => setActiveTool("checkmark")}
            icon={<Check className="h-4 w-4" />}
            label="Check"
          />
          <MobileDockButton
            active={activeTool === "whiteout"}
            onClick={() => setActiveTool("whiteout")}
            icon={<Eraser className="h-4 w-4" />}
            label="Erase"
          />
          <MobileDockButton
            active={activeTool === "signature"}
            onClick={() => setIsSignatureModalOpen(true)}
            icon={<PenTool className="h-4 w-4" />}
            label="Sign"
          />
          <button
            type="button"
            onClick={() => setIsMobileInspectorOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
          >
            <ListChecks className="h-4 w-4 text-blue-600" />
            <span>
              Fields{activeFieldCount > 0 ? ` ${filledFieldCount}/${activeFieldCount}` : ""}
            </span>
          </button>
        </nav>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-24 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-xl px-4 py-2.5 text-center text-xs font-semibold shadow-lg md:bottom-5 ${
            toast.type === "error"
              ? "bg-rose-600 text-white"
              : toast.type === "success"
              ? "bg-emerald-600 text-white"
              : "bg-slate-900 text-white"
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Signature Modal */}
      {isSignatureModalOpen && (
        <SignatureModal
          isOpen={isSignatureModalOpen}
          onClose={() => setIsSignatureModalOpen(false)}
          onSelectSignature={(dataUrl, label, aspectRatio) => {
            setPendingSignature({ dataUrl, label, aspectRatio });
            setActiveTool("signature");
          }}
        />
      )}

      {/* Verify & Export Modal */}
      {isExportModalOpen && (
        <ExportModal
          key={defaultExportName}
          isOpen={isExportModalOpen}
          defaultFileName={defaultExportName}
          issues={validationIssues}
          filledCount={filledFieldCount}
          totalFields={activeFieldCount}
          overlayCount={activeOverlayCount}
          isExporting={isExporting}
          exportWarnings={exportWarnings}
          onClose={() => setIsExportModalOpen(false)}
          onJumpToIssue={handleJumpToIssue}
          onDownload={handleDownloadPdf}
          onPrint={handlePrintPdf}
        />
      )}
    </div>
  );
}

function MobileDockButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium transition ${
        active
          ? "bg-blue-600 text-white shadow-2xs"
          : "text-slate-700 hover:bg-slate-100"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function ToolButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
        active
          ? "bg-blue-600 text-white shadow-2xs"
          : "text-slate-700 hover:bg-white hover:text-slate-900"
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
