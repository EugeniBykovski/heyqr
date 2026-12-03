"use client";

import { PrinterIcon } from "lucide-react";
import { Button } from "@/shared/ui/button";

/** "Print or save as PDF": the browser's print dialog, where every browser also offers saving the page as a PDF. */
export function PrintButton({ label }: { label: string }) {
  return (
    <Button type="button" variant="secondary" size="sm" className="print:hidden" onClick={() => window.print()}>
      <PrinterIcon aria-hidden />
      {label}
    </Button>
  );
}
