"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SearchOption {
  value: string;
  label: string;
}

/** Case-insensitive match: every word typed must appear in the label (any order). A fallback matches letters typed in order ("lnsprg" finds "Lens Progressive"). */
export function filterOptions(options: SearchOption[], query: string): SearchOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const words = q.split(/\s+/);
  const contains = options.filter((o) => {
    const l = o.label.toLowerCase();
    return words.every((w) => l.includes(w));
  });
  if (contains.length > 0) return contains;
  const letters = q.replace(/\s+/g, "");
  if (letters.length < 2) return [];
  return options.filter((o) => {
    const l = o.label.toLowerCase();
    let at = 0;
    for (const ch of letters) {
      at = l.indexOf(ch, at);
      if (at === -1) return false;
      at++;
    }
    return true;
  });
}

/**
 * A searchable dropdown (combobox): click or focus it to see every option, type to filter (contains, case-insensitive), use
 * ↑ ↓ + Enter to choose and Esc to close. The list opens right below the input, which also suits phones (input + filtered list).
 * `emptyLabel` adds a first row that clears the choice (value ""). Same look as the other inputs (`className`, default "input-sm").
 */
export default function SearchSelect({
  options,
  value,
  onChange,
  placeholder = "Select…",
  emptyLabel,
  ariaLabel,
  id,
  className = "input-sm",
  disabled = false,
  autoFocus = false,
  onCreateNew,
  createLabel = "item",
}: {
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string; // e.g. "— None —": a first row that picks ""
  ariaLabel?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Adds a "+ Create <kind> 'typed text'" row when nothing matches the typed text exactly: it creates the thing and it is selected. */
  onCreateNew?: (name: string) => Promise<{ id: string | number; name: string }>;
  createLabel?: string;
}) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  // rows: the optional "clear" row (only while nothing is typed), then the matches
  const typed = query.trim();
  // "+ Create variant 'xyz'" is the last row while the typed text is not exactly an existing option
  const canCreate = !!onCreateNew && typed.length > 0 && !options.some((o) => o.label.trim().toLowerCase() === typed.toLowerCase());
  const CREATE = "__create__";
  const rows: SearchOption[] = useMemo(() => {
    const base = emptyLabel && !typed ? [{ value: "", label: emptyLabel }, ...shown] : shown;
    return canCreate ? [...base, { value: CREATE, label: `+ Create ${createLabel} '${typed}'` }] : base;
  }, [emptyLabel, typed, shown, canCreate, createLabel]);

  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function openList() {
    if (disabled) return;
    setQuery("");
    // start on the current choice
    const idx = (emptyLabel ? 1 : 0) + options.findIndex((o) => o.value === value);
    setActive(value && idx >= (emptyLabel ? 1 : 0) ? idx : 0);
    setOpen(true);
  }
  function close() {
    setOpen(false);
    setQuery("");
  }
  async function create() {
    if (!onCreateNew || creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const made = await onCreateNew(typed);
      onChange(String(made.id));
      close();
    } catch (e) {
      setCreateError((e as Error).message || "Could not add it");
    } finally {
      setCreating(false);
    }
  }
  function choose(o: SearchOption | undefined) {
    if (!o) return;
    if (o.value === CREATE) {
      void create();
      return;
    }
    if (o.value !== value) onChange(o.value);
    close();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) openList();
      else setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openList();
      else setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault(); // never submits the form
      if (!open) openList();
      else choose(rows[active]);
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation(); // closes the list only, not a dialog around it
        close();
      }
    } else if (e.key === "Tab") {
      close();
    }
  }

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && rows.length > 0 ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="search"
        autoFocus={autoFocus}
        disabled={disabled || creating}
        className={`${className} pr-7 ${!open && selected ? "" : ""}`}
        placeholder={open && selected ? selected.label : placeholder}
        value={open ? query : selected?.label ?? ""}
        onFocus={(e) => {
          if (!open) openList();
          e.currentTarget.select();
        }}
        onClick={() => {
          if (!open) openList();
        }}
        onChange={(e) => {
          if (!open) setOpen(true);
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <span aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">▾</span>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={ariaLabel ? `${ariaLabel} options` : "Options"}
          className="absolute left-0 right-0 z-30 mt-1 max-h-56 min-w-[10rem] overflow-y-auto rounded-lg border border-gray-200 bg-white p-1 shadow-lg"
        >
          {rows.map((o, i) => (
            <li
              key={`${o.value}-${i}`}
              id={`${listId}-${i}`}
              data-i={i}
              role="option"
              aria-selected={o.value === value}
              className={`cursor-pointer rounded px-2 py-2 text-sm sm:py-1.5 ${i === active ? "bg-indigo-50" : "hover:bg-gray-50"} ${o.value === CREATE ? "font-semibold text-green-700" : o.value === value ? "font-semibold text-indigo-700" : o.value === "" ? "text-gray-500" : "text-gray-900"}`}
              onMouseDown={(e) => e.preventDefault()} // keep the input focused while clicking
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(o)}
            >
              {o.label}
            </li>
          ))}
          {rows.length === 0 && <li className="px-2 py-1.5 text-xs text-gray-400">No match for “{query}”</li>}
          {createError && <li className="px-2 py-1.5 text-xs text-red-600" role="alert">{createError}</li>}
        </ul>
      )}
    </div>
  );
}
