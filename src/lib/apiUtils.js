/** Shared Next.js App Router API guards for JWT auth and Neon database error formatting. */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "./auth.js";
import { isDbConfigured } from "./db.js";

export async function requireApiSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    return {
      error: NextResponse.json({ detail: "Silakan login terlebih dahulu." }, { status: 401 }),
    };
  }
  if (!isDbConfigured()) {
    return {
      error: NextResponse.json(
        { detail: "DATABASE_URL belum dikonfigurasi pada server." },
        { status: 503 }
      ),
    };
  }
  return { session };
}

export function apiErrorResponse(err, fallbackMsg = "Terjadi kesalahan pada database Neon.") {
  const status = Number(err?.statusCode) || 500;
  const message = err?.message || fallbackMsg;
  if (status >= 500) {
    console.error("Neon API error:", err);
  }
  return NextResponse.json({ detail: message }, { status });
}
