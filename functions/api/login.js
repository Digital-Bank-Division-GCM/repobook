import { requireUser } from '../../lib/auth.js';

export async function onRequestGet(context) {
  const { error } = await requireUser(context);
  if (error) return error;
  const url = new URL(context.request.url);
  let next = url.searchParams.get('next') || '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) next = '/';
  return Response.redirect(new URL(next, url.origin).toString(), 302);
}
