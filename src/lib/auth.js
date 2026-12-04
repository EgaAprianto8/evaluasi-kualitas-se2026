/** WebCrypto + JOSE single-account auth utilities (Edge & Node compatible). */

import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "se2026_3206_session";

function getSecretBytes() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 16) return null;
  return new TextEncoder().encode(secret);
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text || ""));
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isAuthConfigured() {
  const hasSecret = Boolean(getSecretBytes());
  const hasPass = Boolean(process.env.AUTH_PASSWORD_HASH || process.env.AUTH_PASSWORD);
  return hasSecret && hasPass;
}

export async function verifyCredentials(username, password) {
  if (!isAuthConfigured()) {
    return { ok: false, reason: "MISSING_CONFIG" };
  }
  const expectedUser = (process.env.AUTH_USER || "bps3206").trim();
  const inputUser = String(username || "").trim();
  const userMatches = timingSafeEqualStr(inputUser.toLowerCase(), expectedUser.toLowerCase());

  const inputHash = await sha256Hex(String(password || ""));
  const configuredHash = process.env.AUTH_PASSWORD_HASH
    ? process.env.AUTH_PASSWORD_HASH.trim().toLowerCase()
    : await sha256Hex(process.env.AUTH_PASSWORD);

  const passMatches = timingSafeEqualStr(inputHash, configuredHash);
  return userMatches && passMatches
    ? { ok: true, user: expectedUser }
    : { ok: false, reason: "INVALID" };
}

export async function createSessionToken(username) {
  const key = getSecretBytes();
  if (!key) throw new Error("AUTH_SECRET belum dikonfigurasi.");
  return new SignJWT({ user: username, satker: "3206" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);
}

export async function verifySessionToken(token) {
  const key = getSecretBytes();
  if (!key || !token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return payload?.user ? payload : null;
  } catch {
    return null;
  }
}
