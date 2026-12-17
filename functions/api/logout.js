import { AUTH_COOKIE } from '../../lib/auth.js';

export async function onRequest() {
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': `${AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`, 'Cache-Control': 'no-store' },
  });
}
