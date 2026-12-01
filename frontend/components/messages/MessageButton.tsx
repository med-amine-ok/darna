"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useRouter } from "@/navigation";
import { Button, type ButtonProps } from "@/components/ui";
import { BrandMessageIcon } from "@/components/icons";
import { startConversationAction } from "@/app/actions/messages";
import { useLoginModal } from "@/hook/useLoginModal";
import { useActionError } from "@/hook/useActionError";

interface MessageButtonProps extends Omit<ButtonProps, "onClick" | "href" | "children" | "loading"> {
  /** Subject of the thread: a booking (preferred), else a listing or a trip. */
  bookingId?: string | null;
  listingId?: string | null;
  tripId?: string | null;
  /** "host": the guest writes to the host; "guest": the host writes to the guest. */
  to?: "host" | "guest";
  /** Called before navigating (e.g. to close a dialog). */
  onBeforeNavigate?: () => void;
  /** Visible text; defaults to "Message host" / "Message guest". */
  label?: string;
}

/**
 * "Message host" / "Message guest": opens the existing thread about the
 * booking, listing or trip, or starts it, then goes to /messages/[id].
 * The backend decides who may open it (404 for anyone else) and masks
 * contact details until the booking is confirmed (BR-MSG-01).
 */
export default function MessageButton({
  bookingId,
  listingId,
  tripId,
  to = "host",
  onBeforeNavigate,
  label,
  variant = "secondary",
  size = "md",
  ...rest
}: MessageButtonProps) {
  const t = useTranslations("messages.contact");
  const router = useRouter();
  const errorText = useActionError();
  const openLogin = useLoginModal((s) => s.onOpen);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await startConversationAction({
        bookingId: bookingId ?? undefined,
        listingId: listingId ?? undefined,
        tripId: tripId ?? undefined,
      });
      if (!result.ok) {
        if (result.code === "UNAUTHENTICATED") {
          openLogin();
          return;
        }
        toast.error(
          result.code === "OWN_LISTING_MESSAGE" || result.code === "HOST_UNREACHABLE" ? errorText(result) : t("failed"),
        );
        return;
      }
      onBeforeNavigate?.();
      router.push(`/messages/${result.data.conversationId}`);
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      {...rest}
      variant={variant}
      size={size}
      loading={busy}
      onClick={open}
      leadingIcon={<BrandMessageIcon size={16} />}
    >
      {label ?? (to === "guest" ? t("messageGuest") : t("messageHost"))}
    </Button>
  );
}
