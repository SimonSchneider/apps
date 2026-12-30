// Creating passkeys and signing in with them. The server checks the answers in
// internal/platform/passkey.
import { api, type Entitlement, type User } from "./api.ts";

export const canUsePasskeys = (): boolean => "PublicKeyCredential" in window;

/**
 * Creates a passkey on this device, for a new account or one that exists.
 *
 * @param app its name, which some devices show
 * @param unknown what to call a device that we don't know, in the list of passkeys
 */
export async function createPasskey(by: Entitlement, app: string, unknown: string): Promise<{ user: User; scope?: string; type?: string }> {
  const { challenge, site, user, known = [] } = await api.passkeyChallenge(by);
  const made = (await navigator.credentials.create({
    publicKey: {
      challenge: new TextEncoder().encode(challenge),
      rp: { id: site, name: app },
      user: { id: new TextEncoder().encode(user!.id), name: user!.email || user!.name, displayName: user!.name },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 }, // ES256
        { type: "public-key", alg: -257 }, // RS256, for Windows
      ],
      excludeCredentials: known.map((id) => ({ type: "public-key", id: decode(id) })),
      // The passkey is all it takes to sign in: it knows the user, and the
      // device makes sure that it's them.
      authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
      attestation: "none",
    },
  })) as PublicKeyCredential;
  const response = made.response as AuthenticatorAttestationResponse;
  const publicKey = response.getPublicKey();
  if (!publicKey) throw new Error("The browser doesn't say what the public key is");
  return api.addPasskey({
    id: made.id,
    clientData: encode(response.clientDataJSON),
    authenticatorData: encode(response.getAuthenticatorData()),
    publicKey: encode(publicKey),
    name: deviceName(navigator.userAgent, unknown),
  });
}

export async function signInWithPasskey(): Promise<User> {
  const { challenge, site } = await api.signInChallenge();
  const used = (await navigator.credentials.get({
    publicKey: { challenge: new TextEncoder().encode(challenge), rpId: site, userVerification: "required" },
  })) as PublicKeyCredential;
  const response = used.response as AuthenticatorAssertionResponse;
  return api.signIn({
    id: used.id,
    clientData: encode(response.clientDataJSON),
    authenticatorData: encode(response.authenticatorData),
    signature: encode(response.signature),
    user: response.userHandle ? encode(response.userHandle) : "",
  });
}

/** Why the browser didn't make or use a passkey, or undefined if it wasn't the browser. */
export function passkeyProblem(err: unknown): "cancelled" | "exists" | "unsupported" | "failed" | undefined {
  if (!(err instanceof DOMException) || err.name === "TimeoutError") return undefined;
  if (err.name === "NotAllowedError") return "cancelled";
  if (err.name === "InvalidStateError") return "exists";
  if (err.name === "NotSupportedError" || err.name === "ConstraintError") return "unsupported";
  return "failed";
}

/** What to call a device in the list of passkeys. */
export function deviceName(userAgent: string, unknown: string): string {
  const names: [RegExp, string][] = [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/CrOS/, "Chromebook"],
    [/Macintosh/, "Mac"],
    [/Windows/, "Windows"],
    [/Linux/, "Linux"],
  ];
  return names.find(([pattern]) => pattern.test(userAgent))?.[1] ?? unknown;
}

export function encode(data: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(data)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function decode(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
