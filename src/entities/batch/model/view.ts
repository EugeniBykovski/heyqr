/** HEY-213: a batch as its page shows and polls it (GET /api/batch/jobs/[jobId]). */
export type BatchJobView = {
  id: string;
  number: number;
  status: "running" | "done" | "partial";
  format: "svg" | "png";
  sourceName: string;
  total: number;
  skipped: number;
  processed: number;
  verified: number;
  failed: number;
  retries: number;
  template: { id: string; name: string; revision: number; latest: number };
  zip: { name: string | null; files: number | null; partial: boolean | null } | null;
  failures: { id: string; sheetRow: number; error: string | null }[];
  /** BT-16: rows of manifest.csv as the ZIP has them: the first rows, then every failed row. */
  manifest: {
    id: string;
    payload: string;
    filename: string;
    status: "verified" | "failed" | "pending";
    round: number | null;
    error: string | null;
  }[];
  createdAt: string;
  finishedAt: string | null;
};
