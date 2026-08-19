import { NextResponse } from "next/server";
import { AccessError } from "@/lib/auth";

export function accessResponse(error: unknown) {
  if (error instanceof AccessError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return null;
}
