export type AcroFieldType =
  | "text"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "optionlist";

export interface NormalizedRect {
  /** Left edge in [0, 1] relative to visually rendered page width */
  x: number;
  /** Top edge in [0, 1] relative to visually rendered page height */
  y: number;
  /** Width in [0, 1] relative to visually rendered page width */
  width: number;
  /** Height in [0, 1] relative to visually rendered page height */
  height: number;
}

export interface AcroWidgetPlacement {
  id: string;
  pageIndex: number; // 0-based
  rect: NormalizedRect;
  /** For radio groups, the option value this specific widget represents */
  onValue?: string;
}

export interface AcroFormFieldInfo {
  name: string;
  type: AcroFieldType;
  label: string;
  required: boolean;
  readOnly: boolean;
  multiline: boolean;
  password: boolean;
  maxLength?: number;
  fontSize?: number;
  alignment?: "left" | "center" | "right";
  options?: string[];
  isEditable?: boolean;
  isMultiselect?: boolean;
  widgets: AcroWidgetPlacement[];
}

export type AcroFieldValue = string | boolean | string[] | null;

export type AcroFieldValues = Record<string, AcroFieldValue>;

export type OverlayType =
  | "text"
  | "checkmark"
  | "cross"
  | "signature"
  | "date"
  | "whiteout";

export type OverlayFontFamily = "sans" | "serif" | "mono";

export interface BaseOverlay {
  id: string;
  type: OverlayType;
  pageIndex: number; // 0-based
  rect: NormalizedRect;
}

export interface TextOverlay extends BaseOverlay {
  type: "text" | "date";
  text: string;
  placeholder?: string;
  autoDetected?: boolean;
  fontSize: number; // in PDF points
  fontFamily: OverlayFontFamily;
  bold: boolean;
  color: string; // hex e.g. #0f172a
  align: "left" | "center" | "right";
  whiteBackground: boolean;
}

export interface MarkOverlay extends BaseOverlay {
  type: "checkmark" | "cross";
  color: string;
  strokeWidth: number;
  /** Undefined or true = drawn; false = empty detected checkbox waiting to be clicked */
  checked?: boolean;
  autoDetected?: boolean;
  label?: string;
}

export interface SignatureOverlay extends BaseOverlay {
  type: "signature";
  /** PNG data URL */
  dataUrl: string;
  label?: string;
}

export interface WhiteoutOverlay extends BaseOverlay {
  type: "whiteout";
  color: string; // e.g. "#ffffff" or "#0f172a" for redaction
}

export type PageOverlay =
  | TextOverlay
  | MarkOverlay
  | SignatureOverlay
  | WhiteoutOverlay;

export interface PdfPageMeta {
  pageIndex: number;
  /** Visual width in PDF points (after rotation) */
  visualWidth: number;
  /** Visual height in PDF points (after rotation) */
  visualHeight: number;
  /** Raw CropBox (or MediaBox) in PDF user space */
  cropBox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /** Page rotation in degrees (0, 90, 180, 270) */
  rotation: 0 | 90 | 180 | 270;
}

export interface LoadedPdfDocument {
  fileName: string;
  fileSize: number;
  fingerprint: string;
  pageCount: number;
  pages: PdfPageMeta[];
  fields: AcroFormFieldInfo[];
  initialValues: AcroFieldValues;
  hasXfa: boolean;
  warnings: string[];
}

export interface ValidationIssue {
  id: string;
  severity: "error" | "warning";
  fieldName?: string;
  pageIndex: number;
  message: string;
}

export interface ExportOptions {
  flatten: boolean;
  fileName: string;
}

export interface ExportResult {
  bytes: Uint8Array;
  warnings: string[];
}
