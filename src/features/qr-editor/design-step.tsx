"use client";

import { contrastRatio, layoutGeometry, pngPixelSize, type Layout, type QrCapacity, type ScanReport } from "@heyqr/qr-core";
import { Maximize2Icon, Redo2Icon, Undo2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { brandColorPatch, brandLookPatch, designToLayout, QrPreview, type EditorDesign } from "@/entities/qr";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { Stage, StageBar, StageCanvas, StageFoot, type StageTone } from "@/shared/ui/stage";
import { BottomBar } from "./bottom-bar";
import { SAMPLE_LOGO } from "@/entities/qr";
import { DesignCanvas } from "./design-canvas";
import { DesignSettings, type DesignGroup } from "./design-settings";
import { editorPanel, editorRoot, editorStage } from "./editor-layout";
import { ScanCheckButton, ScanStatus, type ScanFix, type ScanGuidanceProps } from "./scan-status";
import type { ScanDecode } from "./use-scan-check";
import { useScanGuidance } from "./use-scan-guidance";
import { TooLongNotice } from "./too-long-notice";
import { useDesignHistory } from "./use-design-history";
import { useStageView } from "./use-stage-view";

/** CSS px per mm: "Actual size" shows print layouts at their physical size on a standard 96 dpi screen. */
const CSS_PX_PER_MM = 96 / 25.4;

/** Layout, QR and file dimensions of what the canvas shows (design 1.6 stage footer): the export's own sizes. */
export function layoutDims(layout: Layout) {
  const g = layoutGeometry(layout);
  const n = (v: number) => (layout.unit === "mm" ? Math.round(v * 10) / 10 : Math.round(v));
  const file = pngPixelSize(layout);
  return {
    // Design 1.8: "Layout 90 mm × 50 mm · QR 35 × 35 mm · File PNG 1063 × 591 px".
    layout: `${n(g.width)} ${layout.unit} × ${n(g.height)} ${layout.unit}`,
    qr: `${n(g.qr[2])} × ${n(g.qr[2])} ${layout.unit}`,
    file: `PNG ${file.width} × ${file.height} px`,
    actual:
      layout.unit === "mm"
        ? { width: `${g.width * CSS_PX_PER_MM}px`, height: `${g.height * CSS_PX_PER_MM}px` }
        : { width: `${g.width}px`, height: `${g.height}px` },
  };
}

/*
 * Design "editor · Design" (1.6–1.16): the stage (layout name, Undo / Redo, canvas background, Fit / Actual size,
 * dimensions, scan check, the step's action) and the grouped design settings. Shared by creating a code (QrEditor) and
 * editing a saved layout (LayoutEditor, HEY-45), so both edit with exactly the same controls, checks and rendering.
 * The editor that owns the state passes `onChange`; every control, preset, fix and Undo goes through it.
 */
export function DesignStep({
  design,
  onChange,
  title,
  shown,
  latest,
  scan,
  tooLong,
  onEditContent,
  showFieldErrors,
  onFieldValidity,
  action,
  bottomInfo,
  note,
  offerChooser = false,
  stageTitle,
  panelHead,
  initialGroup,
  afterScan,
}: {
  design: EditorDesign;
  onChange: (patch: Partial<EditorDesign>) => void;
  title: string;
  /** What the canvas shows (useShownRender). */
  shown: { layout: Layout; value: string; rebuilding: boolean };
  /** HEY-67: the latest settings (the canvas may still show an earlier render); the scan check decodes these. */
  latest: { layout: Layout; value: string };
  scan: ScanReport | null;
  tooLong: QrCapacity | null;
  onEditContent?: () => void;
  showFieldErrors: boolean;
  onFieldValidity: (id: string, valid: boolean) => void;
  /** The step's main action (Export, or Save when editing), rendered at the given size. */
  action: (size: "md", className?: string) => ReactNode;
  bottomInfo: ReactNode;
  note: string;
  /** New codes ask Custom or Branded first (design 2.4); a saved layout opens straight in the workspace. */
  offerChooser?: boolean;
  /** Replaces the stage bar title, e.g. the layouts of a saved code as tabs (design "ltabs"). */
  stageTitle?: ReactNode;
  /** Shown above the settings, e.g. the layout name (Edit design). */
  panelHead?: ReactNode;
  /** The settings group to open first, e.g. Size when coming from "Set up for print" (Edit design ?group=size). */
  initialGroup?: DesignGroup;
  /** Hosted pages (design 10.7 / 11.16): the "After scan" page, offered beside the QR design on the stage. */
  afterScan?: ReactNode;
}) {
  const t = useTranslations("editor");
  const ts = useTranslations("editor.stage");
  const history = useDesignHistory(design, onChange);
  const view = useStageView();
  const [stageMode, setStageMode] = useState<"qr" | "scan">("qr");
  const showScan = Boolean(afterScan) && stageMode === "scan";
  const [group, setGroup] = useState<DesignGroup>(initialGroup ?? (design.designMode === "branded" ? "brand" : "layout"));
  // Design 2.6 / 5.3: while an image is read, the last ready design stays and the canvas says what is happening.
  const [brandBusy, setBrandBusy] = useState(false);
  const tm = useTranslations("editor.designMode");
  const chooseMode = (mode: "custom" | "branded") => {
    // Only the mode changes: content, colours and every other setting stay (switching never loses work).
    history.change({ designMode: mode });
    setGroup(mode === "branded" ? "brand" : "layout");
  };
  const [full, setFull] = useState(false);
  const onLogoApplied = useCallback(
    (from: number, to: number) => toast(t("scanCheck.logoApplied", { from, to }), { id: "design-notice" }),
    [t],
  );
  // A fix removes the failure panel and its button: focus goes to the visible "Check scan", where the re-check of the
  // fixed artwork is announced.
  const onFixApplied = useCallback(
    () =>
      requestAnimationFrame(() =>
        [...document.querySelectorAll<HTMLElement>("[data-scan-check]")].find((b) => b.offsetParent !== null)?.focus(),
      ),
    [],
  );
  const scanCheck = useScanGuidance({ latest, design, change: history.change, onLogoApplied, onFixApplied });
  const openGroup = (g: DesignGroup, focusId?: string) => {
    setGroup(g);
    if (focusId) requestAnimationFrame(() => document.getElementById(focusId)?.focus());
  };
  const guidance: ScanGuidanceProps = {
    evidence: { logoSize: design.logoSize, ratio: contrastRatio(design.fg, design.bg) },
    onCause: (c) => (c === "text" ? openGroup("caption", "caption") : scanCheck.fixCause(c)),
    onRetry: scanCheck.check,
    onOpenLogo: () => openGroup("logo"),
    logoSearch: scanCheck.logoSearch,
  };
  const expandRef = useRef<HTMLButtonElement>(null);
  const dims = layoutDims(shown.layout);
  const notice = useCallback((message: string) => toast(message, { id: "design-notice" }), []);
  // The full failure explanation: in the settings panel below 1024 px, in the stage footer from 1024 px (design 1.9).
  const failurePanel =
    !tooLong &&
    scan !== null &&
    ((!scan.ok && !shown.rebuilding) ||
      scanCheck.logoSearch !== null ||
      scanCheck.decode?.kind === "unreadable" ||
      scanCheck.decode?.kind === "error");
  const panelDecode = scanCheck.decode?.kind === "checking" ? null : scanCheck.decode;
  const fix = (f: ScanFix) => (f.kind === "reduceLogo" ? void scanCheck.reduceLogo() : scanCheck.fixCause("eyes"));

  const historyButtons = (
    <div
      role="group"
      aria-label={ts("history")}
      className="inline-flex flex-none gap-0.5 rounded-full border border-border bg-subtle p-0.5"
    >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={ts("undo")}
        title={ts("undo")}
        disabled={!history.canUndo}
        onClick={history.undo}
      >
        <Undo2Icon aria-hidden />
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={ts("redo")}
        title={ts("redo")}
        disabled={!history.canRedo}
        onClick={history.redo}
      >
        <Redo2Icon aria-hidden />
      </Button>
    </div>
  );

  const canvas = (
    <DesignCanvas
      layout={shown.layout}
      value={shown.value}
      rebuilding={shown.rebuilding || brandBusy}
      label={t("preview")}
      tooLongLabel={t("tooLong.preview")}
      watermark={t("preview")}
      updatingLabel={brandBusy ? t("brand.readingCanvas") : design.designMode === "branded" ? t("brand.updating") : t("updatingPreview")}
    />
  );

  if (offerChooser && design.designMode === undefined) return <ModeChooser design={design} value={shown.value} onChoose={chooseMode} />;

  return (
    <div className={`${editorRoot} group/step`}>
      <section aria-label={t("preview")} className={editorStage}>
        <Stage className="rounded-xl" tone={view.tone}>
          <StageBar>
            {stageTitle ?? <span className="min-w-0 grow truncate px-1 text-label">{title}</span>}
            <Badge variant={design.model === "dynamic" ? "accent" : "neutral"}>{t(`model.${design.model}`)}</Badge>
            {afterScan ? (
              <Segmented
                label={t("hosted.previewSwitch")}
                value={stageMode}
                options={["qr", "scan"] as const}
                render={(o) => t(o === "qr" ? "hosted.qrDesign" : "hosted.afterScan")}
                onChange={setStageMode}
              />
            ) : null}
            <div className="flex basis-full flex-wrap items-center gap-2 max-sm:hidden lg:basis-auto">
              {historyButtons}
              <Segmented
                label={ts("background")}
                value={view.tone}
                options={["light", "dark", "checker"] as const}
                render={(o) => ts(`bg.${o}`)}
                onChange={view.setTone}
              />
              <Segmented
                label={ts("scale")}
                value={view.fit}
                options={["fit", "actual"] as const}
                render={(o) => ts(o)}
                onChange={view.setFit}
              />
            </div>
          </StageBar>
          {showScan ? <div className="flex justify-center px-4 py-6">{afterScan}</div> : null}
          <div className={cn("relative", showScan && "hidden")}>
            <StageCanvas actual={view.fit === "actual" ? dims.actual : undefined} className="select-none">
              {canvas}
            </StageCanvas>
            <div className="pointer-events-none absolute inset-x-2 bottom-2 flex flex-wrap items-end justify-between gap-2">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[0.75rem] font-semibold",
                  view.tone === "dark" ? "bg-white/12 text-ink-200" : "bg-surface/85 text-secondary-foreground",
                )}
              >
                {view.fit === "actual" ? ts("actual") : ts("scaledToFit")}
              </span>
              <span className="pointer-events-auto ms-auto flex items-center gap-2 lg:hidden">
                {scan ? (
                  <span className="flex items-center gap-2 sm:hidden">
                    <ScanStatus report={scan} compact checking={shown.rebuilding} decode={scanCheck.decode} />
                    <ScanCheckButton iconOnly decode={scanCheck.decode} onCheck={scanCheck.check} />
                  </span>
                ) : null}
                <Button
                  ref={expandRef}
                  type="button"
                  size="icon-sm"
                  variant="secondary"
                  aria-label={ts("openFull")}
                  onClick={() => setFull(true)}
                >
                  <Maximize2Icon aria-hidden />
                </Button>
              </span>
            </div>
          </div>
          <StageFoot className="max-sm:hidden">
            <Dims dims={dims} />
            {scan ? (
              <span className="flex flex-wrap items-center gap-2">
                {/* Design 1.9 at desktop: the full explanation and its fixes sit in the stage footer. */}
                {failurePanel ? (
                  <span className="max-w-md max-lg:hidden">
                    <ScanStatus report={scan} onFix={fix} decode={panelDecode} guidance={guidance} />
                  </span>
                ) : null}
                <span className={cn("flex flex-wrap items-center gap-2", failurePanel && "lg:hidden")}>
                  <ScanStatus report={scan} compact checking={shown.rebuilding} decode={scanCheck.decode} />
                </span>
                <ScanCheckButton decode={scanCheck.decode} onCheck={scanCheck.check} />
              </span>
            ) : (
              <Badge variant="danger">{t("tooLong.badge")}</Badge>
            )}
            {/* Editor-Widths 1920+: the note shrinks and truncates (full text on hover), so Export stays on the same row. */}
            <span title={note} className="min-w-0 flex-1 truncate text-caption text-muted-foreground max-2xl:hidden">
              {note}
            </span>
            {action("md", "max-lg:hidden")}
          </StageFoot>
        </Stage>
      </section>

      <section aria-label={t("settings")} className={editorPanel}>
        <h1 className="sr-only">{t("steps.design")}</h1>
        <div className="mb-4 flex items-center justify-between gap-3 sm:hidden">
          <span className="text-label">{t("groups.label")}</span>
          {historyButtons}
        </div>
        {panelHead}
        <div role="group" aria-label={tm("label")} className="mb-5 flex rounded-full border border-border bg-subtle p-0.75">
          {(["custom", "branded"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={(design.designMode ?? "custom") === m}
              onClick={() => chooseMode(m)}
              className="min-h-9 flex-1 cursor-pointer rounded-full px-3 text-label text-secondary-foreground aria-pressed:bg-surface aria-pressed:text-foreground aria-pressed:shadow-segment"
            >
              {tm(m)}
            </button>
          ))}
        </div>
        {tooLong ? (
          <TooLongNotice className="mb-5" capacity={tooLong} onEdit={onEditContent} />
        ) : scan && failurePanel ? (
          <div className="mb-5 lg:hidden">
            <ScanStatus report={scan} onFix={fix} decode={panelDecode} guidance={guidance} />
          </div>
        ) : null}
        <DesignSettings
          group={group}
          onGroupChange={setGroup}
          design={design}
          onChange={history.change}
          showFieldErrors={showFieldErrors}
          onFieldValidity={onFieldValidity}
          value={shown.value}
          logoScanMax={scan?.maxLogoSize}
          modules={scan?.modules}
          onNotice={notice}
          onBrandBusy={setBrandBusy}
        />
        <BottomBar className="lg:hidden">
          {bottomInfo}
          {action("md")}
        </BottomBar>
      </section>

      <FullPreview
        open={full}
        onOpenChange={setFull}
        returnFocus={() => expandRef.current?.focus()}
        title={title}
        dims={dims}
        tone={view.tone}
        fit={view.fit}
        onFit={view.setFit}
        scan={scan}
        rebuilding={shown.rebuilding}
        decode={scanCheck.decode}
        onCheck={scanCheck.check}
      >
        {canvas}
      </FullPreview>
    </div>
  );
}

function Dims({ dims }: { dims: ReturnType<typeof layoutDims> }) {
  const t = useTranslations("editor.stage.dims");
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[0.8125rem] text-secondary-foreground">
      {(["layout", "qr", "file"] as const).map((k) => (
        <span key={k}>
          {t(k)}{" "}
          <b dir="ltr" className="font-semibold text-foreground tabular-nums">
            {dims[k]}
          </b>
        </span>
      ))}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  render,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  render: (o: T) => string;
  onChange: (o: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-none rounded-full border border-border bg-subtle p-0.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={o === value}
          onClick={() => onChange(o)}
          className="min-h-8 cursor-pointer rounded-full px-2.5 text-[0.8125rem] font-semibold text-secondary-foreground aria-pressed:bg-surface aria-pressed:text-foreground aria-pressed:shadow-segment"
        >
          {render(o)}
        </button>
      ))}
    </div>
  );
}

/*
 * Design 1.10: on phones and tablets the compact preview opens full screen with the same layout, its dimensions and
 * the scan check. Done closes it; the editor state is untouched (the dialog only shows the same canvas).
 */
function FullPreview({
  open,
  onOpenChange,
  title,
  dims,
  tone,
  fit,
  onFit,
  scan,
  rebuilding,
  decode,
  onCheck,
  returnFocus,
  children,
}: {
  open: boolean;
  /** Focus goes back to the button that opened the preview. */
  returnFocus: () => void;
  onOpenChange: (open: boolean) => void;
  title: string;
  dims: ReturnType<typeof layoutDims>;
  tone: StageTone;
  /** The editor's own Fit / Actual size: a viewing preference only, never an export setting. */
  fit: "fit" | "actual";
  onFit: (fit: "fit" | "actual") => void;
  scan: ScanReport | null;
  rebuilding: boolean;
  decode: ScanDecode | null;
  onCheck: () => void;
  children: ReactNode;
}) {
  const ts = useTranslations("editor.stage");
  const tDims = useTranslations("editor.stage.dims");
  const tCommon = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/*
       * Design 1.10: a full-page view at every width (up to 900 px tall). Top bar: layout name, its size in the layout's
       * unit and Done. The canvas fills the rest, with the editor's backdrop and zoom (Actual size scrolls inside the
       * canvas, so a zoomed layout can be inspected on a phone). Footer: QR and file size, scan status. The file and
       * every export option stay where they are: this view only shows the latest design, saved or not.
       */}
      <DialogContent
        closeLabel={tCommon("close")}
        hideClose
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocus();
        }}
        className="inset-0 h-svh max-h-none w-full max-w-none gap-0 overflow-hidden rounded-none bg-page p-0 pb-0 shadow-none before:hidden sm:inset-0 sm:top-0 sm:bottom-auto sm:left-0 sm:h-svh sm:max-h-none sm:w-full sm:translate-x-0 sm:rounded-none sm:pb-0"
      >
        <div className="flex h-[min(100svh,56.25rem)] flex-col">
          <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-2">
            <DialogTitle className="min-w-0 grow truncate text-label">{title}</DialogTitle>
            <DialogDescription className="sr-only">{ts("fullTitle")}</DialogDescription>
            <span dir="ltr" className="shrink-0 text-caption text-secondary-foreground tabular-nums">
              {dims.layout}
            </span>
            <Button type="button" variant="primary" size="sm" onClick={() => onOpenChange(false)}>
              {ts("done")}
            </Button>
          </div>
          <Stage tone={tone} className="min-h-0 grow rounded-none border-0">
            {fit === "actual" ? (
              <StageCanvas height="100%" actual={dims.actual} className="grow">
                {children}
              </StageCanvas>
            ) : (
              // Design .full .stage__art: Fit shows the layout at up to 520 px wide, centred on the canvas.
              <div data-slot="stage-canvas" className="grid min-h-0 grow place-items-center overflow-auto p-4">
                <div className="w-[min(100%,32.5rem)] drop-shadow-[0_14px_28px_rgb(13_13_18/0.14)]">{children}</div>
              </div>
            )}
            <StageFoot>
              <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[0.8125rem] text-secondary-foreground">
                {(["qr", "file"] as const).map((k) => (
                  <span key={k}>
                    {tDims(k)}{" "}
                    <b dir="ltr" className="font-semibold text-foreground tabular-nums">
                      {dims[k]}
                    </b>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented label={ts("scale")} value={fit} options={["fit", "actual"] as const} render={(o) => ts(o)} onChange={onFit} />
                {scan ? (
                  <>
                    <ScanStatus report={scan} compact checking={rebuilding} decode={decode} />
                    <ScanCheckButton decode={decode} onCheck={onCheck} />
                  </>
                ) : null}
              </div>
            </StageFoot>
          </Stage>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/*
 * Design 2.4 "How do you want to design it?": two large examples of the same code. Custom keeps the current design;
 * Branded opens the Brand group to start from a logo or image. Either can be switched later without losing content.
 */
function ModeChooser({ design, value, onChoose }: { design: EditorDesign; value: string; onChoose: (mode: "custom" | "branded") => void }) {
  const t = useTranslations("editor.designMode");
  const custom = designToLayout(design);
  const branded = designToLayout({
    ...design,
    ...brandColorPatch({ primary: "#1F4D3A", bg: "#F7F1E6", accent: "#C8643B" }),
    logo: { kind: "image", href: SAMPLE_LOGO },
    brand: { palette: ["#1F4D3A", "#F7F1E6", "#C8643B", "#8DB596"] },
    ...brandLookPatch(
      { ...design, brand: { palette: ["#1F4D3A", "#F7F1E6", "#C8643B", "#8DB596"] }, fg: "#1F4D3A", bg: "#F7F1E6", eyeIn: "#C8643B" },
      "art",
    ),
  });
  const card = (mode: "custom" | "branded", layout: typeof custom, badge?: string) => (
    <button
      type="button"
      onClick={() => onChoose(mode)}
      className="flex cursor-pointer flex-col gap-4 rounded-2xl border border-border bg-surface p-4 text-start shadow-1 transition-[border-color,box-shadow] duration-(--motion-fast) hover:border-accent-strong-hover hover:shadow-2 sm:p-5"
    >
      <span className="grid h-56 place-items-center rounded-xl bg-stage bg-[radial-gradient(var(--color-stage-dot)_1px,transparent_1.3px)] bg-size-[18px_18px] p-4 sm:h-64">
        <QrPreview layout={layout} value={value} label="" className="size-full" />
      </span>
      <span className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-h2">{t(mode === "custom" ? "customTitle" : "brandedTitle")}</span>
          {badge ? <Badge variant="accent">{badge}</Badge> : null}
        </span>
        <span className="text-secondary-foreground">{t(mode === "custom" ? "customText" : "brandedText")}</span>
      </span>
    </button>
  );
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12">
      <header className="flex max-w-measure flex-col gap-2">
        <h1 className="text-h1">{t("chooseTitle")}</h1>
        <p className="text-secondary-foreground">{t("chooseLead")}</p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        {card("custom", custom)}
        {card("branded", branded, t("brandedBadge"))}
      </div>
    </div>
  );
}
