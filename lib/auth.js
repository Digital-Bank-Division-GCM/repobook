const certCache = new Map();

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodePart(s) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

async function getKeys(teamDomain) {
  const cached = certCache.get(teamDomain);
  if (cached && cached.expires > Date.now()) return cached.keys;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('certs');
  const { keys } = await res.json();
  certCache.set(teamDomain, { keys, expires: Date.now() + 3600 * 1000 });
  return keys;
}

async function verifyAccessJwt(token, teamDomain, aud) {
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  const header = decodePart(h);
  const payload = decodePart(p);
  const keys = await getKeys(teamDomain);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return null;
  if (payload.iss !== `https://${teamDomain}`) return null;
  if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
  return payload.email || null;
}

function isLocal(request) {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1';
}

export const AUTH_COOKIE = 'rb_auth';

function cookieValue(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

export function tokenExpiry(token) {
  try {
    return decodePart(token.split('.')[1]).exp || 0;
  } catch {
    return 0;
  }
}

export async function getCookieUser(request, env) {
  if (!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD)) return isLocal(request) ? 'dev@local' : null;
  const token = cookieValue(request, AUTH_COOKIE);
  if (!token) return null;
  try {
    return await verifyAccessJwt(token, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
  } catch {
    return null;
  }
}

export async function getUser(request, env) {
  if (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD) {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) return null;
    try {
      return await verifyAccessJwt(token, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
    } catch {
      return null;
    }
  }
  if (isLocal(request)) return request.headers.get('X-Dev-User') || 'dev@local';
  return null;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function requireUser(context) {
  const user = await getUser(context.request, context.env);
  if (!user) return { error: json({ error: 'unauthorized' }, 401) };
  return { user };
}

export const LIMITS = { body: 4000, quote: 1000, context: 200, page: 300, title: 200, description: 4000, edits: 200000, editCount: 500 };

export function isEditor(user, env) {
  const list = (env.EDITORS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return !list.length || list.includes(String(user).toLowerCase());
}

export async function sha16(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function cleanEdits(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  let size = 0;
  let count = 0;
  for (const [k, v] of Object.entries(value)) {
    if (!/^\d{1,5}$/.test(k) || typeof v !== 'string') return null;
    size += v.length;
    count += 1;
    out[String(Number(k))] = v;
  }
  if (count > LIMITS.editCount || size > LIMITS.edits) return null;
  return out;
}

export function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.slice(0, max);
}

export function validPage(page) {
  return typeof page === 'string' && page.length > 0 && page.length <= LIMITS.page && /^[A-Za-z0-9_./\-]+$/.test(page) && !page.includes('..');
}
