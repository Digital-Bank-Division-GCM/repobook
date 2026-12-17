import { requireUser, json, clean, LIMITS } from '../../../../lib/auth.js';

export async function onRequestPost(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  let input;
  try {
    input = await context.request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const body = clean(input.body, LIMITS.body).trim();
  if (!body) return json({ error: 'body required' }, 400);
  const db = context.env.DB;
  const crId = context.params.id;
  const exists = await db.prepare('SELECT id FROM change_requests WHERE id = ?').bind(crId).first();
  if (!exists) return json({ error: 'not found' }, 404);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT INTO cr_comments (id, cr_id, body, author, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, crId, body, user, now),
    db.prepare('UPDATE change_requests SET updated_at = ? WHERE id = ?').bind(now, crId),
  ]);
  return json({ id }, 201);
}
