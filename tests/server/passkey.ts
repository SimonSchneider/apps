import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";

type KeyPair = { publicKey: KeyObject; privateKey: KeyObject };

export const es256 = (): KeyPair => generateKeyPairSync("ec", { namedCurve: "P-256" });
export const rs256 = (): KeyPair => generateKeyPairSync("rsa", { modulusLength: 2048 });

const sha256 = (data: Buffer | string): Buffer => createHash("sha256").update(data).digest();

/** What the web app sends about a new passkey. The bytes are base64url. */
export interface Created {
  id: string;
  clientData: string;
  authenticatorData: string;
  publicKey: string;
}

/** What it sends to sign in with one. */
export interface Used {
  id: string;
  clientData: string;
  authenticatorData: string;
  signature: string;
  user: string;
}

/** A device with one passkey. Tests change its fields to have it cheat. */
export class Device {
  id = randomBytes(26);
  user = "";
  /** Someone is there (1), and the device checked who (4). */
  flags = 1 | 4;
  crossOrigin = false;
  /** Where the browser says it is, and the site that the device thinks it's for. */
  origin: string;
  site: string;
  keys: KeyPair;

  constructor(url: string, keys = es256()) {
    this.origin = url;
    this.site = new URL(url).hostname;
    this.keys = keys;
  }

  #clientData(type: string, challenge: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge: Buffer.from(challenge).toString("base64url"), origin: this.origin, crossOrigin: this.crossOrigin }));
  }

  #header(flags: number): Buffer {
    return Buffer.concat([sha256(this.site), Buffer.from([flags, 0, 0, 0, 0])]);
  }

  /** Answers a challenge for a new passkey. */
  create(challenge: string): Created {
    const length = Buffer.alloc(2);
    length.writeUInt16BE(this.id.length);
    return {
      id: this.id.toString("base64url"),
      clientData: this.#clientData("webauthn.create", challenge).toString("base64url"),
      authenticatorData: Buffer.concat([this.#header(this.flags | 64), Buffer.alloc(16), length, this.id]).toString("base64url"),
      publicKey: this.keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url"),
    };
  }

  /** Answers a challenge for signing in. */
  use(challenge: string): Used {
    const client = this.#clientData("webauthn.get", challenge);
    const data = this.#header(this.flags);
    return {
      id: this.id.toString("base64url"),
      clientData: client.toString("base64url"),
      authenticatorData: data.toString("base64url"),
      signature: createSign("sha256").update(Buffer.concat([data, sha256(client)])).sign(this.keys.privateKey, "base64url"),
      user: Buffer.from(this.user).toString("base64url"),
    };
  }
}
