import type { PDFFont } from "pdf-lib";

let cachedRegularBytes: Uint8Array | null = null;
let cachedBoldBytes: Uint8Array | null = null;

export interface FontBytesBundle {
  regular: Uint8Array;
  bold: Uint8Array;
}

/**
 * Fetches LiberationSans Regular & Bold TTF bytes from public/fonts in the browser.
 * Caches in memory across exports.
 */
export async function loadBrowserFontBytes(): Promise<FontBytesBundle> {
  if (cachedRegularBytes && cachedBoldBytes) {
    return { regular: cachedRegularBytes, bold: cachedBoldBytes };
  }

  const [regRes, boldRes] = await Promise.all([
    fetch("/fonts/LiberationSans-Regular.ttf"),
    fetch("/fonts/LiberationSans-Bold.ttf"),
  ]);

  if (!regRes.ok || !boldRes.ok) {
    throw new Error("Failed to load bundled PDF Unicode fonts");
  }

  cachedRegularBytes = new Uint8Array(await regRes.arrayBuffer());
  cachedBoldBytes = new Uint8Array(await boldRes.arrayBuffer());

  return { regular: cachedRegularBytes, bold: cachedBoldBytes };
}

/**
 * Checks whether a string can be encoded by the given pdf-lib PDFFont.
 * If any character cannot be encoded (e.g. an unsupported emoji), replaces unsupported
 * characters with '?' (or common ASCII equivalents) and returns { text, replacedCount }.
 */
const COMMON_CHAR_FALLBACKS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u2013": "-",
  "\u2014": "--",
  "\u2026": "...",
  "\u00A0": " ",
  "\u200B": "",
  "\u200C": "",
  "\u200D": "",
  "\uFEFF": "",
  "\u2713": "v",
  "\u2714": "v",
};

const fontCharSetCache = new WeakMap<PDFFont, Set<number>>();

function getSupportedCodePoints(font: PDFFont): Set<number> {
  let set = fontCharSetCache.get(font);
  if (!set) {
    set = new Set(font.getCharacterSet());
    fontCharSetCache.set(font, set);
  }
  return set;
}

export function sanitizeTextForFont(
  input: string,
  font: PDFFont
): { text: string; replacedCount: number } {
  if (!input) return { text: "", replacedCount: 0 };

  const supported = getSupportedCodePoints(font);
  let result = "";
  let replacedCount = 0;
  let allSupported = true;

  for (const ch of input) {
    if (ch === "\n" || ch === "\r" || ch === "\t") {
      if (ch === "\r") {
        allSupported = false;
        continue;
      }
      if (ch === "\t") {
        allSupported = false;
        result += "    ";
        continue;
      }
      result += "\n";
      continue;
    }

    const cp = ch.codePointAt(0);
    if (cp !== undefined && supported.has(cp)) {
      result += ch;
      continue;
    }

    allSupported = false;
    const fallback = COMMON_CHAR_FALLBACKS[ch];
    if (fallback !== undefined) {
      const canFallback = Array.from(fallback).every((fc) => {
        const fcp = fc.codePointAt(0);
        return fcp !== undefined && supported.has(fcp);
      });
      if (canFallback) {
        result += fallback;
        continue;
      }
    }

    result += "?";
    replacedCount += 1;
  }

  return { text: allSupported ? input : result, replacedCount };
}

export function hexToRgbComponents(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16) / 255,
      g: parseInt(clean.slice(2, 4), 16) / 255,
      b: parseInt(clean.slice(4, 6), 16) / 255,
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16) / 255,
      g: parseInt(clean[1] + clean[1], 16) / 255,
      b: parseInt(clean[2] + clean[2], 16) / 255,
    };
  }
  return { r: 0.06, g: 0.09, b: 0.16 };
}
