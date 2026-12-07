import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiActor } from "@/lib/apiUtils";
import { parseKbliWorkbook } from "@/lib/engines/kbliEngine";
import { parseNtbWorkbook, parseEkstrimWorkbook } from "@/lib/engines/ntbEkstrimEngine";
import { parseKonfirmasiWorkbook } from "@/lib/engines/konfirmasiEngine";
import { parseIpasWorkbook } from "@/lib/engines/ipasEngine";
import { parseDashboardWorkbook } from "@/lib/engines/dashboardEngine";
import { upsertSourceFile } from "@/lib/syncRepository";
import { isValidSlot } from "@/lib/syncState";

export const dynamic = "force-dynamic";

async function parseBySlot(slot, buf, fileName) {
  if (slot === "kbli") return parseKbliWorkbook(buf);
  if (slot === "ntb") return parseNtbWorkbook(buf);
  if (slot === "ekstrim") return parseEkstrimWorkbook(buf);
  if (slot === "konfirmasi") return parseKonfirmasiWorkbook(buf);
  if (slot === "ipas") return parseIpasWorkbook(buf);
  if (slot === "dashboard") return parseDashboardWorkbook(buf, fileName);
  throw new Error("Slot file tidak dikenal.");
}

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
    const fileBytes = Buffer.from(await file.arrayBuffer());
    const sha256 = crypto.createHash("sha256").update(fileBytes).digest("hex");
    const parsed = await parseBySlot(slot, fileBytes, fileName);

    const saved = await upsertSourceFile({
      slot,
      fileName,
      fileLastModified: fileLastModified ?? file.lastModified ?? null,
      fileBytes,
      sha256,
      parsed,
      actorName: auth.actor,
    });

    const lightweightSlots = new Set(["ekstrim", "konfirmasi", "ipas", "dashboard"]);
    return NextResponse.json({
      ok: true,
      slot,
      file_name: fileName,
      file_sha256: sha256,
      ...(lightweightSlots.has(slot) ? { parsed } : {}),
      ...saved,
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal mengunggah & memproses file Excel ke database.");
  }
}
