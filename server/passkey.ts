// Checks what browsers answer when people create a passkey or sign in with one
// (the WebAuthn standard).
//
// It leaves out attestation, which says what make of device a passkey is on:
// anyone may use any device here. It also leaves out signature counters, as
// passkeys that sync between devices don't have them.
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { isIP } from "node:net";
import { Refusal } from "./errors.ts";
import type { Body } from "./http.ts";
import { fromBase64, sameSecret, sha256, toBase64 } from "./secrets.ts";

/** An answer that proves nothing. The reason is only for the log. */
export class BadPasskey extends Refusal {
  readonly reason: string;

  constructor(reason: string) {
    super(422, "invalid passkey");
    this.reason = reason;
  }
}

/** The website that passkeys are for. They never work on another. */
export interface Site {
  /** Its host name. */
  id: string;
  /** As browsers write it, such as "https://app.example.com". */
  origin: string;
}

/** Throws for addresses where browsers don't do passkeys. */
export function siteOf({ hostname, protocol, origin }: URL): Site {
  if (isIP(hostname.replace(/^\[|\]$/g, ""))) throw new Error("passkeys need a host name, not an IP address");
  if (protocol !== "https:" && hostname !== "localhost") throw new Error("passkeys need https");
  return { id: hostname, origin };
}

/** What a browser sends about a passkey. All but the last two come with every answer. */
export interface Answer {
  id: Buffer;
  clientData: Buffer;
  authenticatorData: Buffer;
  /** Of a new passkey, as SubjectPublicKeyInfo. */
  publicKey: Buffer;
  signature: Buffer;
  /** The id of the user that the passkey was made for. */
  user: Buffer;
}

export function readAnswer(body: Body): Answer {
  const read = (name: string) => {
    const bytes = fromBase64(body[name] ?? "");
    if (!bytes) throw new Refusal(400, `invalid request: ${name} isn't base64url`);
    return bytes;
  };
  return { id: read("id"), clientData: read("clientData"), authenticatorData: read("authenticatorData"), publicKey: read("publicKey"), signature: read("signature"), user: read("user") };
}

function readClientData(answer: Answer): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(answer.clientData.toString());
    if (typeof data === "object" && data !== null) return data as Record<string, unknown>;
  } catch {
    // It proves nothing.
  }
  return {};
}

/**
 * Which challenge the browser claims to answer, or "". Whoever asks makes sure
 * that it's one of ours, and is only answered once.
 */
export const challengeIn = (answer: Answer): string => fromBase64(readClientData(answer)["challenge"])?.toString() ?? "";

// After the hash of the site's id come the flags, a counter, and for a new
// passkey the make of the device, the length of the id, and the id.
const HEADER = 32 + 1 + 4;
const NEW_ID = HEADER + 16 + 2;

const PRESENT = 1 << 0; // someone touched the device
const VERIFIED = 1 << 2; // and proved to be its user, by face, finger or code
const CREATED = 1 << 6; // the data holds a new passkey

/**
 * Checks a new passkey. The public key comes from the browser separately from
 * the signed parts. That's as good as reading it from them: without attestation
 * nothing vouches for either, and people who send a wrong one only lock
 * themselves out.
 */
export function checkNew(site: Site, challenge: string, answer: Answer): void {
  check(site, "webauthn.create", challenge, answer);
  const { id, authenticatorData: data, publicKey } = answer;
  if (id.length < 16 || id.length > 1023) throw new BadPasskey(`an id of ${id.length} bytes`);
  if (!(data[32]! & CREATED) || data.length < NEW_ID) throw new BadPasskey("no new passkey");
  if (!data.subarray(NEW_ID, NEW_ID + data.readUInt16BE(NEW_ID - 2)).equals(id)) throw new BadPasskey("another id");
  readKey(publicKey);
}

/** Checks that whoever is signing in has the passkey with this public key. */
export function checkUsed(site: Site, challenge: string, publicKey: Uint8Array, answer: Answer): void {
  check(site, "webauthn.get", challenge, answer);
  const signed = Buffer.concat([answer.authenticatorData, sha256(answer.clientData)]);
  let ok = false;
  try {
    ok = verify("sha256", signed, readKey(publicKey), answer.signature);
  } catch (err) {
    if (err instanceof BadPasskey) throw err;
    // Some make this an error if the signature isn't even one.
  }
  if (!ok) throw new BadPasskey("wrong signature");
}

function check(site: Site, type: string, challenge: string, answer: Answer): void {
  const client = readClientData(answer);
  const data = answer.authenticatorData;
  const refuse = (why: string) => {
    throw new BadPasskey(why);
  };
  if (client["type"] !== type) refuse(`it's for ${client["type"]}`);
  if (!challenge || typeof client["challenge"] !== "string" || !sameSecret(client["challenge"], toBase64(challenge))) refuse("another challenge");
  if (client["origin"] !== site.origin || (client["crossOrigin"] ?? false) !== false) refuse(`it was made on ${client["origin"]}`);
  if (data.length < HEADER || !data.subarray(0, 32).equals(sha256(site.id))) refuse("it's for another site");
  if (!(data[32]! & PRESENT) || !(data[32]! & VERIFIED)) refuse("the device didn't check who is using it");
}

/** Reads the kinds of keys that the web app asks for: ES256, and RS256 for Windows. */
function readKey(der: Uint8Array): KeyObject {
  let key: KeyObject;
  try {
    key = createPublicKey({ key: Buffer.from(der), format: "der", type: "spki" });
  } catch {
    throw new BadPasskey("not a key");
  }
  const { namedCurve, modulusLength = 0 } = key.asymmetricKeyDetails ?? {};
  const known = key.asymmetricKeyType === "ec" ? namedCurve === "prime256v1" : key.asymmetricKeyType === "rsa" && modulusLength >= 2048 && modulusLength <= 4096;
  if (!known) throw new BadPasskey("an unknown kind of key");
  return key;
}
