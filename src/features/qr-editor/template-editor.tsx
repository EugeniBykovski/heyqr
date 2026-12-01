"use client";

import { layoutCapacity } from "@heyqr/qr-core";
import { ArrowLeftIcon, LayersIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { fill, rowPayload, SAMPLE_IDS, sampleValues } from "@/entities/batch";
import { composeShared, designToLayout, patchDesign, type EditorDesign } from "@/entities/qr";
import { Link, useRouter } from "@/i18n/navigation";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { BatchTemplateDialog, type BatchTemplateRef } from "./batch-template";
import { BottomBarInfo } from "./bottom-bar";
import { useShownRender } from "./design-canvas";
import { DesignStep } from "./design-step";
import { editorTopBar, editorTopBarInner } from "./editor-layout";

/**
 * HEY-213 "Edit template" (design BT-03): the existing QR editor's Design step on a Batch Studio template, with a
 * template bar. The canvas shows the first sample row (000124): its payload and caption filled in. Saving makes the
 * next revision; batches launched earlier keep the revision they ran with.
 */
export function TemplateEditor({ template, initialDesign }: { template: BatchTemplateRef; initialDesign: EditorDesign }) {
  const t = useTranslations("batch.template");
  const tEditor = useTranslations("editor");
  const router = useRouter();
  const [design, setDesign] = useState(initialDesign);
  const [saved, setSaved] = useState(initialDesign);
  const [open, setOpen] = useState(false);
  const patch = (p: Partial<EditorDesign>) => setDesign((d) => patchDesign(d, p));
  const layout = useMemo(() => designToLayout(design), [design]);
  const caption = layout.preset === "qr" ? "" : layout.caption.text;
  const { kind, content, filename } = template.patterns;
  // The first sample row (000124): its payload and its caption, as the canvas and the scan check show them.
  const { sample, value } = useMemo(() => {
    const p = { kind, content, filename, caption };
    const values = sampleValues(p, SAMPLE_IDS[0]);
    const payload = rowPayload(p, values);
    return {
      sample: { ...layout, caption: { ...layout.caption, text: fill(caption, values) } },
      value: payload.ok ? payload.payload : SAMPLE_IDS[0],
    };
  }, [layout, caption, kind, content, filename]);
  const capacity = layoutCapacity(sample, value);
  const tooLong = capacity.ok ? null : capacity;
  const shown = useShownRender(sample, value);
  const scan = useMemo(
    () => (layoutCapacity(shown.layout, shown.value).ok ? composeShared(shown.layout, shown.value).scan : null),
    [shown.layout, shown.value],
  );
  const [showFieldErrors] = useState(false);
  const onFieldValidity = useCallback(() => undefined, []);
  const changed = design !== saved;

  const saveButton = (size: "sm" | "md", className?: string) => (
    <Button variant="primary" size={size} className={className} disabled={!scan?.ok || Boolean(tooLong)} onClick={() => setOpen(true)}>
      <LayersIcon aria-hidden />
      {t("saveRevision")}
    </Button>
  );

  return (
    <div className="flex flex-col">
      <div className={editorTopBar}>
        <div className={editorTopBarInner}>
          <div className="flex min-w-fit flex-1">
            <Button asChild variant="ghost" size="sm">
              <Link href="/batch">
                <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
                <span className="max-sm:sr-only">{t("backToStudio")}</span>
              </Link>
            </Button>
          </div>
          <span className="flex min-w-0 items-center gap-2 text-label">
            <span className="truncate">{t("bar", { name: template.name, revision: template.revision })}</span>
            <Badge variant={changed ? "warning" : "success"}>{changed ? t("unsaved") : t("savedBadge")}</Badge>
          </span>
          <div className="flex min-w-0 flex-1 items-center justify-end">{saveButton("sm", "max-sm:hidden")}</div>
        </div>
      </div>
      <DesignStep
        design={design}
        onChange={patch}
        title={template.name}
        shown={shown}
        latest={{ layout: sample, value }}
        scan={scan}
        tooLong={tooLong}
        showFieldErrors={showFieldErrors}
        onFieldValidity={onFieldValidity}
        action={saveButton}
        bottomInfo={<BottomBarInfo title={template.name} hint={t("sampleHint", { id: SAMPLE_IDS[0] })} />}
        note={t("sampleHint", { id: SAMPLE_IDS[0] })}
        panelHead={
          <p className="mb-4 rounded-lg bg-subtle p-3 text-caption text-secondary-foreground">
            {t("editorHint")} {tEditor("previewFree")}
          </p>
        }
      />
      {open ? (
        <BatchTemplateDialog
          open={open}
          onOpenChange={setOpen}
          design={design}
          template={template}
          onSaved={() => {
            setSaved(design);
            router.push("/batch");
          }}
        />
      ) : null}
    </div>
  );
}
