import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { parseEkstrimWorkbook } from "@/lib/engines/ntbEkstrimEngine";
import { deleteIpasResultFileDb, upsertIpasResultFileDb } from "@/lib/syncRepository";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let fileName = "Hasil_IPAS.xlsx";
    let sha256 = "";
    let records = [];
    let claimedActor = "";

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      fileName = String(body.file_name || "Hasil_IPAS.xlsx");
      sha256 = String(body.sha256 || "");
      records = Array.isArray(body.records) ? body.records : [];
      claimedActor = body.actor_name;
      if (!sha256) {
        sha256 = crypto.createHash("sha256").update(JSON.stringify(records)).digest("hex");
      }
    } else {
      const formData = await request.formData();
      const file = formData.get("file");
      claimedActor = formData.get("actor_name");
      if (!file || typeof file.arrayBuffer !== "function") {
        return NextResponse.json({ detail: "File Excel hasil IPAS belum disertakan." }, { status: 400 });
      }
      fileName = String(file.name || "Hasil_IPAS.xlsx");
      const fileBytes = Buffer.from(await file.arrayBuffer());
      sha256 = crypto.createHash("sha256").update(fileBytes).digest("hex");
      const parsed = await parseEkstrimWorkbook(fileBytes);
      records = parsed?.records || [];
    }

    const auth = await requireApiActor(claimedActor);
    if (auth.error) return auth.error;

    if (records.length === 0) {
      return NextResponse.json(
        {
          detail: `Tidak ditemukan baris usaha Satker 3206 (atau kolom belum cocok) pada ${fileName}.`,
        },
        { status: 400 }
      );
    }

    const saved = await upsertIpasResultFileDb({
      fileName,
      sha256,
      records,
      actorName: auth.actor,
    });

    return NextResponse.json({ ok: true, ...saved });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menyimpan file Hasil IPAS ke database.");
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
      return NextResponse.json({ detail: "Parameter id file Hasil IPAS wajib diisi." }, { status: 400 });
    }
    const saved = await deleteIpasResultFileDb(id, auth.actor);
    return NextResponse.json({ ok: true, ...saved });
  } catch (err) {
    return apiErrorResponse(err, "Gagal menghapus file Hasil IPAS dari database.");
  }
}
