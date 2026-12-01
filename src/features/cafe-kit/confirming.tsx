"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

/**
 * Back from Stripe before the webhook has granted the purchase: the page asks the server again every few seconds (for
 * two minutes at most) and shows the files as soon as they unlock. The client never decides the entitlement.
 */
export function RefreshWhilePending({ every = 2500, max = 48 }: { every?: number; max?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = window.setInterval(() => {
      if (++n > max) return window.clearInterval(id);
      router.refresh();
    }, every);
    return () => window.clearInterval(id);
  }, [router, every, max]);
  return null;
}
