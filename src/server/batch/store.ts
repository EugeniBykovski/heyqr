import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { appEnv, isConfigured } from "@/server/config";
import { deleteObject, getObject, presignDownload, putObject, putObjectStream } from "@/server/storage/s3";

/*
 * HEY-213: where a batch's files and ZIPs live. Private object storage (the paid files' bucket) in production; keys
 * are derived on the server only: batch/<user>/<job>/… A local development server without storage keeps them in the
 * system's temp folder instead, so the whole flow runs locally. A production server without storage can't run batches.
 */
export type BatchStore = {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  putStream(key: string, chunks: AsyncIterable<Uint8Array>, contentType: string, disposition: string): Promise<number>;
  /** A short-lived signed download link, or null when the store serves files itself (local development). */
  signedUrl(key: string, filename: string): Promise<string | null>;
  remove(key: string): Promise<void>;
};

const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
export const rowFileKey = (userId: string, jobId: string, rowId: string, ext: string) =>
  `batch/${safe(userId)}/${safe(jobId)}/files/${safe(rowId)}.${ext}`;
export const zipKey = (userId: string, jobId: string, round: number, name: string) =>
  `batch/${safe(userId)}/${safe(jobId)}/zip/round-${round}/${name.replace(/[^A-Za-z0-9._-]/g, "_")}`;

const s3Store: BatchStore = {
  put: (key, body, type) => putObject(key, Buffer.from(body.buffer, body.byteOffset, body.byteLength), type),
  get: getObject,
  putStream: (key, chunks, type, disposition) => putObjectStream(key, chunks, type, disposition),
  signedUrl: (key, filename) => presignDownload(key, filename),
  remove: (key) => deleteObject(key),
};

const ROOT = path.join(tmpdir(), "heyqr-batch");
const local = (key: string) => path.join(ROOT, ...key.split("/").filter((p) => p && p !== ".." && p !== "."));
const fileStore: BatchStore = {
  async put(key, body) {
    await mkdir(path.dirname(local(key)), { recursive: true });
    await writeFile(local(key), body);
  },
  get: (key) =>
    readFile(local(key)).then(
      (b) => new Uint8Array(b),
      () => null,
    ),
  async putStream(key, chunks) {
    const parts: Uint8Array[] = [];
    for await (const c of chunks) parts.push(c);
    const body = Buffer.concat(parts);
    await this.put(key, body, "application/zip");
    return body.length;
  },
  signedUrl: async () => null,
  remove: (key) => rm(local(key), { force: true }),
};

/** The batch store for this server, or null when batches can't run here (production without storage). */
export function batchStore(): BatchStore | null {
  if (isConfigured("storage")) return s3Store;
  return appEnv === "dev" ? fileStore : null;
}
