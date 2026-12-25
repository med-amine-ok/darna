"use client";

import { useCallback, useEffect, useState } from "react";
import { getMyNotifications, markMyNotificationsRead } from "@/lib/actions/messages";
import type { MyNotification } from "@/lib/api/messages";

const CHANGED = "bladus:notifications";
/** New notifications (a host report for example) show up without reloading the page. */
const REFRESH_MS = 30_000;
/** No refresh once the admin has been away this long: each call renews the session, which must still end when idle. */
const AWAY_MS = 5 * 60_000;
const ACTIVITY = ["pointerdown", "pointermove", "keydown"] as const;

/** Asks the bell to read the notifications again, for example after sending one. */
export function refreshMyNotifications() {
  window.dispatchEvent(new Event(CHANGED));
}

/** The signed-in admin's own notifications, read on load, every 30 seconds while the admin is active, each time the panel opens or closes, and on request. */
export function useMyNotifications(isOpen: boolean) {
  const [items, setItems] = useState<MyNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const result = await getMyNotifications();
      if (!result.ok) return;
      setItems(result.data.results);
      setUnreadCount(result.data.unread_count);
    } catch {
      /* keep what is shown; the next opening tries again */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, isOpen]);

  useEffect(() => {
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);

  useEffect(() => {
    let lastActive = Date.now();
    const onActivity = () => {
      lastActive = Date.now();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActive < AWAY_MS) load();
    }, REFRESH_MS);
    ACTIVITY.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      window.clearInterval(timer);
      ACTIVITY.forEach((name) => window.removeEventListener(name, onActivity));
    };
  }, [load]);

  const markAllRead = async () => {
    try {
      await markMyNotificationsRead();
    } finally {
      await load();
    }
  };

  return { items, unreadCount, markAllRead };
}
