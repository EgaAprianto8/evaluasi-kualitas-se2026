import { NextResponse } from "next/server";
import { apiErrorResponse, requireApiSession } from "@/lib/apiUtils";
import { getSourceFileBinary } from "@/lib/syncRepository";
import { isValidSlot } from "@/lib/syncState";

export const dynamic = "force-dynamic";

export async function GET(_request, context) {
  const auth = await requireApiSession();
  if (auth.error) return auth.error;

  try {
    const { slot } = await context.params;
    if (!isValidSlot(slot)) {
      return NextResponse.json({ detail: "Slot file sumber tidak valid." }, { status: 400 });
    }
    const row = await getSourceFileBinary(slot);
    if (!row?.file_bytes) {
      return NextResponse.json(
        { detail: `File sumber '${slot}' belum tersimpan di database Neon.` },
        { status: 404 }
      );
    }

    const encodedName = encodeURIComponent(row.file_name || `${slot}.xlsx`);
    return new NextResponse(row.file_bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return apiErrorResponse(err, "Gagal mengunduh template Excel dari Neon.");
  }
}
