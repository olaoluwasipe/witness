import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export function createS3() {
  const endpoint = process.env.S3_ENDPOINT ?? "http://localhost:9031";
  return new S3Client({
    region: process.env.S3_REGION ?? "us-east-1",
    endpoint,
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

let presignClient: S3Client | null = null;

function browserS3() {
  // Signed URLs are opened by the browser, so sign against the host it can reach.
  if (!presignClient) {
    const endpoint = process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT ?? "http://localhost:9031";
    presignClient = new S3Client({
      region: process.env.S3_REGION ?? "us-east-1",
      endpoint,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY ?? "witness",
        secretAccessKey: process.env.S3_SECRET_KEY ?? "witnesssecret",
      },
    });
  }
  return presignClient;
}

const PRESIGN_WINDOW_MS = 60 * 60 * 1000;

/**
 * Signed GET for an artifact. The signing time is floored to the hour so the URL stays
 * identical across polls within that hour (the video does not reload every second), and
 * it stays valid for at least one hour after it is handed out.
 */
export async function presignGet(key: string) {
  const now = Date.now();
  const signingDate = new Date(now - (now % PRESIGN_WINDOW_MS));
  const command = new GetObjectCommand({ Bucket: s3Bucket(), Key: key });
  return getSignedUrl(browserS3(), command, {
    expiresIn: (2 * PRESIGN_WINDOW_MS) / 1000,
    signingDate,
  });
}

export async function deleteObject(key: string) {
  await createS3().send(
    new DeleteObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
    }),
  );
}

export async function listObjectNames(prefix: string) {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const response = await createS3().send(
      new ListObjectsV2Command({
        Bucket: s3Bucket(),
        Prefix: prefix,
        ContinuationToken: token,
      }),
    );
    for (const item of response.Contents ?? []) {
      if (item.Key) {
        keys.push(item.Key);
      }
    }
    token = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  await createS3().send(
    new PutObjectCommand({
      Bucket: s3Bucket(),
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export function safeFileName(name: string) {
  const base = name.split(/[/\\]/).pop()?.trim() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "file";
}

export function productFilePrefix(targetId: string) {
  return `targets/${targetId}/files/`;
}

/** Read an object's bytes on the server (for exports that embed images). */
export async function getObjectBytes(key: string) {
  const result = await createS3().send(new GetObjectCommand({ Bucket: s3Bucket(), Key: key }));
  const bytes = await result.Body?.transformToByteArray();
  return { bytes: Buffer.from(bytes ?? []), contentType: result.ContentType ?? "image/png" };
}

/** Stream an object, or the part of it a Range header asks for (video players seek this way). */
export async function getObjectStream(key: string, range: string | null) {
  const result = await createS3().send(
    new GetObjectCommand({ Bucket: s3Bucket(), Key: key, ...(range ? { Range: range } : {}) }),
  );
  return {
    body: result.Body?.transformToWebStream() ?? null,
    contentType: result.ContentType ?? "application/octet-stream",
    contentLength: result.ContentLength ?? null,
    contentRange: result.ContentRange ?? null,
  };
}
