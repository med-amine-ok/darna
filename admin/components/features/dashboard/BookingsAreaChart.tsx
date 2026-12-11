"use client";

import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from "recharts";
import { formatDzd, intlLocale } from "@/lib/utils/format";

export interface BookingsAreaChartProps {
  bookingsData: { day: string; bookings: number }[];
  isRtl: boolean;
  locale: string;
}

/**
 * Monthly bookings area chart of the dashboard. Its own module so recharts (~100 KB gzip)
 * loads after the dashboard is interactive instead of with it (see DashboardClient).
 */
export default function BookingsAreaChart({ bookingsData, isRtl, locale }: BookingsAreaChartProps) {
  return (
  <ResponsiveContainer width="100%" height="100%">
    <AreaChart
      data={bookingsData}
      margin={
        isRtl
          ? { top: 10, right: -20, left: 10, bottom: 0 }
          : { top: 10, right: 10, left: -20, bottom: 0 }
      }
    >
      <defs>
        <linearGradient
          id="bookingsGrad"
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop
            offset="0%"
            stopColor="#0E6FAD"
            stopOpacity={0.22}
          />
          <stop
            offset="100%"
            stopColor="#0E6FAD"
            stopOpacity={0}
          />
        </linearGradient>
      </defs>
      <CartesianGrid
        vertical={false}
        stroke="#152C52"
        strokeOpacity={0.06}
      />
      <XAxis
        dataKey="day"
        reversed={isRtl}
        tick={{ fontSize: 12, fill: "#3A63A3" }}
        axisLine={false}
        tickLine={false}
        tickMargin={8}
      />
      <YAxis
        orientation={isRtl ? "right" : "left"}
        tickFormatter={(v: number) =>
          new Intl.NumberFormat(intlLocale(locale), { notation: "compact" }).format(v)
        }
        tick={{ fontSize: 12, fill: "#3A63A3" }}
        axisLine={false}
        tickLine={false}
        width={52}
      />
      <RechartsTooltip
        cursor={{
          stroke: "#152C52",
          strokeOpacity: 0.18,
          strokeWidth: 1,
        }}
        content={({ active, payload }) => {
          if (active && payload && payload.length) {
            return (
              <div
                className="bg-white px-3 py-2 rounded-xl shadow-e3 text-xs"
                dir={isRtl ? "rtl" : "ltr"}
              >
                <span className="font-semibold text-primary-900 block">
                  {payload[0].payload.day}
                </span>
                <span className="text-primary-600 font-medium tabular-nums">
                  {formatDzd(Number(payload[0].value), locale)}
                </span>
              </div>
            );
          }
          return null;
        }}
      />
      <Area
        type="monotone"
        dataKey="bookings"
        stroke="#0E6FAD"
        strokeWidth={2}
        fillOpacity={1}
        fill="url(#bookingsGrad)"
        activeDot={{
          r: 5,
          fill: "#0E6FAD",
          stroke: "#FFFFFF",
          strokeWidth: 2,
        }}
        animationDuration={700}
        animationEasing="ease-out"
      />
    </AreaChart>
  </ResponsiveContainer>
  );
}
