import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { readFile, writeFile } from "node:fs/promises";

function createS3() {
  return new S3Client({
    region: process.env.S3_REGION ?? "us-east-1",
    endpoint: process.env.S3_ENDPOINT ?? "http://localhost:9031",
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY ?? "witness",
      secretAccessKey: process.env.S3_SECRET_KEY ?? "witnesssecret",
    },
  });
}

export function s3Bucket() {
  return process.env.S3_BUCKET ?? "witness";
}

export async function uploadFile(key: string, filePath: string, contentType: string) {
  const body = await readFile(filePath);
  await createS3().send(
    new PutObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export async function uploadJson(key: string, value: unknown) {
  await createS3().send(
    new PutObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
      Body: Buffer.from(JSON.stringify(value, null, 2)),
      ContentType: "application/json",
    }),
  );
}

export async function downloadJson<T = unknown>(key: string): Promise<T> {
  const response = await createS3().send(
    new GetObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
    }),
  );
  const text = await response.Body?.transformToString();
  if (!text) {
    throw new Error(`Empty object ${key}`);
  }
  return JSON.parse(text) as T;
}

export async function downloadToFile(key: string, dest: string) {
  const response = await createS3().send(
    new GetObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
    }),
  );
  const bytes = await response.Body?.transformToByteArray();
  if (!bytes) {
    throw new Error(`Empty object ${key}`);
  }
  await writeFile(dest, Buffer.from(bytes));
}

export function isMissingObject(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err.name === "NoSuchKey" ||
    err.name === "NotFound" ||
    err.Code === "NoSuchKey" ||
    err.$metadata?.httpStatusCode === 404
  );
}

export function productFileKey(targetId: string, name: string) {
  const base = name.split(/[/\\]/).pop()?.trim() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "file";
  return { key: `targets/${targetId}/files/${cleaned}`, name: cleaned };
}

/** Names of a product's test files (Settings → Files), A–Z. */
export async function listProductFiles(targetId: string) {
  const prefix = `targets/${targetId}/files/`;
  const names: string[] = [];
  let token: string | undefined;
  do {
    const page = await createS3().send(
      new ListObjectsV2Command({ Bucket: s3Bucket(), Prefix: prefix, ContinuationToken: token }),
    );
    for (const item of page.Contents ?? []) {
      if (item.Key && item.Key.length > prefix.length) names.push(item.Key.slice(prefix.length));
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return names.sort((a, b) => a.localeCompare(b));
}

/** Delete objects, up to 1000 a request. Keys that are already gone count as deleted. */
export async function deleteObjects(keys: string[]) {
  const s3 = createS3();
  for (let i = 0; i < keys.length; i += 1000) {
    const batch = keys.slice(i, i + 1000);
    const result = await s3.send(
      new DeleteObjectsCommand({
        Bucket: s3Bucket(),
        Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    const failed = (result.Errors ?? []).filter((error) => error.Code !== "NoSuchKey");
    if (failed.length > 0) {
      throw new Error(`Could not delete ${failed.length} run files (${failed[0]?.Code ?? "error"})`);
    }
  }
}
