import { requireUser, tokenExpiry, AUTH_COOKIE } from '../../lib/auth.js';

export async function onRequestGet(context) {
  const { error } = await requireUser(context);
  if (error) return error;
  const url = new URL(context.request.url);
  let next = url.searchParams.get('next') || '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) next = '/';
  const headers = new Headers({ Location: new URL(next, url.origin).toString(), 'Cache-Control': 'no-store' });
  const token = context.request.headers.get('Cf-Access-Jwt-Assertion');
  if (token) {
    const maxAge = Math.max(60, tokenExpiry(token) - Math.floor(Date.now() / 1000));
    headers.append('Set-Cookie', `${AUTH_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`);
  }
  return new Response(null, { status: 302, headers });
}
