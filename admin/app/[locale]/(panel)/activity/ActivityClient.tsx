"use client";

import React, { useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Download, Users } from "lucide-react";
import { exportAuditLogs, listStaffActions, listStaffActivity } from "@/lib/actions/audit";
import { unwrap } from "@/lib/actions/result";
import type { StaffActivity } from "@/lib/data/audit";
import type { AuditEntry } from "@/lib/types";
import { useCan } from "@/components/auth/AdminSessionProvider";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/Toast";
import { downloadCsv } from "@/lib/utils/download";
import { formatDateTime, formatNumber } from "@/lib/utils/format";
import { usePathname, useRouter } from "@/navigation";

const ENTITY_TYPES: AuditEntry["entityType"][] = [
  "host",
  "listing",
  "booking",
  "user",
  "wallet",
  "review",
  "setting",
  "message",
  "onboarding",
  "promotion",
  "payout",
  "team",
  "auth",
  "export",
];

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** "LISTING_APPROVE" to "Listing approve", for actions without a translation. */
function readable(action: string): string {
  const words = action.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const valueText = (value: unknown): string =>
  value === null || value === undefined || value === "" ? "-" : typeof value === "object" ? JSON.stringify(value) : String(value);

/** The reason given by the admin, then what changed ("status: pending → published"). */
function detailsOf(entry: AuditEntry): string {
  const before = entry.beforeState ?? {};
  const after = entry.afterState ?? {};
  const changes = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => valueText(before[key]) !== valueText(after[key]))
    .map((key) => (key in before ? `${key}: ${valueText(before[key])} → ${valueText(after[key])}` : `${key}: ${valueText(after[key])}`));
  return [entry.note, ...changes].filter(Boolean).join(" · ");
}

export default function ActivityClient({ locale }: { locale: string }) {
  const t = useTranslations("activity");
  const tLog = useTranslations("auditLog");
  const tCommon = useTranslations("common");
  const tRoles = useTranslations("roles");
  const tActions = useTranslations("actions");
  const { info, error } = useToast();
  const can = useCan();
  const router = useRouter();
  const pathname = usePathname();
  const filterId = useId();

  // ?profile= holds the chosen admin, so the view can be linked and reloaded.
  const profileId = useSearchParams().get("profile") ?? "";
  const [profiles, setProfiles] = useState<StaffActivity[]>([]);
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [entityType, setEntityType] = useState("all");
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    listStaffActivity()
      .then((result) => setProfiles(unwrap(result)))
      .catch((err) => error(t("loadFailed"), errorText(err)));
  }, [error, t]);

  const load = useCallback(
    async (isCurrent: () => boolean) => {
      setState("loading");
      try {
        const result = unwrap(await listStaffActions({ page, pageSize, actorId: profileId, entityType }));
        if (!isCurrent()) return;
        setRows(result.rows);
        setTotal(result.total);
        setState("ready");
      } catch (err) {
        if (!isCurrent()) return;
        setState("failed");
        error(t("loadFailed"), errorText(err));
      }
    },
    [page, pageSize, profileId, entityType, error, t],
  );

  useEffect(() => {
    // Only the answer of the latest choice is shown when several are on the way.
    let current = true;
    load(() => current);
    return () => {
      current = false;
    };
  }, [load]);

  const choose = (id: string) => {
    setPage(1);
    router.replace(id ? `${pathname}?profile=${id}` : pathname, { scroll: false });
  };

  const exportCsv = async () => {
    try {
      const file = unwrap(await exportAuditLogs({ actorRole: "admin", actorId: profileId, entityType }));
      downloadCsv(file.filename, file.csv);
      info(tActions("exportStarted"), tActions("exportRows", { count: file.rowCount }));
    } catch (err) {
      error(tActions("exportFailed"), errorText(err));
    }
  };

  const actionLabel = (action: string) => (t.has(`actions.${action}`) ? t(`actions.${action}`) : readable(action));
  const selected = profiles.find((p) => p.id === profileId);

  const card = (active: boolean) =>
    `w-full text-start p-3.5 rounded-2xl bg-white cursor-pointer transition duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2 ${
      active ? "ring-2 ring-primary-800 shadow-e2" : "shadow-e1 hover:shadow-e2"
    }`;

  return (
    <div className="space-y-6 text-start min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-serif text-heading text-primary-900">{t("title")}</h1>
          <p className="text-meta text-primary-600 mt-1 max-w-3xl">{t("subtitle")}</p>
        </div>
        {can("reports.export") && (
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            className="shrink-0 whitespace-nowrap"
            leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t("export")}
          </Button>
        )}
      </div>

      {/* Everyone, or one profile */}
      <div role="group" aria-label={t("chooseProfile")} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        <button type="button" aria-pressed={!profileId} onClick={() => choose("")} className={card(!profileId)}>
          <span className="flex items-center gap-2 font-semibold text-sm text-primary-900">
            <Users className="w-4 h-4 text-secondary-700" aria-hidden="true" />
            {t("everyone")}
          </span>
          <span className="block mt-2 text-xs text-primary-600">
            {t("actionCount", { count: profiles.reduce((sum, p) => sum + p.actions, 0) })}
          </span>
        </button>
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === profileId}
            onClick={() => choose(p.id)}
            className={card(p.id === profileId)}
          >
            <span className="flex items-center justify-between gap-2">
              <bdi className="font-semibold text-sm text-primary-900 truncate">{p.name}</bdi>
              <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-primary/[0.06] text-primary-700">
                {p.status === "removed"
                  ? t("removed")
                  : p.status === "deactivated"
                    ? t("deactivated")
                    : tRoles(p.role)}
              </span>
            </span>
            <span className="block mt-2 text-xs text-primary-600">
              {t("actionCount", { count: p.actions })}
              {p.lastActionAt && <> · {formatDateTime(p.lastActionAt, locale)}</>}
            </span>
          </button>
        ))}
      </div>

      <section className="bg-white rounded-2xl overflow-hidden shadow-e1" aria-labelledby={`${filterId}-heading`}>
        <div className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 id={`${filterId}-heading`} className="font-semibold text-sm text-primary-900">
            {selected ? t("byProfile", { name: selected.name }) : t("everyone")}
            {state === "ready" && <span className="ms-2 font-normal text-primary-600">{formatNumber(total, locale)}</span>}
          </h2>
          <label htmlFor={filterId} className="sr-only">
            {tLog("filterEntity")}
          </label>
          <select
            id={filterId}
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs rounded-xl bg-white border border-primary/[0.12] text-primary shadow-2xs hover:border-primary/25 focus:outline-none focus:border-primary-600 focus:ring-4 focus:ring-primary/[0.08]"
          >
            <option value="all">{tLog("allEntities")}</option>
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {tLog(`entities.${type}`)}
              </option>
            ))}
          </select>
        </div>

        <div className="relative overflow-x-auto" aria-busy={state === "loading"}>
          <table className="w-full text-xs text-start">
            <thead className="bg-darnaBg-100 text-primary-600 font-semibold [&_th]:border-y [&_th]:border-primary/[0.08] [&_th]:whitespace-nowrap">
              <tr>
                <th scope="col" className="py-3 px-4 text-start">{t("when")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("who")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("what")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("on")}</th>
                <th scope="col" className="py-3 px-4 text-start">{t("details")}</th>
                <th scope="col" className="py-3 px-4 text-start">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-primary/[0.06]">
              {state === "loading" &&
                [0, 1, 2, 3, 4].map((i) => (
                  <tr key={i} aria-hidden={i > 0 ? true : undefined}>
                    <td colSpan={6} className="py-3.5 px-4">
                      {i === 0 && <span className="sr-only">{tCommon("loading")}</span>}
                      <div className="skeleton h-3.5 rounded-md" />
                    </td>
                  </tr>
                ))}
              {state !== "loading" && (state === "failed" || rows.length === 0) && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState size="compact" title={t(state === "failed" ? "loadFailed" : "empty")} />
                  </td>
                </tr>
              )}
              {state === "ready" &&
                rows.map((row) => {
                  const details = detailsOf(row);
                  return (
                    <tr key={row.id} className="hover:bg-darnaBg-100 transition-colors align-top">
                      <td className="py-3 px-4 text-primary-600 tabular-nums whitespace-nowrap">
                        {formatDateTime(row.timestamp, locale)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-primary-900 whitespace-nowrap">
                        <bdi>{profiles.find((p) => p.id === row.actorId)?.name ?? row.actorName}</bdi>
                      </td>
                      <td className="py-3 px-4 font-semibold text-primary-800 whitespace-nowrap">{actionLabel(row.action)}</td>
                      <td className="py-3 px-4 text-neutral-600">
                        <div className="whitespace-nowrap">{tLog(`entities.${row.entityType}`)}</div>
                        {/* Sign-ins are about the admin themself: no id. The full id is in the tooltip and the CSV. */}
                        {row.entityId !== row.actorId && (
                          <bdi className="block font-mono text-[11px] text-neutral-500" title={row.entityId}>
                            {row.entityId.length > 12 ? `…${row.entityId.slice(-8)}` : row.entityId}
                          </bdi>
                        )}
                      </td>
                      <td className="py-3 px-4 text-primary-800 min-w-[14rem] max-w-md break-words">
                        <bdi className="line-clamp-3" title={details}>{details}</bdi>
                      </td>
                      <td className="py-3 px-4 text-primary-600 tabular-nums whitespace-nowrap">{row.ipAddress}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {total > pageSize && (
          <div className="px-3 border-t border-primary/[0.06]">
            <Pagination
              currentPage={page}
              totalPages={Math.ceil(total / pageSize)}
              pageSize={pageSize}
              totalItems={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        )}
      </section>
    </div>
  );
}
