"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Text input whose value reaches the page only once typing pauses.
 *
 * The list screens fetch from the API (and re-render a 1,000+ line client component)
 * whenever their search value changes. Keeping the keystrokes in local state here and
 * committing after `delay` ms means one request per pause instead of one per character,
 * and only the input re-renders while typing. Clearing the box commits at once.
 *
 * `value` stays the source of truth: when the page changes it (reset filters, URL),
 * the draft follows.
 */
export function useDebouncedInput(value: string, onCommit: (next: string) => void, delay = 300) {
  const [draft, setDraftState] = useState(value);
  const committed = useRef(value);
  const commitRef = useRef(onCommit);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    commitRef.current = onCommit;
  }, [onCommit]);

  // Outside changes (reset, URL) win over the draft; our own commits are ignored here.
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      window.clearTimeout(timer.current);
      setDraftState(value);
    }
  }, [value]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const setDraft = useCallback(
    (next: string) => {
      setDraftState(next);
      window.clearTimeout(timer.current);
      const commit = () => {
        committed.current = next;
        commitRef.current(next);
      };
      if (next === "") commit();
      else timer.current = window.setTimeout(commit, delay);
    },
    [delay]
  );

  return [draft, setDraft] as const;
}

/** A value that settles `delay` ms after its last change (for inputs a page owns itself). */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return settled;
}
