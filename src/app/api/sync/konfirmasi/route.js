import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { deleteKonfirmasiDraftDb, upsertKonfirmasiDraftsBatchDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json({ detail: "Daftar draft konfirmasi kosong." }, { status: 400 });
    }
    const res = await upsertKonfirmasiDraftsBatchDb({
      items,
      expectedSourceHashes: body.expected_source_hashes || null,
      actorName: auth.actor,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan draft Konfirmasi Data ke database.");
  }
}

export async function DELETE(request) {
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const auth = await requireApiActor(body.actor_name);
    if (auth.error) return auth.error;

    const id = String(url.searchParams.get("id") || body.id || "").trim();
    if (!id) {
      return NextResponse.json({ detail: "ID draft wajib diisi." }, { status: 400 });
    }
    const res = await deleteKonfirmasiDraftDb({ id, actorName: auth.actor });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus draft Konfirmasi Data dari database.");
  }
}
