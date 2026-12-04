/** Chrome/Edge File System Access helper for read-only scanning of synced OneDrive folders. */

import { detectInputKindByFilename } from "./constants.js";

async function scanDirRecursive(dirHandle, depth = 0, maxDepth = 3, found = []) {
  if (depth > maxDepth) return found;
  for await (const [, handle] of dirHandle.entries()) {
    if (handle.kind === "file") {
      const kind = detectInputKindByFilename(handle.name);
      if (kind) {
        const file = await handle.getFile();
        found.push({ kind, file, name: file.name, lastModified: file.lastModified });
      }
    } else if (handle.kind === "directory") {
      await scanDirRecursive(handle, depth + 1, maxDepth, found);
    }
  }
  return found;
}

export function isFolderPickerSupported() {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

export async function pickNewestFilesFromFolder() {
  if (!isFolderPickerSupported()) {
    throw new Error("Browser ini belum mendukung pilih folder langsung. Gunakan Chrome/Edge atau unggah file satu per satu.");
  }
  const dirHandle = await window.showDirectoryPicker({ mode: "read" });
  const candidates = await scanDirRecursive(dirHandle, 0, 3, []);

  // Pick newest file by lastModified for each slot
  const byKind = {};
  for (const item of candidates) {
    const prev = byKind[item.kind];
    if (!prev || item.lastModified > prev.lastModified) {
      byKind[item.kind] = item;
    }
  }
  return byKind;
}
