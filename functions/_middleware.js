import { getCookieUser } from '../lib/auth.js';

let privateIds = null;

async function loadPrivateIds(context) {
  if (privateIds) return privateIds;
  try {
    const res = await context.env.ASSETS.fetch(new URL('/spaces-meta.json', context.request.url));
    if (!res.ok) return null;
    privateIds = new Set((await res.json()).filter((s) => !s.public).map((s) => s.id));
    return privateIds;
  } catch {
    return null;
  }
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.pathname.startsWith('/api/')) return context.next();
  const ids = await loadPrivateIds(context);
  const segment = url.pathname.split('/')[1] || '';
  const needsLogin = ids ? ids.has(segment) : true;
  if (!needsLogin) return context.next();
  if (await getCookieUser(context.request, context.env)) {
    const res = await context.next();
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', 'private, no-store');
    return out;
  }
  const next = encodeURIComponent(url.pathname + url.search);
  return new Response(null, { status: 302, headers: { Location: `${url.origin}/api/login?next=${next}`, 'Cache-Control': 'no-store' } });
}
