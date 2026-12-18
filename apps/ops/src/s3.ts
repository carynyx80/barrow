import { S3Client, ListObjectsV2Command, DeleteObjectsCommand, PutObjectCommand, type _Object } from "@aws-sdk/client-s3";
import { createReadStream, statSync } from "node:fs";
import { env } from "./env";

export function s3Configured() {
  const s = env.s3;
  return !!(s.endpoint && s.bucket && s.accessKeyId && s.secretAccessKey);
}

export function client() {
  const s = env.s3;
  return new S3Client({
    endpoint: s.endpoint,
    region: s.region,
    forcePathStyle: s.pathStyle,
    // Plain uploads (no aws-chunked trailer framing): the object is byte-for-byte the pg_dump archive on any S3 store.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: s.accessKeyId!, secretAccessKey: s.secretAccessKey! },
  });
}

export async function listBackups(c: S3Client): Promise<_Object[]> {
  const out: _Object[] = [];
  let token: string | undefined;
  do {
    const r = await c.send(new ListObjectsV2Command({ Bucket: env.s3.bucket, Prefix: env.backupPrefix, ContinuationToken: token }));
    out.push(...(r.Contents ?? []));
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return out.filter((o) => o.Key && o.Key.endsWith(".dump")).sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0));
}

export async function upload(c: S3Client, key: string, file: string) {
  const size = statSync(file).size;
  await c.send(new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: createReadStream(file), ContentLength: size, ContentType: "application/octet-stream" }));
  return size;
}

/** Objects older than retainDays, always keeping the newest keepMin. Pure: unit-tested. */
export function expired(objs: _Object[], now: number, retainDays: number, keepMin: number): _Object[] {
  const sorted = [...objs].sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0));
  const cutoff = now - retainDays * 86_400_000;
  return sorted.slice(keepMin).filter((o) => (o.LastModified?.getTime() ?? now) < cutoff);
}

export async function remove(c: S3Client, objs: _Object[]) {
  if (objs.length === 0) return;
  await c.send(new DeleteObjectsCommand({ Bucket: env.s3.bucket, Delete: { Objects: objs.map((o) => ({ Key: o.Key! })) } }));
}
