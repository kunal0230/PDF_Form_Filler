export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  createdAt: number;
}

const STORAGE_KEY = "pdf_form_filler_saved_signatures_v1";
const MAX_SAVED = 6;

export function getSavedSignatures(): SavedSignature[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSignature =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.dataUrl === "string" &&
        item.dataUrl.startsWith("data:image/")
    );
  } catch {
    return [];
  }
}

export function saveSignatureToStorage(label: string, dataUrl: string): SavedSignature[] {
  const existing = getSavedSignatures().filter((s) => s.dataUrl !== dataUrl);
  const next: SavedSignature[] = [
    {
      id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      label: label.trim() || "My Signature",
      dataUrl,
      createdAt: Date.now(),
    },
    ...existing,
  ].slice(0, MAX_SAVED);

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function deleteSignatureFromStorage(id: string): SavedSignature[] {
  const next = getSavedSignatures().filter((s) => s.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
