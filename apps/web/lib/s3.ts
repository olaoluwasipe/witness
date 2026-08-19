import { DeleteObjectCommand, GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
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
