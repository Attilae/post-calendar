// Single-owner authentication for the Vercel deployment.
// Browser: password login → signed, HttpOnly session cookie.
// MCP clients: `Authorization: Bearer <MCP_TOKEN>`.

const encoder = new TextEncoder();
export const COOKIE = 'qs_session';
const MAX_AGE = 60 * 60 * 24 * 30;

const b64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64url = (s: string) =>
  Uint8Array.from(
    atob(
      s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4),
    ),
    (c) => c.charCodeAt(0),
  );

const keys = new Map<string, Promise<CryptoKey>>();
function key(secret: string) {
  let k = keys.get(secret);
  if (!k) {
    k = crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify'],
    );
    keys.set(secret, k);
  }
  return k;
}
const sign = async (secret: string, message: string) =>
  crypto.subtle.sign('HMAC', await key(secret), encoder.encode(message));

// Constant-time comparison of two secrets of any length: compare their MACs.
export async function secretsMatch(
  secret: string,
  given: string,
  expected: string,
) {
  const [a, b] = await Promise.all([
    sign(secret, 'cmp:' + given),
    sign(secret, 'cmp:' + expected),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function sessionCookie(secret: string, secure: boolean) {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
  const token = `${expires}.${b64url(await sign(secret, 'session:' + expires))}`;
  return `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
export const clearCookie = (secure: boolean) =>
  `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;

export async function hasSession(request: Request, secret: string) {
  const cookie = request.headers.get('cookie') ?? '';
  const token = cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(COOKIE + '='))
    ?.slice(COOKIE.length + 1);
  const match = token?.match(/^(\d+)\.([A-Za-z0-9_-]+)$/);
  if (!match || Number(match[1]) < Date.now() / 1000) return false;
  try {
    return await crypto.subtle.verify(
      'HMAC',
      await key(secret),
      fromB64url(match[2]),
      encoder.encode('session:' + match[1]),
    );
  } catch {
    return false;
  }
}

export async function hasBearer(
  request: Request,
  secret: string,
  token: string,
) {
  const given = request.headers
    .get('authorization')
    ?.match(/^Bearer\s+(.+)$/i)?.[1];
  return !!given && (await secretsMatch(secret, given.trim(), token));
}
