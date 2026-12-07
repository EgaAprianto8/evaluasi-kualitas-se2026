import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { upsertEkstrimDecisionDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const rowKey = String(body.row_key || "").trim();
    if (!rowKey) {
      return NextResponse.json({ detail: "row_key wajib diisi." }, { status: 400 });
    }
    const res = await upsertEkstrimDecisionDb({
      rowKey,
      payload: body.payload || {},
      actorName: body.actor_name,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan keputusan data ekstrim ke Neon.");
  }
}
