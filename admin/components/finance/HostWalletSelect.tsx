"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import { listWalletOptions } from "@/lib/actions/finance";
import { unwrap } from "@/lib/actions/result";
import type { HostType, HostWallet } from "@/lib/types";
import { formatDzd } from "@/lib/utils/format";

const HOST_TYPES: readonly HostType[] = ["individual", "agency", "hotel", "hostel"];

export function walletOptionLabel(w: HostWallet): string {
  return w.businessName && w.businessName !== w.ownerName ? `${w.ownerName} (${w.businessName})` : w.ownerName;
}

export interface HostWalletSelectProps {
  id: string;
  locale: string;
  value: HostWallet | null;
  onChange: (wallet: HostWallet) => void;
  initialWallets?: HostWallet[];
  defaultOpen?: boolean;
  active?: boolean;
}

/**
 * Searchable single-select host wallet picker for recharge and adjustment modals.
 * Loads all host wallets from `/admin/wallets` so admins are never limited to the
 * current table page, and supports instant tokenized search + server fallback.
 */
export const HostWalletSelect: React.FC<HostWalletSelectProps> = ({
  id,
  locale,
  value,
  onChange,
  initialWallets = [],
  defaultOpen = false,
  active = true,
}) => {
  const t = useTranslations("payments");
  const tHostTypes = useTranslations("hostTypes");
  const uid = useId();
  const listboxId = `${uid}-listbox`;
  const optionId = (idx: number) => `${uid}-opt-${idx}`;

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [allOptions, setAllOptions] = useState<HostWallet[]>(initialWallets);
  const [serverSearchRows, setServerSearchRows] = useState<HostWallet[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const hostTypeLabel = (type: string) => (HOST_TYPES.includes(type as HostType) ? tHostTypes(type) : type);

  // Keep fallback rows synced if parent updates before full list finishes loading.
  useEffect(() => {
    if (initialWallets.length === 0) return;
    setAllOptions((prev) => {
      if (prev.length === 0) return initialWallets;
      const seen = new Set(prev.map((w) => w.hostId));
      const extras = initialWallets.filter((w) => !seen.has(w.hostId));
      return extras.length > 0 ? [...prev, ...extras] : prev;
    });
  }, [initialWallets]);

  // Load all host wallets whenever the modal opens so every host is searchable.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    listWalletOptions()
      .then((res) => {
        if (cancelled) return;
        const data = unwrap(res);
        setAllOptions(data.rows);
        setHasMore(data.hasMore);
      })
      .catch(() => {
        // Keep any already-loaded initialWallets on transient failure.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  // When there are more hosts than the initial bulk fetch (>2,000), query the server on search.
  useEffect(() => {
    const q = search.trim();
    if (!hasMore || !q) {
      setServerSearchRows(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      listWalletOptions(q)
        .then((res) => {
          if (cancelled) return;
          setServerSearchRows(unwrap(res).rows);
        })
        .catch(() => {
          if (!cancelled) setServerSearchRows(null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasMore, search]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [isOpen]);

  const options = useMemo(() => {
    const base = serverSearchRows ?? allOptions;
    if (!value || base.some((w) => w.hostId === value.hostId)) return base;
    return [value, ...base];
  }, [allOptions, serverSearchRows, value]);

  const filtered = useMemo(() => {
    const tokens = search
      .trim()
      .toLocaleLowerCase(locale)
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return options;
    return options.filter((w) => {
      const hay = [
        w.ownerName,
        w.businessName,
        w.ownerEmail,
        w.ownerPhone,
        w.hostId,
        hostTypeLabel(w.hostType),
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase(locale);
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [options, search, locale]);

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!isOpen) return;
    document.getElementById(optionId(safeActiveIndex))?.scrollIntoView({ block: "nearest" });
  }, [isOpen, safeActiveIndex]);

  const selectOption = (wallet: HostWallet) => {
    onChange(wallet);
    setIsOpen(false);
    setSearch("");
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const close = () => {
    setIsOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActiveIndex(Math.min(safeActiveIndex + 1, Math.max(0, filtered.length - 1)));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActiveIndex(Math.max(safeActiveIndex - 1, 0));
        break;
      case "Home":
        e.preventDefault();
        setActiveIndex(0);
        break;
      case "End":
        e.preventDefault();
        setActiveIndex(Math.max(0, filtered.length - 1));
        break;
      case "Enter": {
        e.preventDefault();
        const chosen = filtered[safeActiveIndex];
        if (chosen) selectOption(chosen);
        break;
      }
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        close();
        break;
    }
  };

  return (
    <div ref={containerRef} className="relative text-start">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !isOpen) {
            e.preventDefault();
            setIsOpen(true);
          } else if (e.key === "Escape" && isOpen) {
            e.preventDefault();
            e.stopPropagation();
            setIsOpen(false);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        className="w-full rounded-xl bg-white border border-primary/[0.12] px-3 py-2.5 text-xs text-primary flex items-center justify-between gap-2 cursor-pointer shadow-2xs hover:border-primary/25 focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08] transition"
      >
        <span className={`truncate ${value ? "font-semibold text-primary" : "text-neutral-500"}`}>
          {value ? walletOptionLabel(value) : t("rechargeHostPlaceholder")}
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {value && (
            <span
              dir="ltr"
              className={`tabular-nums text-[11px] font-semibold ${value.balance < 0 ? "text-accent-700" : "text-neutral-500"}`}
            >
              {formatDzd(value.balance, locale)}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={`w-4 h-4 text-primary-500 transition-transform duration-fast ${isOpen ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {isOpen && (
        <div className="mt-1.5 rounded-2xl bg-white border border-primary/[0.14] shadow-e2 p-2 space-y-2">
          {/* Search bar */}
          <div className="relative">
            <Search
              aria-hidden="true"
              className="w-3.5 h-3.5 text-primary-500 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={t("rechargeHostSearchPlaceholder")}
              aria-label={t("rechargeHostSearchPlaceholder")}
              role="combobox"
              aria-expanded="true"
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={filtered.length > 0 ? optionId(safeActiveIndex) : undefined}
              className="w-full text-xs bg-darnaBg-50 rounded-xl ps-8 pe-8 py-2 border border-primary/[0.12] text-primary placeholder:text-neutral-400 focus:outline-none focus:bg-white focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08]"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setActiveIndex(0);
                  searchInputRef.current?.focus();
                }}
                aria-label={t("rechargeHostClear")}
                className="absolute end-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-primary-500 hover:text-primary-900 hover:bg-primary/[0.06] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Count / loading bar */}
          <div className="flex items-center justify-between px-1 text-[11px] text-neutral-500">
            <span>{loading ? t("rechargeHostLoading") : t("rechargeHostCount", { shown: filtered.length })}</span>
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-500" aria-hidden="true" />}
          </div>

          {/* Matching hosts */}
          {filtered.length === 0 ? (
            <p className="py-4 text-center text-xs text-neutral-500" role="status">
              {loading ? t("rechargeHostLoading") : t("rechargeHostNoMatch")}
            </p>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={t("rechargeHost")}
              className="max-h-56 overflow-y-auto space-y-0.5 darna-admin-scrollbar"
            >
              {filtered.map((w, idx) => {
                const isSelected = value?.hostId === w.hostId;
                const isActive = idx === safeActiveIndex;
                const meta = [hostTypeLabel(w.hostType), w.ownerEmail, w.ownerPhone].filter(Boolean).join(" · ");
                return (
                  <li
                    key={w.hostId}
                    id={optionId(idx)}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectOption(w)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer select-none transition ${
                      isSelected
                        ? "bg-secondary/15 text-primary font-semibold"
                        : "hover:bg-primary/[0.05] text-primary-800"
                    } ${isActive ? "ring-1 ring-inset ring-accent-600/60" : ""}`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="w-4 h-4 mt-0.5 shrink-0 flex items-center justify-center">
                        {isSelected && <Check className="w-3.5 h-3.5 text-secondary-700" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-primary">{walletOptionLabel(w)}</div>
                        {meta && <div className="truncate text-[11px] text-neutral-500">{meta}</div>}
                      </div>
                    </div>
                    <span
                      dir="ltr"
                      className={`shrink-0 tabular-nums text-[11px] font-semibold ${
                        w.balance < 0 ? "text-accent-700" : "text-neutral-600"
                      }`}
                    >
                      {formatDzd(w.balance, locale)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
