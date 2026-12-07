/** Shared Next.js App Router API guards for JWT auth and Neon database error formatting. */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "./auth.js";
import { isDbConfigured } from "./db.js";
import { getVerifiedTeamActorDb } from "./syncRepository.js";
import { cleanActorName, DEFAULT_ACTOR_NAME, isSameActor } from "./syncState.js";

export const ACTOR_COOKIE_NAME = "se2026_3206_actor";

export async function getRequestedActorFromCookies() {
  const jar = await cookies();
  const raw = jar.get(ACTOR_COOKIE_NAME)?.value;
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return String(raw).trim();
  }
}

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

/** Verifies session AND resolves the active team actor exclusively from the server HTTP-only cookie. */
export async function requireApiActor(claimedActor = "") {
  const auth = await requireApiSession();
  if (auth.error) return auth;

  const requestedCookie = await getRequestedActorFromCookies();
  const verifiedActor = await getVerifiedTeamActorDb(requestedCookie);
  if (!verifiedActor) {
    return {
      error: NextResponse.json(
        { detail: "Pilih atau tambahkan pemegang akun Anda terlebih dahulu sebelum mengubah data." },
        { status: 403 }
      ),
    };
  }

  const claimed = cleanActorName(claimedActor);
  if (
    claimed &&
    claimed.toLowerCase() !== DEFAULT_ACTOR_NAME.toLowerCase() &&
    !isSameActor(claimed, verifiedActor)
  ) {
    return {
      error: NextResponse.json(
        {
          detail: `Akun aktif di browser adalah "${verifiedActor}", tidak cocok dengan permintaan atas nama "${claimed}". Segarkan halaman untuk melanjutkan.`,
        },
        { status: 403 }
      ),
    };
  }

  return { session: auth.session, actor: verifiedActor };
}

export function apiErrorResponse(err, fallbackMsg = "Terjadi kesalahan pada database.") {
  const status = Number(err?.statusCode) || 500;
  const message = err?.message || fallbackMsg;
  if (status >= 500) {
    console.error("Database API error:", err);
  }
  return NextResponse.json({ detail: message }, { status });
}
