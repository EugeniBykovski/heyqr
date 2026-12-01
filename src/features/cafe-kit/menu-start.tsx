"use client";

import { ArrowRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { DEFAULT_DESIGN, type AnyQrContent } from "@/entities/qr";
import { emptyContent } from "@/entities/qr";
import { handOffDraft } from "@/features/qr-editor";
import { useRouter } from "@/i18n/navigation";
import { startMenuKitAction } from "@/server/actions/cafe-kit";
import { Button } from "@/shared/ui/button";

const KEY = "heyqr:cafe-kit:menu-start";

function startKey(): string {
  try {
    const k = window.sessionStorage.getItem(KEY);
    if (k) return k;
    const fresh = crypto.randomUUID().replaceAll("-", "");
    window.sessionStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID().replaceAll("-", "");
  }
}

/** The editor address of the kit's menu builder (the existing Hosted Menu flow, with the kit carried along). */
export const menuBuilderHref = (kitId: string) => `/create?step=content&type=menu&kit=${encodeURIComponent(kitId)}`;

/**
 * Design HEY-211 · 7 "Open the menu builder": the kit is kept first (one per start key, so a double click or a reload
 * opens the same kit), then the existing Hosted Menu editor opens with the kit's menu: an empty one the first time, the
 * saved menu when the kit already has one.
 */
export function MenuStart({ kitId, content, label }: { kitId?: string; content?: AnyQrContent | null; label: string }) {
  const router = useRouter();
  const t = useTranslations("cafeKit.menu");
  const [pending, start] = useTransition();
  const open = () =>
    start(async () => {
      let id = kitId;
      if (!id) {
        const r = await startMenuKitAction({ startKey: startKey() }).catch(() => null);
        if (!r?.ok) return;
        id = r.data.kitId;
        try {
          window.sessionStorage.removeItem(KEY);
        } catch {}
      }
      handOffDraft({ ...DEFAULT_DESIGN, model: "dynamic", content: content ?? emptyContent("menu") });
      router.push(menuBuilderHref(id));
    });
  return (
    <Button variant="primary" loading={pending} loadingText={t("open")} onClick={open}>
      {label}
      <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
    </Button>
  );
}
