"use client";

import { BracesIcon, LayersIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  BATCH_MAX_NAME,
  filenameFor,
  fill,
  rowFilename,
  entryName,
  rowPayload,
  SAMPLE_IDS,
  sampleValues,
  templateProblems,
  type BatchPatterns,
  type PayloadKind,
} from "@/entities/batch";
import { designSettingsOf, designToLayout, QrPreview, type EditorDesign } from "@/entities/qr";
import { useRouter } from "@/i18n/navigation";
import { saveBatchTemplate } from "@/server/actions/batch";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { Field } from "@/shared/ui/field";
import { Input } from "@/shared/ui/input";
import { Segmented } from "@/shared/ui/segmented";

export type BatchTemplateRef = { id: string; name: string; revision: number; patterns: Omit<BatchPatterns, "caption"> };

/**
 * HEY-213 "Save as batch template" (design BT-03/BT-04): the editor's current design becomes a Batch Studio template,
 * with the QR content (a URL with variables or plain text) and the output filename. The printed caption is the design's
 * own caption, so "Serial {{id}}" there prints each row's serial. Saving an existing template makes its next revision.
 */
export function BatchTemplateDialog({
  open,
  onOpenChange,
  design,
  template,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  design: EditorDesign;
  template?: BatchTemplateRef;
  onSaved?: (saved: { templateId: string; revision: number }) => void;
}) {
  const t = useTranslations("batch.template");
  const tErr = useTranslations("batch.template.errors");
  const router = useRouter();
  const ids = useId();
  const [name, setName] = useState(template?.name ?? (design.name.trim() || t("defaultName")));
  const [kind, setKind] = useState<PayloadKind>(template?.patterns.kind ?? "url");
  const [content, setContent] = useState(template?.patterns.content ?? "https://brand.com/products/{{id}}");
  const [filename, setFilename] = useState(template?.patterns.filename ?? "product-{{id}}.svg");
  const [tried, setTried] = useState(false);
  const [saving, startSaving] = useTransition();
  const layout = useMemo(() => designToLayout(design), [design]);
  const caption = layout.preset === "qr" ? "" : layout.caption.text;
  const patterns: BatchPatterns = { kind, content, caption, filename };
  const problems = templateProblems(name, patterns);
  const first = (k: string) =>
    tried && problems.some((p) => p.startsWith(k)) ? tErr(problems.find((p) => p.startsWith(k)) ?? "content_empty") : undefined;

  const samples = SAMPLE_IDS.map((id) => {
    const values = sampleValues(patterns, id);
    const payload = rowPayload(patterns, values);
    const file = rowFilename(filename, values);
    return {
      id,
      payload: payload.ok ? payload.payload : null,
      file: file.ok ? entryName(file.raw, "svg") : null,
      layout: { ...layout, caption: { ...layout.caption, text: fill(caption, values) } },
    };
  });

  const save = () => {
    setTried(true);
    if (problems.length) return;
    startSaving(async () => {
      const result = await saveBatchTemplate({
        templateId: template?.id,
        name,
        layout,
        editor: designSettingsOf(design),
        patterns: { kind, content, filename },
      }).catch(() => ({ ok: false as const, error: "failed" as const }));
      if (!result.ok) {
        toast.error(result.error === "unauthorized" ? t("signIn") : t("failed"), { id: "batch-template" });
        return;
      }
      toast.success(t(template ? "revised" : "saved", { revision: result.data.revision }), {
        id: "batch-template",
        action: { label: t("runBatch"), onClick: () => router.push(`/batch/new?template=${result.data.templateId}`) },
      });
      onOpenChange(false);
      onSaved?.(result.data);
    });
  };

  const insert = (value: string, set: (v: string) => void) => set(`${value}{{id}}`);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("close")} className="sm:w-[min(100%-2rem,40rem)]">
        <DialogTitle>{template ? t("reviseTitle", { revision: template.revision + 1 }) : t("title")}</DialogTitle>
        <DialogDescription>{t("lead")}</DialogDescription>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field id={`${ids}-name`} label={t("name")} error={first("name")}>
            <Input id={`${ids}-name`} value={name} maxLength={BATCH_MAX_NAME} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-label" id={`${ids}-kind`}>
              {t("kind")}
            </span>
            <Segmented
              label={t("kind")}
              value={kind}
              onChange={(k) => {
                setKind(k);
                setContent(k === "text" ? "{{id}}" : "https://brand.com/products/{{id}}");
              }}
              options={[
                { value: "url", label: t("kinds.url") },
                { value: "text", label: t("kinds.text") },
              ]}
            />
          </div>
          <Field
            id={`${ids}-content`}
            label={kind === "text" ? t("contentText") : t("contentUrl")}
            hint={kind === "text" ? t("contentTextHint") : t("contentUrlHint", { url: samples[0]?.payload ?? "" })}
            error={first("content")}
          >
            <div className="flex gap-2">
              <Input id={`${ids}-content`} value={content} spellCheck={false} dir="ltr" onChange={(e) => setContent(e.target.value)} />
              <Button
                type="button"
                variant="secondary"
                onClick={() => insert(content, setContent)}
                aria-label={t("insert", { field: t("contentUrl") })}
              >
                <BracesIcon aria-hidden />
                {"{{id}}"}
              </Button>
            </div>
          </Field>
          <Field
            id={`${ids}-file`}
            label={t("filename")}
            hint={t("filenameHint", { svg: filenameFor(filename, "svg"), png: filenameFor(filename, "png") })}
            error={first("filename")}
          >
            <div className="flex gap-2">
              <Input id={`${ids}-file`} value={filename} spellCheck={false} dir="ltr" onChange={(e) => setFilename(e.target.value)} />
              <Button
                type="button"
                variant="secondary"
                onClick={() => insert(filename, setFilename)}
                aria-label={t("insert", { field: t("filename") })}
              >
                <BracesIcon aria-hidden />
                {"{{id}}"}
              </Button>
            </div>
          </Field>
          <p className="rounded-lg bg-subtle p-3 text-caption text-secondary-foreground">
            {caption ? t("captionUses", { caption }) : t("captionNone")}
          </p>
          <div className="flex flex-col gap-2">
            <span className="text-label">{t("previewTitle")}</span>
            <ul aria-label={t("previewTitle")} className="grid grid-cols-3 gap-2">
              {samples.map((s) => (
                <li key={s.id} className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-2">
                  <QrPreview layout={s.layout} value={s.payload ?? s.id} label={t("previewLabel", { id: s.id })} className="w-full" />
                  <span className="truncate text-micro text-muted-foreground" dir="ltr">
                    {s.payload ?? "—"}
                  </span>
                  <span className="truncate font-mono text-micro" dir="ltr">
                    {s.file ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-caption text-muted-foreground">{t("previewHint")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" loading={saving} loadingText={t("saving")}>
              <LayersIcon aria-hidden />
              {template ? t("saveRevision") : t("save")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The editor panel's card: what a batch template is, and the button that opens the dialog. */
export function BatchTemplateCard({ design, template }: { design: EditorDesign; template?: BatchTemplateRef }) {
  const t = useTranslations("batch.template");
  const [open, setOpen] = useState(false);
  return (
    <section aria-labelledby="batch-template-card" className="mb-5 flex flex-col gap-2 rounded-xl border border-border bg-subtle p-3.5">
      <h2 id="batch-template-card" className="flex items-center gap-1.5 text-label">
        <LayersIcon aria-hidden className="size-4" />
        {template ? t("cardTitleEdit", { name: template.name, revision: template.revision }) : t("cardTitle")}
      </h2>
      <p className="text-caption text-secondary-foreground">{t("cardText")}</p>
      <Button variant="secondary" size="sm" className="self-start" onClick={() => setOpen(true)}>
        {template ? t("saveRevision") : t("open")}
      </Button>
      {open ? <BatchTemplateDialog open={open} onOpenChange={setOpen} design={design} template={template} /> : null}
    </section>
  );
}
