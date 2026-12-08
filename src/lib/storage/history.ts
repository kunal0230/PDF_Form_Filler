import type { AcroFieldValues, PageOverlay } from "../pdf/types";

export interface FormSnapshot {
  acroValues: AcroFieldValues;
  overlays: PageOverlay[];
  deletedFields?: string[];
}

export interface HistoryState {
  past: FormSnapshot[];
  present: FormSnapshot;
  future: FormSnapshot[];
}

const MAX_HISTORY = 60;

export function createInitialHistory(present: FormSnapshot): HistoryState {
  return {
    past: [],
    present,
    future: [],
  };
}

export function pushSnapshot(
  state: HistoryState,
  nextPresent: FormSnapshot
): HistoryState {
  const past = [...state.past, state.present];
  if (past.length > MAX_HISTORY) {
    past.shift();
  }
  return {
    past,
    present: nextPresent,
    future: [],
  };
}

export function undoSnapshot(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  return {
    past: nextPast,
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoSnapshot(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  const nextFuture = state.future.slice(1);
  return {
    past: [...state.past, state.present],
    present: next,
    future: nextFuture,
  };
}
