const encoder = new TextEncoder();

export const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Thrown when SESSION_SECRET is missing or malformed. */
export class SecretError extends Error {}

async function key(secret: string) {
  if (!/^[0-9a-f]{64}$/i.test(secret)) throw new SecretError('SESSION_SECRET must be 64 hex characters.');
  const bytes = Uint8Array.from(secret.match(/../g)!, (x) => parseInt(x, 16));
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** AES-GCM encrypts a JSON value. `context` binds the token to one use, so a session can't pass as AI settings. */
export async function sealJson(value: unknown, secret: string, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const content = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, await key(secret), encoder.encode(JSON.stringify(value)));
  return `${b64(iv)}.${b64(new Uint8Array(content))}`;
}

/** Decrypts a sealed value. Throws on any tampering, a different secret or a different context. */
export async function openJson(token: string, secret: string, context: string): Promise<any> {
  const k = await key(secret);
  const [iv, payload] = token.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: encoder.encode(context) }, k, unb64(payload));
  return JSON.parse(new TextDecoder().decode(plain));
}

export async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reads one cookie from a request. */
export function readCookie(req: Request, name: string) {
  return req.headers
    .get('cookie')
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
