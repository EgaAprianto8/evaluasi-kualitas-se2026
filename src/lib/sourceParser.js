/** Shared Excel workbook parser dispatcher by source slot (server-side). */

import { parseDashboardWorkbook } from "./engines/dashboardEngine.js";
import { parseIpasWorkbook } from "./engines/ipasEngine.js";
import { parseKbliWorkbook } from "./engines/kbliEngine.js";
import { parseKonfirmasiWorkbook } from "./engines/konfirmasiEngine.js";
import { parseEkstrimWorkbook, parseNtbWorkbook } from "./engines/ntbEkstrimEngine.js";

export async function parseSourceWorkbookBySlot(slot, buf, fileName) {
  if (slot === "kbli") return parseKbliWorkbook(buf);
  if (slot === "ntb") return parseNtbWorkbook(buf);
  if (slot === "ekstrim") return parseEkstrimWorkbook(buf);
  if (slot === "konfirmasi") return parseKonfirmasiWorkbook(buf);
  if (slot === "ipas") return parseIpasWorkbook(buf);
  if (slot === "dashboard") return parseDashboardWorkbook(buf, fileName);
  throw new Error(`Slot file "${slot}" tidak dikenal.`);
}
