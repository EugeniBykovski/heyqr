"use client";

import { Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { removeBatchJob, removeBatchTemplate } from "@/server/actions/batch";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";

/**
 * Batch Studio "Remove": a batch from the history (its files and ZIP), or a template with its revisions and every batch
 * made from it. Always confirmed first, since it can't be undone; a running batch can't be removed.
 */
export function RemoveButton({
  kind,
  id,
  name,
  runs = 0,
  disabled = false,
  onRemoved,
}: {
  kind: "job" | "template";
  id: string;
  name: string;
  /** Templates: how many batches go with it. */
  runs?: number;
  disabled?: boolean;
  onRemoved?: () => void;
}) {
  const t = useTranslations(`batch.remove.${kind}`);
  const tr = useTranslations("batch.remove");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const remove = () =>
    start(async () => {
      const r = await (kind === "job" ? removeBatchJob(id) : removeBatchTemplate(id)).catch(() => ({
        ok: false as const,
        error: "failed" as const,
      }));
      if (!r.ok) {
        toast.error(r.error === "processing" ? tr("running") : tr("failed"), { id: `remove-${id}` });
        return;
      }
      setOpen(false);
      toast.success(t("done", { name }), { id: `remove-${id}` });
      if (onRemoved) onRemoved();
      else router.refresh();
    });
  return (
    <>
      <Button variant="ghost-danger" size="sm" disabled={disabled} onClick={() => setOpen(true)} aria-label={t("action", { name })}>
        <Trash2Icon aria-hidden />
        <span className="max-sm:sr-only">{tr("short")}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent role="alertdialog" closeLabel={tr("cancel")}>
          <DialogTitle>{t("title", { name })}</DialogTitle>
          <DialogDescription>{kind === "template" ? t("text", { runs }) : t("text")}</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger-solid" loading={pending} loadingText={tr("removing")} onClick={remove}>
              <Trash2Icon aria-hidden />
              {t("confirm")}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {tr("cancel")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
