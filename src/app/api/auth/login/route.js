import { NextResponse } from "next/server";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  verifyCredentials,
} from "@/lib/auth";

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { username, password } = body;

  const check = await verifyCredentials(username, password);
  if (!check.ok) {
    if (check.reason === "MISSING_CONFIG") {
      return NextResponse.json(
        {
          detail:
            "Konfigurasi AUTH_PASSWORD / AUTH_SECRET di Environment Variables server belum diisi.",
        },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { detail: "Username atau password salah." },
      { status: 401 }
    );
  }

  const isHttps =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  const token = await createSessionToken(check.user);
  const res = NextResponse.json({ ok: true, user: check.user });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
