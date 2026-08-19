import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { readFile } from "node:fs/promises";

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
