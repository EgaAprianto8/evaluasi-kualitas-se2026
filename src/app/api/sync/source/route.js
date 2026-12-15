import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { repairKbliWorkbookBufferIfNeeded } from "@/lib/engines/kbliEngine";
import { parseSourceWorkbookBySlot } from "@/lib/sourceParser";
import { upsertSourceFile } from "@/lib/syncRepository";
import { isValidSlot } from "@/lib/syncState";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request) {
  try {
    const formData = await request.formData();
    const slot = String(formData.get("slot") || "").trim();
    const file = formData.get("file");
    const claimedActor = formData.get("actor_name");
    const fileLastModified = formData.get("file_last_modified");

    const auth = await requireApiActor(claimedActor);
    if (auth.error) return auth.error;

    if (!isValidSlot(slot)) {
      return NextResponse.json({ detail: "Slot file sumber tidak valid." }, { status: 400 });
    }
    if (!file || typeof file.arrayBuffer !== "function") {
      return NextResponse.json({ detail: "File .xlsx belum disertakan." }, { status: 400 });
    }

    const fileName = String(file.name || `${slot}.xlsx`);
    let fileBytes = Buffer.from(await file.arrayBuffer());
    let parsed = await parseSourceWorkbookBySlot(slot, fileBytes, fileName);
    const autoRepairedCount = slot === "kbli" ? Number(parsed?.summary?.repaired_uuid_count || 0) : 0;
    if (autoRepairedCount > 0) {
      const repaired = await repairKbliWorkbookBufferIfNeeded(fileBytes);
      if (repaired.repairedCount > 0) {
        fileBytes = Buffer.from(repaired.buffer);
        parsed = await parseSourceWorkbookBySlot(slot, fileBytes, fileName);
      }
    }
    const sha256 = crypto.createHash("sha256").update(fileBytes).digest("hex");

    const saved = await upsertSourceFile({
      slot,
      fileName,
      fileLastModified: fileLastModified ?? file.lastModified ?? null,
      fileBytes,
      sha256,
      parsed,
      actorName: auth.actor,
      repairedUuidCount: autoRepairedCount,
    });

    const lightweightSlots = new Set(["ekstrim", "konfirmasi", "ipas", "dashboard"]);
    return NextResponse.json({
      ok: true,
      slot,
      file_name: fileName,
      file_sha256: sha256,
      repaired_uuid_count: autoRepairedCount,
      ...(lightweightSlots.has(slot) ? { parsed } : {}),
      ...saved,
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal mengunggah & memproses file Excel ke database.");
  }
}
