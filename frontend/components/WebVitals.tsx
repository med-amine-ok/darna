"use client";

import { useReportWebVitals } from "next/web-vitals";
import { readConsent } from "@/lib/consent";

/**
 * Real User Monitoring of Core Web Vitals.
 *
 * Only when the visitor accepted the measurement in the cookie banner
 * (lib/consent.ts), the browser reports LCP, INP and CLS (plus FCP and TTFB) once
 * per page to POST /api/vitals, which writes one log line per metric (see
 * app/api/vitals/route.ts). No third party, no cookie, no personal data.
 *
 * NEXT_PUBLIC_VITALS_SAMPLE_RATE (0 to 1, default 1) keeps only a share of
 * page loads when traffic grows; 0 turns reporting off.
 */

const REPORTED = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const SAMPLE_RATE = Number(process.env.NEXT_PUBLIC_VITALS_SAMPLE_RATE ?? "1");
// Decided once per page load, so all metrics of a sampled visit are kept together.
const sampled = typeof window !== "undefined" && Math.random() < SAMPLE_RATE;

interface VitalMetric {
  name: string;
  value: number;
  rating?: string;
  id: string;
  navigationType?: string;
}

function send(metric: VitalMetric) {
  const body = JSON.stringify({
    name: metric.name,
    value: metric.value,
    rating: metric.rating,
    id: metric.id,
    nav: metric.navigationType,
    path: window.location.pathname,
    // Network the visitor is on (4g, 3g, slow-2g), where the browser tells it.
    net: (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType,
  });
  // sendBeacon survives the page being closed; fetch with keepalive is the fallback.
  if (navigator.sendBeacon?.("/api/vitals", new Blob([body], { type: "application/json" }))) return;
  fetch("/api/vitals", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
}

export default function WebVitals() {
  useReportWebVitals((metric) => {
    if (!sampled || !REPORTED.has(metric.name)) return;
    if (readConsent() !== "all") return;
    send(metric as VitalMetric);
  });
  return null;
}
