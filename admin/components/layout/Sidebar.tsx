"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import { Link, usePathname } from "@/navigation";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCurrentAdmin } from "@/components/auth/AdminSessionProvider";
import { canAccessPath } from "@/lib/route-permissions";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { AnimatePresence, m } from "framer-motion";
import { dur, ease, spring } from "@/lib/motion";
import {
  LayoutDashboard,
  Users,
  Home,
  Compass,
  Plane,
  Briefcase,
  Calendar,
  Wallet,
  Star,
  Ticket,
  Mail,
  BarChart3,
  Settings,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  History,
  ShieldCheck,
  X,
} from "lucide-react";

export interface SidebarProps {
  isMobileOpen?: boolean;
  onMobileClose?: () => void;
  approvalsCount?: number;
  unreadMessagesCount?: number;
  onOpenHelp?: () => void;
  onStartTour?: () => void;
  isTrainingMode?: boolean;
  onToggleTrainingMode?: () => void;
}

interface NavSubItem {
  href: string;
  labelKey: string;
  badge?: number;
}

interface NavItem {
  id: string;
  href: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  subItems?: NavSubItem[];
  exact?: boolean;
}

/** Sidebar sections, in display order; each nav item id belongs to one. */
const SECTIONS: { key: string; ids: string[] }[] = [
  { key: "overview", ids: ["dashboard"] },
  { key: "people", ids: ["users", "hosts", "admins", "activity"] },
  { key: "catalogue", ids: ["stays", "experiences", "trips"] },
  { key: "operations", ids: ["bookings", "reviews", "messages"] },
  { key: "business", ids: ["payments", "promotions", "stats"] },
  { key: "system", ids: ["settings"] },
];
const SECTION_ORDER = SECTIONS.flatMap((sec) => sec.ids);
const sectionOf = (id: string) => SECTIONS.find((sec) => sec.ids.includes(id))?.key;

/** Sub-links shared by the three catalogue sections (stays, experiences, trips). */
const catalogueSubItems = (base: string, allKey: string): NavSubItem[] => [
  { href: base, labelKey: allKey },
  { href: `${base}?status=pending`, labelKey: "sub.pendingValidation" },
  { href: `${base}?status=published`, labelKey: "sub.published" },
  { href: `${base}?status=suspended`, labelKey: "sub.suspended" },
  { href: `${base}/categories`, labelKey: "sub.categories" },
];

/*
 * Kept short on purpose: one entry per job, a few sub-links each.
 * Users = travelers only; Hosts = individual hosts and agencies (and their validation).
 * Car rental is left out while vehicles are switched off on the site.
 */
const ALL_NAV_ITEMS: readonly NavItem[] = [
  { id: "dashboard", href: "/", labelKey: "dashboard", icon: LayoutDashboard, exact: true },
  {
    id: "users",
    href: "/users",
    labelKey: "users",
    icon: Users,
    subItems: [
      { href: "/users", labelKey: "sub.allTravelers" },
      { href: "/users?status=suspended,banned", labelKey: "sub.suspendedBanned" },
    ],
  },
  {
    id: "hosts",
    href: "/hosts",
    labelKey: "hosts",
    icon: Briefcase,
    subItems: [
      { href: "/hosts", labelKey: "sub.allHosts" },
      { href: "/moderation/providers", labelKey: "sub.pendingValidation" },
    ],
  },
  // Super admins only (lib/route-permissions.ts).
  { id: "admins", href: "/admins", labelKey: "admins", icon: ShieldCheck },
  { id: "activity", href: "/activity", labelKey: "activity", icon: History },
  { id: "stays", href: "/stays", labelKey: "stays", icon: Home, subItems: catalogueSubItems("/stays", "sub.allStays") },
  {
    id: "experiences",
    href: "/experiences",
    labelKey: "experiences",
    icon: Compass,
    subItems: catalogueSubItems("/experiences", "sub.allExperiences"),
  },
  { id: "trips", href: "/trips", labelKey: "trips", icon: Plane, subItems: catalogueSubItems("/trips", "sub.allTrips") },
  {
    id: "bookings",
    href: "/bookings",
    labelKey: "bookings",
    icon: Calendar,
    subItems: [
      { href: "/bookings", labelKey: "sub.allBookings" },
      { href: "/bookings?status=pending", labelKey: "sub.pending" },
      { href: "/bookings?status=confirmed", labelKey: "sub.confirmed" },
      { href: "/bookings?status=cancelled", labelKey: "sub.cancelled" },
    ],
  },
  {
    id: "reviews",
    href: "/reviews",
    labelKey: "reviews",
    icon: Star,
    subItems: [
      { href: "/reviews", labelKey: "sub.allReviews" },
      { href: "/reviews?status=flagged", labelKey: "sub.flaggedReviews" },
      { href: "/reviews/reports", labelKey: "sub.userReports" },
    ],
  },
  { id: "messages", href: "/messages", labelKey: "messages", icon: Mail },
  {
    id: "payments",
    href: "/payments",
    labelKey: "payments",
    icon: Wallet,
    subItems: [
      { href: "/payments", labelKey: "sub.overview" },
      { href: "/payments/transactions", labelKey: "sub.transactions" },
      { href: "/payments/commissions", labelKey: "sub.commissions" },
      { href: "/payments/refunds", labelKey: "sub.refunds" },
    ],
  },
  { id: "promotions", href: "/promotions", labelKey: "promotions", icon: Ticket },
  { id: "stats", href: "/stats", labelKey: "stats", icon: BarChart3 },
  {
    id: "settings",
    href: "/settings",
    labelKey: "settings",
    icon: Settings,
    subItems: [
      { href: "/settings", labelKey: "sub.general" },
      { href: "/settings/onboarding", labelKey: "sub.onboarding" },
      { href: "/settings/audit-log", labelKey: "sub.auditLog" },
    ],
  },
];

function normalizeStatusVal(s?: string | null) {
  if (!s) return s;
  const lower = s.toLowerCase();
  if (lower === "pending" || lower === "pending_review") return "pending";
  if (lower === "published" || lower === "approved") return "published";
  if (lower === "refused" || lower === "rejected") return "refused";
  return lower;
}

export const Sidebar: React.FC<SidebarProps> = ({ isMobileOpen = false, onMobileClose, unreadMessagesCount = 0 }) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tNav = useTranslations("nav");
  const t = useTranslations("sidebar");
  const format = useFormatter();
  const permissions = useCurrentAdmin()?.permissions;

  const [collapsed, setCollapsed] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  // The collapsed rail only applies on desktop; the mobile drawer always shows labels.
  const isCollapsed = collapsed && !isMobileOpen;

  // Mobile drawer = modal dialog: focus trap, Escape closes, scroll lock, focus restore.
  const asideRef = useDialogA11y<HTMLElement>(isMobileOpen, { onEscape: onMobileClose });

  // Restore collapsed preference
  useEffect(() => {
    try {
      const saved = localStorage.getItem("darna_admin_sidebar_collapsed");
      if (saved) setCollapsed(saved === "true");
    } catch {}
  }, []);

  // Close the mobile drawer on route change (only reacts to navigation, not to opening it).
  const mobileOpenRef = useRef(isMobileOpen);
  const onMobileCloseRef = useRef(onMobileClose);
  useEffect(() => {
    mobileOpenRef.current = isMobileOpen;
    onMobileCloseRef.current = onMobileClose;
  });
  useEffect(() => {
    if (mobileOpenRef.current) onMobileCloseRef.current?.();
  }, [pathname, searchParams]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("darna_admin_sidebar_collapsed", String(next));
    } catch {}
  };

  // Only show what the current role can open (the pages enforce it server-side).
  // A section whose landing page is restricted but has accessible sub-pages
  // keeps its entry and links to the first accessible sub-page.
  const navItems: NavItem[] = useMemo(() => {
    const perms = permissions ?? [];
    return ALL_NAV_ITEMS.map((item) => ({
      ...item,
      badge: item.id === "messages" && unreadMessagesCount > 0 ? unreadMessagesCount : item.badge,
      subItems: item.subItems?.filter((sub) => canAccessPath(sub.href, perms)),
    }))
      .filter((item) => canAccessPath(item.href, perms) || (item.subItems?.length ?? 0) > 0)
      .map((item) =>
        canAccessPath(item.href, perms) ? item : { ...item, href: item.subItems![0].href.split("?")[0] }
      )
      .sort((a, b) => SECTION_ORDER.indexOf(a.id) - SECTION_ORDER.indexOf(b.id));
  }, [permissions, unreadMessagesCount]);

  // Auto-expand section containing current route
  useEffect(() => {
    if (!pathname) return;
    const currentSection = navItems.find((item) => {
      if (item.exact) return pathname === item.href;
      if (pathname.startsWith(item.href)) return true;
      return item.subItems?.some((sub) => pathname.startsWith(sub.href.split("?")[0])) ?? false;
    });

    if (currentSection && currentSection.subItems) {
      setOpenSection(currentSection.id);
    }
  }, [pathname, navItems]);

  const handleParentClick = (item: NavItem) => {
    if (item.subItems && item.subItems.length > 0) {
      // Toggle accordion: only one section open at a time
      setOpenSection((prev) => (prev === item.id ? null : item.id));
    }
  };

  const isCurrentSubActive = (subHref: string) => {
    const [subPath, subQuery] = subHref.split("?");
    if (pathname !== subPath) return false;
    if (!subQuery) {
      // Base sub-item is active only if no status/type query params match other sub items
      return !searchParams.get("status") && !searchParams.get("type") && !searchParams.get("category");
    }
    const params = new URLSearchParams(subQuery);
    let allMatch = true;
    params.forEach((val, key) => {
      const currentVal = searchParams.get(key);
      if (key === "status") {
        if (normalizeStatusVal(currentVal) !== normalizeStatusVal(val)) allMatch = false;
      } else {
        if (currentVal !== val) allMatch = false;
      }
    });
    return allMatch;
  };

  return (
    <>
      {/* Mobile backdrop (blurred ink) */}
      <div
        onClick={onMobileClose}
        aria-hidden="true"
        className={`fixed inset-0 z-40 backdrop-ink lg:hidden transition-opacity duration-base ease-out ${
          isMobileOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Sidebar: off-canvas drawer (modal dialog) under 1024px (lg), fixed ink rail on desktop */}
      <aside
        ref={asideRef}
        role={isMobileOpen ? "dialog" : undefined}
        aria-modal={isMobileOpen ? true : undefined}
        aria-label={isMobileOpen ? t("menuLabel") : undefined}
        data-collapsed={collapsed ? "true" : "false"}
        className={`fixed inset-y-0 start-0 z-50 bg-primary-800 text-white flex flex-col h-[100dvh] transition-[transform,width,visibility] duration-base ease-out focus:outline-none max-lg:shadow-e5 max-lg:rounded-e-3xl overflow-hidden ${
          collapsed ? "lg:w-20 w-[280px] max-w-[85vw]" : "w-[280px] sm:w-[264px] lg:w-[248px] max-w-[85vw]"
        } ${
          isMobileOpen
            ? "translate-x-0 visible"
            : "-translate-x-full lg:translate-x-0 rtl:translate-x-full lg:rtl:translate-x-0 max-lg:invisible max-lg:pointer-events-none"
        }`}
      >
        {/* Brand header (aligned with the 64px top bar) */}
        <div
          className={`h-16 shrink-0 border-b border-white/[0.07] ${
            isCollapsed ? "px-2 flex items-center justify-center gap-1" : "px-4 flex items-center justify-between"
          }`}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 overflow-hidden shrink-0 group select-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
            title={t("consoleTitle")}
          >
            <div className="w-8 h-8 rounded-[10px] bg-white/[0.06] ring-1 ring-inset ring-white/10 flex items-center justify-center shrink-0">
              <Image
                src="/assets/logo-white.png"
                alt="BLADUS"
                width={20}
                height={20}
                className="h-5 w-5 object-contain group-hover:scale-105 transition-transform duration-fast ease-out"
              />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col">
                <span className="font-serif text-[1.0625rem] leading-none text-white">BLADUS</span>
                <span className="text-[11px] text-tertiary-300/90 leading-tight mt-1">{t("tagline")}</span>
              </div>
            )}
          </Link>

          {/* Desktop collapse / expand */}
          <button
            type="button"
            onClick={toggleCollapsed}
            className={`hidden lg:flex items-center justify-center rounded-lg text-tertiary-300 hover:text-white hover:bg-white/[0.08] transition-colors duration-fast cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 ${
              isCollapsed ? "w-6 h-8" : "w-7 h-7"
            }`}
            title={isCollapsed ? t("expandSidebar") : t("collapseSidebar")}
            aria-label={isCollapsed ? t("expandSidebar") : t("collapseSidebar")}
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            ) : (
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" aria-hidden="true" />
            )}
          </button>

          {/* Mobile close button */}
          {isMobileOpen && onMobileClose && (
            <button
              type="button"
              onClick={onMobileClose}
              className="lg:hidden w-10 h-10 flex items-center justify-center rounded-xl text-tertiary-300 hover:text-white hover:bg-white/[0.08] transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
              aria-label={t("closeMenu")}
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Scrollable navigation (accordion: one section open at a time) */}
        <nav
          aria-label={t("mainNavigation")}
          className={`flex-1 overflow-y-auto overflow-x-hidden space-y-0.5 py-3 text-[13px] darna-admin-scrollbar ${
            isCollapsed ? "px-2" : "px-2.5"
          }`}
        >
          {navItems.map((item, index) => {
            const Icon = item.icon;
            const section = sectionOf(item.id);
            const startsSection = section && (index === 0 || sectionOf(navItems[index - 1].id) !== section);
            const label = tNav(item.labelKey);
            const hasSub = Boolean(item.subItems && item.subItems.length > 0);
            const isOpen = openSection === item.id;
            const subListId = `sidebar-sub-${item.id}`;
            const isParentActive = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href) ||
                (hasSub && item.subItems!.some((s) => pathname.startsWith(s.href.split("?")[0])));

            return (
              <div key={item.id}>
                {/* Section label (hidden when collapsed: a hairline keeps the grouping) */}
                {startsSection &&
                  (isCollapsed ? (
                    index > 0 && <div aria-hidden="true" className="mx-3 my-2 h-px bg-white/[0.08]" />
                  ) : (
                    <p className={`px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-tertiary-300/80 rtl:tracking-normal ${index > 0 ? "pt-4" : "pt-1"}`}>
                      {t(`sections.${section}`)}
                    </p>
                  ))}
                {/* Parent row */}
                <div className="relative flex items-center">
                  {/* Sliding active pill (shared layout across sections) */}
                  {isParentActive && (
                    <m.span
                      layoutId="sidebar-active-pill"
                      transition={spring.layout}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-[10px] bg-white/[0.09] ring-1 ring-inset ring-white/[0.06]"
                    >
                      <span className="absolute start-0 top-2 bottom-2 w-[3px] rounded-e-full bg-copper-400" />
                    </m.span>
                  )}
                  <Link
                    href={item.href}
                    onClick={() => {
                      handleParentClick(item);
                      if (!hasSub && onMobileClose) onMobileClose();
                    }}
                    aria-current={(!hasSub || isCollapsed) && isParentActive ? "page" : undefined}
                    className={`relative flex-1 min-w-0 group flex items-center rounded-[10px] font-medium transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 ${
                      isParentActive ? "text-white" : "text-tertiary-200/85 hover:bg-white/[0.05] hover:text-white"
                    } ${isCollapsed ? "w-11 h-11 mx-auto justify-center px-0" : "gap-2.5 ps-3 pe-2 py-2 min-h-[38px]"}`}
                    title={isCollapsed ? label : undefined}
                  >
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 transition-colors duration-fast ${
                        isParentActive ? "text-copper-300" : "text-tertiary-300/80 group-hover:text-white"
                      }`}
                      aria-hidden="true"
                    />
                    {isCollapsed ? (
                      <span className="sr-only">{label}</span>
                    ) : (
                      <span className="flex-1 min-w-0 text-start leading-tight truncate" title={label}>
                        {label}
                      </span>
                    )}

                    {/* Count badge on parent (Validation, Messages) */}
                    {item.badge !== undefined && (
                      <>
                        <span
                          aria-hidden="true"
                          className={`shrink-0 min-w-[20px] h-[18px] px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold leading-none tabular-nums text-white ${
                            isCollapsed ? "absolute -top-0.5 -end-0.5 ring-2 ring-primary-800" : ""
                          } ${item.id === "moderation" ? "bg-red-600" : "bg-secondary-700"}`}
                        >
                          {format.number(item.badge)}
                        </span>
                        <span className="sr-only">{t("pendingBadge", { count: item.badge })}</span>
                      </>
                    )}
                  </Link>

                  {/* Accordion chevron */}
                  {hasSub && !isCollapsed && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenSection((prev) => (prev === item.id ? null : item.id));
                      }}
                      className="relative shrink-0 w-7 h-7 flex items-center justify-center text-tertiary-300/80 hover:text-white rounded-md transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
                      aria-label={t("toggleSection", { section: label })}
                      aria-expanded={isOpen}
                      aria-controls={isOpen ? subListId : undefined}
                    >
                      <ChevronDown
                        aria-hidden="true"
                        className={`w-3.5 h-3.5 transition-transform duration-base ease-out ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                  )}
                </div>

                {/* Sub-items: smooth reveal */}
                <AnimatePresence initial={false}>
                  {hasSub && isOpen && !isCollapsed && (
                    <m.div
                      key="sub"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1, transition: { duration: dur.base, ease: ease.out } }}
                      exit={{ height: 0, opacity: 0, transition: { duration: dur.fast, ease: ease.standard } }}
                      className="overflow-hidden"
                    >
                      <ul id={subListId} className="ms-[21px] ps-2.5 py-1 space-y-px border-s border-white/[0.08]">
                        {item.subItems!.map((sub) => {
                          const active = isCurrentSubActive(sub.href);
                          const subLabel = tNav(sub.labelKey);
                          return (
                            <li key={sub.href}>
                              <Link
                                href={sub.href}
                                onClick={onMobileClose}
                                aria-current={active ? "page" : undefined}
                                title={subLabel}
                                className={`group relative flex items-center justify-between gap-2 px-2.5 py-1.5 min-h-[32px] rounded-lg text-[12.5px] transition-colors duration-fast ease-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 ${
                                  active
                                    ? "bg-white/[0.07] text-white font-semibold"
                                    : "text-tertiary-200/75 hover:bg-white/[0.04] hover:text-white"
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    aria-hidden="true"
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-fast ${
                                      active ? "bg-copper-400" : "bg-white/20 group-hover:bg-white/50"
                                    }`}
                                  />
                                  <span className="truncate">{subLabel}</span>
                                </span>
                                {sub.badge !== undefined && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="shrink-0 min-w-[20px] h-[18px] px-1.5 inline-flex items-center justify-center rounded-full text-[11px] font-semibold leading-none bg-white/[0.1] text-tertiary-100 tabular-nums"
                                    >
                                      {format.number(sub.badge)}
                                    </span>
                                    <span className="sr-only">{t("pendingBadge", { count: sub.badge })}</span>
                                  </>
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>

        {/* Pinned help card */}
        <div className="p-2.5 border-t border-white/[0.07]">
          <Link
            href="/help"
            onClick={onMobileClose}
            className={`block rounded-xl hover:bg-white/[0.06] transition-colors duration-fast px-2.5 py-2 group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300 ${
              isCollapsed ? "text-center" : ""
            }`}
            title={tNav("helpCenter")}
          >
            <div className={`flex items-center gap-2.5 ${isCollapsed ? "justify-center" : ""}`}>
              <div className="w-7 h-7 rounded-lg bg-secondary-400/15 flex items-center justify-center shrink-0 text-secondary-300 group-hover:scale-105 transition-transform duration-fast ease-out">
                <HelpCircle className="w-4 h-4" aria-hidden="true" />
              </div>
              {isCollapsed ? (
                <span className="sr-only">{tNav("needHelp")}</span>
              ) : (
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-white leading-tight">{tNav("needHelp")}</span>
                  <span className="text-[11px] text-tertiary-300/90 leading-tight truncate">{tNav("helpCenter")}</span>
                </div>
              )}
            </div>
          </Link>
        </div>
      </aside>
    </>
  );
};
