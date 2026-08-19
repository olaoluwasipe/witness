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

export async function presignGet(key: string, expiresIn = 3600) {
  const command = new GetObjectCommand({ Bucket: s3Bucket(), Key: key });
  return getSignedUrl(createS3(), command, { expiresIn });
}

export function publicObjectUrl(key: string) {
  const endpoint = (process.env.S3_ENDPOINT ?? "http://localhost:9031").replace(/\/$/, "");
  const bucket = s3Bucket();
  return `${endpoint}/${bucket}/${key}`;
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
