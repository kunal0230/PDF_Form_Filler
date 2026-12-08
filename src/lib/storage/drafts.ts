import type { AcroFieldValues, PageOverlay } from "../pdf/types";

export interface SavedDraft {
  id: string; // always "active-draft" so only the latest active workspace is stored cleanly
  fingerprint: string;
  fileName: string;
  pdfBytes: Uint8Array;
  acroValues: AcroFieldValues;
  overlays: PageOverlay[];
  deletedFields?: string[];
  savedAt: number;
}

const DB_NAME = "pdf-form-filler-drafts";
const DB_VERSION = 1;
const STORE_NAME = "drafts";
const ACTIVE_KEY = "active-draft";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open error"));
  });
}

export async function saveActiveDraft(
  draft: Omit<SavedDraft, "id" | "savedAt">
): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: SavedDraft = {
        ...draft,
        id: ACTIVE_KEY,
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Draft save error"));
    });
    db.close();
  } catch {
    // Gracefully ignore storage failures in private browsing or restricted contexts
  }
}

export async function loadActiveDraft(): Promise<SavedDraft | null> {
  try {
    const db = await openDb();
    const record = await new Promise<SavedDraft | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as SavedDraft | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("Draft load error"));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearActiveDraft(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Draft clear error"));
    });
    db.close();
  } catch {
    // ignore
  }
}
