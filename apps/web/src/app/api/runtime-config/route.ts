import { NextResponse } from "next/server";
import { serverRuntimeConfig } from "@/lib/runtime";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(serverRuntimeConfig(), { headers: { "cache-control": "no-store" } });
}
