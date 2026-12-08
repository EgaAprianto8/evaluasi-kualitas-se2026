import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { upsertEkstrimDecisionDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const rowKey = String(body.row_key || "").trim();
    if (!rowKey) {
      return NextResponse.json({ detail: "row_key wajib diisi." }, { status: 400 });
    }
    const res = await upsertEkstrimDecisionDb({
      rowKey,
      payload: body.payload || {},
      expectedSourceHashes: body.expected_source_hashes || null,
      actorName: auth.actor,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan keputusan data ekstrim ke database.");
  }
}
