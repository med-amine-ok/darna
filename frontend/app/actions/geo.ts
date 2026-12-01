"use server";

import { ActionResult, actionFail } from "@/lib/action-result";
import { api } from "@/lib/api/client";
import { apiAction } from "@/lib/api/errors";
import type { CommuneHit, PlaceHits, WilayaHit } from "@/components/search/searchPlace";

/**
 * Place autocomplete of the search bar ("Where"): every Algerian wilaya (69)
 * and commune (1,541) from the geo API (backend/apps/geo):
 * - GET /geo/wilayas, read once per server process (reference data);
 * - GET /geo/communes?q=, names starting with the text first.
 */

interface ApiNames {
  name: string;
  name_fr: string;
  name_ar: string;
  name_en: string;
}
interface ApiWilaya extends ApiNames {
  code: number;
}
interface ApiCommune extends ApiNames {
  id: number;
  wilaya_code: number;
  wilaya_name: string;
}

const MAX_QUERY = 60;
const MAX_WILAYAS = 4;
const MAX_COMMUNES = 8;

let wilayaCache: { rows: ApiWilaya[]; at: number } | null = null;
const WILAYA_TTL_MS = 6 * 60 * 60 * 1000;

async function allWilayas(): Promise<ApiWilaya[]> {
  if (wilayaCache && Date.now() - wilayaCache.at < WILAYA_TTL_MS) return wilayaCache.rows;
  const answer = await api<{ results: ApiWilaya[] }>("/geo/wilayas", { anonymous: true });
  wilayaCache = { rows: answer.results ?? [], at: Date.now() };
  return wilayaCache.rows;
}

const pick = (row: ApiNames, locale: string) =>
  (locale === "ar" ? row.name_ar : locale === "en" ? row.name_en : row.name_fr) || row.name_fr || row.name;

/** Accent and case free form ("Béjaïa" and "bejaia" compare equal). */
const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export async function searchPlacesAction(query: string, locale: string): Promise<ActionResult<PlaceHits>> {
  const q = typeof query === "string" ? query.trim().slice(0, MAX_QUERY) : "";
  if (q.length < 2) return actionFail("INVALID_INPUT");
  const lang = locale === "ar" || locale === "en" ? locale : "fr";

  return apiAction("searchPlacesAction", async () => {
    const needle = fold(q);
    const [wilayas, communes] = await Promise.all([
      allWilayas().catch(() => [] as ApiWilaya[]),
      api<{ results: ApiCommune[] }>("/geo/communes", { anonymous: true, query: { q, limit: MAX_COMMUNES } }),
    ]);

    const wilayaName = new Map(wilayas.map((w) => [w.code, pick(w, lang)]));
    const scored = wilayas
      .map((w) => {
        const names = [w.name_fr, w.name_ar, w.name_en].filter(Boolean).map(fold);
        const score = names.some((n) => n.startsWith(needle)) ? 0 : names.some((n) => n.includes(needle)) ? 1 : 2;
        return { w, score };
      })
      .filter((x) => x.score < 2)
      .sort((a, b) => a.score - b.score || a.w.code - b.w.code)
      .slice(0, MAX_WILAYAS);

    const wilayaHits: WilayaHit[] = scored.map(({ w }) => ({ code: w.code, name: pick(w, lang) }));
    const communeHits: CommuneHit[] = (communes.results ?? []).map((c) => ({
      id: c.id,
      name: pick(c, lang),
      wilayaCode: c.wilaya_code,
      wilayaName: wilayaName.get(c.wilaya_code) || c.wilaya_name,
    }));
    return { wilayas: wilayaHits, communes: communeHits };
  });
}
