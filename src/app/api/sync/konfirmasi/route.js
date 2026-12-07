import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { deleteKonfirmasiDraftDb, upsertKonfirmasiDraftsBatchDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const body = await request.json().catch(() => ({}));
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json({ detail: "Daftar draft konfirmasi kosong." }, { status: 400 });
    }
    const res = await upsertKonfirmasiDraftsBatchDb({ items, actorName: body.actor_name });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan draft Konfirmasi Data ke Neon.");
  }
}

export async function DELETE(request) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const id = String(url.searchParams.get("id") || body.id || "").trim();
    if (!id) {
      return NextResponse.json({ detail: "ID draft wajib diisi." }, { status: 400 });
    }
    const res = await deleteKonfirmasiDraftDb({ id, actorName: body.actor_name });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus draft Konfirmasi Data dari Neon.");
  }
}
