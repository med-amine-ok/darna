"use client";

import { useCallback, useEffect, useState } from "react";
import { getMyNotifications, markMyNotificationsRead } from "@/lib/actions/messages";
import type { MyNotification } from "@/lib/api/messages";

const CHANGED = "bladus:notifications";

/** Asks the bell to read the notifications again, for example after sending one. */
export function refreshMyNotifications() {
  window.dispatchEvent(new Event(CHANGED));
}

/** The signed-in admin's own notifications, read on load, each time the panel opens or closes, and on request. */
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

  const markAllRead = async () => {
    try {
      await markMyNotificationsRead();
    } finally {
      await load();
    }
  };

  return { items, unreadCount, markAllRead };
}
