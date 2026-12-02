"use client";

import { DRAFT_LIMIT } from "@/shared/config/catalog-core";
import { encodePayload, layoutCapacity, QR_CONTENT_TYPES } from "@heyqr/qr-core";
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Tabs as TabsPrimitive } from "radix-ui";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from "react";
import { useAutoResume } from "./use-auto-resume";
import { toast } from "sonner";
import { env } from "@/env";
import { previewShortLink } from "@/shared/lib/short-link";
import {
  composeShared,
  contentDisplayName,
  DEFAULT_DESIGN,
  designSettingsOf,
  designToLayout,
  emptyContent,
  isContentComplete,
  modeFor,
  patchDesign,
  type EditorDesign,
  directContent,
  isHostedType,
  QrPreview,
  type AnyQrContent,
  type QrType,
} from "@/entities/qr";
import type { PdfState } from "./hosted-files";
import { AfterScanPreview } from "./after-scan-preview";
import { Link, useRouter } from "@/i18n/navigation";
import { saveDraft } from "@/server/actions/qr";
import { publishKitMenuAction } from "@/server/actions/cafe-kit";
import { KitMenuBanner } from "./kit-menu-banner";
import { BatchTemplateCard } from "./batch-template";
import { formatMoney } from "@/shared/config/catalog";
import { usePrices } from "@/shared/lib/currency";
import { Button } from "@/shared/ui/button";
import { BottomBarInfo } from "./bottom-bar";
import { ContentStep } from "./content-step";
import { contentErrors } from "./content-validation";
import { useShownRender } from "./design-canvas";
import { DesignStep } from "./design-step";
import { editorTopBar, editorTopBarInner } from "./editor-layout";
import { EditorSteps } from "./editor-steps";
import { TypeStep } from "./type-step";
import { clearDraft, draftClaimKey, useDraft } from "./use-draft";

/** True while no design setting differs from the defaults (content, mode and name aside). */
function isUntouchedDesign(d: EditorDesign): boolean {
  const skip = new Set(["name", "model", "content"]);
  const a = d as unknown as Record<string, unknown>;
  const b = DEFAULT_DESIGN as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !skip.has(k)));
  return [...keys].every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/** Placeholder encoded in dynamic previews: the real short code is assigned when the plan starts. */
export const EDITOR_STEPS = ["type", "content", "design"] as const;
export type EditorStep = (typeof EDITOR_STEPS)[number];
const isStep = (v: string | null): v is EditorStep => EDITOR_STEPS.includes(v as EditorStep);

/**
 * Design "editor": Type → Content → Design, then Export. The step lives in the URL (?step=), so refresh, browser
 * Back/Forward and reopening land on the same step; the draft itself is the versioned guest draft (use-draft).
 */
/** Design PR-05–08: what publishing a hosted page needs for this owner (no plan, the trial, a free slot, all slots used). */
export type PublishState =
  { kind: "needs" } | { kind: "trial" } | { kind: "slot" | "limit"; plan: "starter" | "studio"; used: number; limit: number };

export function QrEditor({
  signedIn,
  resume,
  kit,
  publish = { kind: "needs" },
}: {
  signedIn: boolean;
  resume: boolean;
  publish?: PublishState;
  /**
   * HEY-211: building the menu of a Café Kit (/create?step=content&type=menu&kit=…). The editor stays on Content with the
   * Hosted Menu form; "Publish menu and return" saves the menu as the kit's code, publishes it the usual way and goes
   * back to the kit. The kit id rides in the URL, so a reload, a sign-in or a later visit resumes the same kit.
   */
  kit?: { id: string };
}) {
  const t = useTranslations("editor");
  const tKit = useTranslations("cafeKit.menu");
  const tPlan = useTranslations("print");
  const locale = useLocale();
  const tErrors = useTranslations("errors");
  const tTypes = useTranslations("contentTypes");
  const router = useRouter();
  const params = useSearchParams();
  const { design, setDesign, restored, handedOff, unreadable, modeAdjusted } = useDraft();
  const urlStep = params.get("step");
  const step: EditorStep = kit ? "content" : resume ? "design" : isStep(urlStep) ? urlStep : "type";
  const [showErrors, setShowErrors] = useState(false);
  const [saving, startSaving] = useTransition();
  const patch = (p: Partial<EditorDesign>) => setDesign((d) => patchDesign(d, p));

  useEffect(() => {
    // Fixed id: shown once even when the effect runs twice (React Strict Mode in development).
    // Not for a draft the homepage just handed over: the visitor chose it a moment ago.
    if (restored && !handedOff && !resume) toast(t("draftRestored"), { id: "draft-restored" });
    // A malformed draft or one from a newer version is kept aside, not overwritten; the editor starts fresh.
    if (unreadable) toast(t("draftUnreadable"), { id: "draft-unreadable" });
    // A draft from an earlier build had Dynamic on a type that can't redirect; it was kept as Static.
    if (modeAdjusted) toast(t("mode.adjusted"), { id: "mode-adjusted" });
  }, [restored, handedOff, unreadable, modeAdjusted, resume, t]);

  // Design 11.12: a PDF still uploading can't continue yet ("Wait for the upload to finish.").
  const [pdfState, setPdfState] = useState<PdfState>({ status: "idle" });
  const errors = useMemo(() => {
    const e = contentErrors(design.content);
    if (design.content.type === "pdf" && (pdfState.status === "uploading" || pdfState.status === "processing"))
      return { ...e, file: "pdfUploading" };
    return e;
  }, [design.content, pdfState.status]);
  // An empty caption hides the caption (HEY-43); preview and export render exactly the accepted text.
  const layout = useMemo(() => designToLayout(design), [design]);
  // What the printed code actually holds: the short link for dynamic codes, the serialized content (escaping,
  // vCard folding, UTF-8) for static ones. Capacity is checked on exactly this value with this layout's ECL (HEY-24).
  const encoded = useMemo(
    () => (design.model === "dynamic" ? previewShortLink(env.NEXT_PUBLIC_SHORT_LINK_BASE) : encodePayload(directContent(design.content))),
    [design.model, design.content],
  );
  const capacity = useMemo(() => layoutCapacity(layout, encoded), [layout, encoded]);
  const tooLong = capacity.ok ? null : capacity;
  const complete = isContentComplete(design.content) && Object.keys(errors).length === 0 && !tooLong;
  const value = design.model === "dynamic" || complete || tooLong ? encoded : env.NEXT_PUBLIC_APP_URL;
  // HEY-41: the canvas and its scan check render deferred, so settings stay responsive and the canvas keeps its last
  // finished render while a newer one is built. React discards a deferred render that newer settings overtake.
  const { layout: shownLayout, value: shownValue, rebuilding } = useShownRender(layout, value);
  const scan = useMemo(
    () => (layoutCapacity(shownLayout, shownValue).ok ? composeShared(shownLayout, shownValue).scan : null),
    [shownLayout, shownValue],
  );
  const prices = usePrices();
  // The short link as previews show it ("www.heyqr.me/r/…"): the real slug is assigned when the plan starts.
  const shortLabel = previewShortLink(env.NEXT_PUBLIC_SHORT_LINK_BASE).replace(/^https?:\/\//, "");
  const priceCents = design.model === "dynamic" ? prices.cents.starter : prices.cents.single;
  const price = formatMoney(priceCents, prices.currency);
  const canDownload = complete && Boolean(scan?.ok) && !saving;

  /** Steps are URL state: pushState keeps browser Back working without a server round trip. */
  const goTo = (next: EditorStep) => {
    const url = new URL(window.location.href);
    url.searchParams.set("step", next);
    url.searchParams.delete("resume");
    // Design S-E08: past the Type step the URL names the draft's type, so a reload's skeleton shows the right one
    // (it's the draft's own type, so reading it again on load changes nothing).
    if (next === "type") url.searchParams.delete("type");
    else url.searchParams.set("type", design.content.type);
    window.history.pushState(null, "", url);
    window.scrollTo({ top: 0 });
  };

  /** Content must be valid before Design; otherwise show the errors and focus the first one. */
  const toDesign = () => {
    const keys = Object.keys(errors);
    if (keys.length === 0 && !tooLong) return goTo("design");
    if (keys.length === 0) {
      // Too long: stay on Content, where the notice says what to shorten; focus the first field to edit.
      if (step !== "content") goTo("content");
      window.setTimeout(() => document.querySelector<HTMLElement>("[id^=content-]:is(input, textarea)")?.focus(), 50);
      return;
    }
    setShowErrors(true);
    if (step !== "content") goTo("content");
    // The first field marked invalid, in form order (direct fields are content-<name>; hosted fields carry ids too).
    window.setTimeout(
      () => (document.getElementById(`content-${keys[0]}`) ?? document.querySelector<HTMLElement>("form [aria-invalid=true]"))?.focus(),
      50,
    );
  };

  const requestStep = (target: EditorStep) => (target === "design" ? toDesign() : goTo(target));

  /** What was typed for each type during this visit, so trying another type and coming back keeps it. */
  const stash = useRef<Partial<Record<QrType, AnyQrContent>>>({});
  /**
   * A new type keeps the mode when it supports it; otherwise it changes and the user is told. Hosted pages are always
   * Dynamic (no notice: the Type step says so).
   */
  const changeType = (type: QrType) => {
    if (type === design.content.type) return;
    const model = modeFor(type, design.model);
    if (model !== design.model && !isHostedType(type)) toast(t("mode.switched", { type: tTypes(type) }), { id: "mode-switched" });
    stash.current[design.content.type] = design.content;
    setShowErrors(false);
    setPdfState({ status: "idle" });
    patch({ content: stash.current[type] ?? emptyContent(type), model });
  };

  /*
   * A type in the URL (design handoff: /create?step=content&type=menu, Explore's CTA or a shared link) opens with that
   * type selected; the draft's look is kept. An unknown type falls back to the Type step. Read once, then dropped from
   * the URL so Back and refresh follow the draft.
   */
  const urlType = useRef(params.get("type"));
  const applyUrlType = useEffectEvent(() => {
    const raw = urlType.current;
    if (raw === null) return;
    urlType.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("type");
    const known = isHostedType(raw) || (QR_CONTENT_TYPES as readonly string[]).includes(raw);
    if (!known) url.searchParams.set("step", "type");
    window.history.replaceState(null, "", url);
    if (known && raw !== design.content.type) changeType(raw as QrType);
  });
  useEffect(() => applyUrlType(), []);

  // HEY-34 / HEY-35: colour and size fields whose text isn't valid. Export stops there instead of using the previous value.
  const [invalidColors, setInvalidColors] = useState<string[]>([]);
  const [showColorErrors, setShowColorErrors] = useState(false);
  const onColorValidity = useCallback(
    (id: string, valid: boolean) =>
      setInvalidColors((cur) => (valid ? (cur.includes(id) ? cur.filter((x) => x !== id) : cur) : cur.includes(id) ? cur : [...cur, id])),
    [],
  );

  const download = () => {
    // The scan check shown may still describe the previous settings; export only what passes now.
    if (!complete || !composeShared(layout, value).scan.ok) return;
    const firstInvalid = invalidColors[0];
    if (firstInvalid) {
      setShowColorErrors(true);
      document.getElementById(firstInvalid)?.focus();
      return;
    }
    startSaving(async () => {
      if (!signedIn) {
        // Design 3.1: a guest first sees the export screen (layout, file, price), then continues with Google.
        router.push("/create/export");
        return;
      }
      const name = design.name.trim() || contentDisplayName(design.content) || t("namePlaceholder");
      const destination = design.model === "dynamic" && design.content.type === "website" ? encodePayload(design.content) : undefined;
      // HEY-77: the draft's claim key makes this save safe to repeat (refresh, retry, second tab): the account gets one
      // code for this draft. A request that fails outright (network, lost response) keeps the draft for a retry.
      const result = await saveDraft({
        name,
        model: design.model,
        content: design.content,
        destination,
        claimKey: draftClaimKey(),
        // HEY-76: the layout keeps the name the guest saw on Export ("Vertical card"); the code keeps its own name.
        layouts: [{ name: t(`presets.${design.preset}`), layout, editor: designSettingsOf(design) }],
      }).catch(() => ({ ok: false as const, error: "generic" as const }));
      if (!result.ok && result.error === "draft_limit") {
        // HEY-80: the account's saved drafts are full. Nothing is lost: the design stays here (and in this browser) and
        // the same Export saves it once a slot is free in My QR codes.
        toast.error(tErrors("draft_limit", { limit: DRAFT_LIMIT }), {
          id: "draft-limit",
          duration: 12_000,
          action: { label: t("openLibrary"), onClick: () => router.push("/dashboard") },
        });
        return;
      }
      if (!result.ok) {
        toast.error(
          tErrors(result.error === "unauthorized" || result.error === "invalid" || result.error === "too_long" ? result.error : "generic"),
        );
        return;
      }
      clearDraft();
      // Back from sign-in (3.3): the export screen opens with the format, size and transparency chosen as a guest.
      const next = new URLSearchParams({ qr: result.data.qrCodeId, layout: result.data.layoutIds[0] ?? "" });
      if (resume) {
        next.set("signedIn", "1");
        for (const k of ["format", "res", "transparent"]) {
          const v = params.get(k);
          if (v) next.set(k, v);
        }
      }
      router.push(`/create/export?${next.toString()}`);
    });
  };

  const [publishing, startPublishing] = useTransition();
  /** HEY-211 "Publish menu and return": the hosted rules first (same messages as Publish), then the server. */
  const publishKit = () => {
    if (!kit) return;
    const keys = Object.keys(errors);
    if (keys.length) {
      setShowErrors(true);
      toast.error(tKit("fix", { count: keys.length }), { id: "kit-menu-fix" });
      window.setTimeout(
        () => (document.getElementById(`content-${keys[0]}`) ?? document.querySelector<HTMLElement>("form [aria-invalid=true]"))?.focus(),
        50,
      );
      return;
    }
    startPublishing(async () => {
      const r = await publishKitMenuAction({ kitId: kit.id, name: design.name, content: design.content, locale }).catch(() => null);
      if (!r?.ok) {
        if (r?.error === "unauthorized") {
          // The session ended while building: sign in again and come back to this same builder (the draft is kept here).
          router.push(`/sign-in?next=${encodeURIComponent(`/create?step=content&type=menu&kit=${kit.id}`)}`);
          return;
        }
        toast.error(r?.error === "draft_limit" ? tErrors("draft_limit", { limit: DRAFT_LIMIT }) : tKit("failed"), {
          id: "kit-menu-failed",
        });
        return;
      }
      clearDraft();
      router.push(`/cafe-kit/${kit.id}/brand?menu=${r.data.state}`);
    });
  };

  // Coming back from Google sign-in: continue to the export step automatically, once the scan check has passed.
  useAutoResume({ resume, signedIn, restored, ready: complete && Boolean(scan?.ok) }, () => download());

  const exportButton = (size: "sm" | "md" | "lg", className?: string) => (
    // HEY-191: while the draft saves, the button stays at full strength and focus (design `.is-loading`), and a
    // second press does nothing; afterwards it's enabled again only when the code can be downloaded.
    <Button
      variant="primary"
      size={size}
      className={className}
      disabled={!canDownload && !saving}
      loading={saving}
      loadingText={t("saving")}
      onClick={download}
    >
      {t("export")}
      <ArrowRightIcon aria-hidden />
    </Button>
  );

  const back = kit ? (
    <Button asChild variant="ghost" size="sm">
      <Link href={`/cafe-kit/menu?kit=${encodeURIComponent(kit.id)}`}>
        <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
        <span className="max-sm:sr-only">{tKit("backToKit")}</span>
      </Link>
    </Button>
  ) : step === "type" ? (
    <Button asChild variant="ghost" size="sm">
      <Link href="/">
        <ArrowLeftIcon aria-hidden />
        <span className="max-sm:sr-only">{t("backTo.home")}</span>
      </Link>
    </Button>
  ) : (
    <Button variant="ghost" size="sm" onClick={() => goTo(step === "content" ? "type" : "content")}>
      <ArrowLeftIcon aria-hidden />
      <span className="max-sm:sr-only">{t(step === "content" ? "backTo.type" : "backTo.content")}</span>
    </Button>
  );

  return (
    <TabsPrimitive.Root value={step} onValueChange={(v) => requestStep(v as EditorStep)} className="flex flex-col">
      <div className={editorTopBar}>
        <div className={editorTopBarInner}>
          {/* min-w-fit: the icon-only Back keeps its 44 px target next to the steps on a 320 px phone. */}
          <div className="flex min-w-fit flex-1">{back}</div>
          {kit ? null : (
            <EditorSteps label={t("stepsLabel")} current={step} steps={EDITOR_STEPS.map((s) => ({ value: s, label: t(`steps.${s}`) }))} />
          )}
          <div className="flex min-w-0 flex-1 items-center justify-end">
            {step === "design" ? (
              exportButton("sm", "max-sm:hidden")
            ) : (
              <span className="text-caption text-muted-foreground max-lg:hidden">{t("previewFrom", { price })}</span>
            )}
          </div>
        </div>
      </div>

      {/* HEY-180 (as HEY-63's settings panels): a step panel isn't a Tab stop. It has no visible ring, and each step
          starts with its own controls. */}
      <TabsPrimitive.Content value="type" tabIndex={-1} className="animate-rise outline-none">
        <TypeStep
          type={design.content.type}
          mode={design.model}
          onTypeChange={changeType}
          onModeChange={(model) => patch({ model })}
          onContinue={() => goTo("content")}
        />
      </TabsPrimitive.Content>

      <TabsPrimitive.Content value="content" tabIndex={-1} className="animate-rise outline-none">
        <ContentStep
          content={design.content}
          mode={design.model}
          name={design.name}
          errors={errors}
          showErrors={showErrors}
          tooLong={tooLong}
          onContentChange={(content) => patch({ content })}
          onNameChange={(name) => patch({ name })}
          onBack={() => (kit ? router.push(`/cafe-kit/menu?kit=${encodeURIComponent(kit.id)}`) : goTo("type"))}
          onContinue={kit ? publishKit : toDesign}
          banner={kit ? <KitMenuBanner /> : undefined}
          continueLabel={kit ? tKit("publish") : undefined}
          continuePending={publishing}
          backLabel={kit ? tKit("backToKit") : undefined}
          signedIn={signedIn}
          shortLabel={shortLabel}
          pdfState={pdfState}
          onPdfState={setPdfState}
          hostedNeeds={
            publish.kind === "trial"
              ? t("hosted.trialCovers")
              : publish.kind === "slot"
                ? t("hosted.readySlot", { used: publish.used, limit: publish.limit, plan: tPlan(`plan.${publish.plan}`) })
                : publish.kind === "limit"
                  ? t("hosted.atLimit", { limit: publish.limit, plan: tPlan(`plan.${publish.plan}`) })
                  : t("hosted.needsPlan", {
                      starter: formatMoney(prices.cents.starter, prices.currency),
                      studio: formatMoney(prices.cents.studio, prices.currency),
                    })
          }
          qrPreview={<QrPreview layout={shownLayout} value={shownValue} label={t("hosted.qrDesign")} className="w-full max-w-[18.75rem]" />}
        />
      </TabsPrimitive.Content>

      <TabsPrimitive.Content value="design" tabIndex={-1} className="animate-rise outline-none">
        <DesignStep
          design={design}
          onChange={patch}
          // Design 2.4: a new design asks Custom or Branded first; a draft that already has design work goes straight on.
          offerChooser={design.designMode === undefined && isUntouchedDesign(design)}
          title={design.name.trim() || contentDisplayName(design.content) || t("namePlaceholder")}
          shown={{ layout: shownLayout, value: shownValue, rebuilding }}
          latest={{ layout, value }}
          scan={scan}
          tooLong={tooLong}
          onEditContent={() => goTo("content")}
          showFieldErrors={showColorErrors}
          onFieldValidity={onColorValidity}
          action={exportButton}
          bottomInfo={
            <BottomBarInfo title={t(design.model === "dynamic" ? "pricePerMonth" : "priceOnce", { price })} hint={t("previewFree")} />
          }
          note={t("previewNote")}
          // Design 1.6 / 10.7: the stage's "QR design | After scan" switch, for every type, so people check what a scan
          // opens while they style the code.
          afterScan={<AfterScanPreview design={design} shortLabel={shortLabel} />}
          // HEY-213: a signed-in owner can save this design as a Batch Studio template (Static QR, URL or text).
          panelHead={signedIn && !kit ? <BatchTemplateCard design={design} /> : undefined}
        />
      </TabsPrimitive.Content>
    </TabsPrimitive.Root>
  );
}
