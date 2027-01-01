import { createHash, timingSafeEqual } from "node:crypto";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Text that nobody can guess, with 130 random bits. */
export function randomText(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => LETTERS[b % 32]).join("");
}

/** An id that nothing else has. */
export const newId = randomText;

/** Returns a secret, and the hash to store in its place. */
export function newToken(): { token: string; hash: string } {
  const token = randomText() + randomText();
  return { token, hash: hashToken(token) };
}

export const sha256 = (data: string | Uint8Array): Buffer => createHash("sha256").update(data).digest();

export const hashToken = (token: string): string => sha256(token).toString("hex");

/** Compares texts without telling by the time it takes how much of them is the same. */
export const sameSecret = (a: string, b: string): boolean => timingSafeEqual(sha256(a), sha256(b));

/** Reads base64url without padding, and nothing else. */
export function fromBase64(text: unknown): Buffer | undefined {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return undefined;
  return Buffer.from(text, "base64url");
}

export const toBase64 = (data: string | Uint8Array): string => Buffer.from(data).toString("base64url");
