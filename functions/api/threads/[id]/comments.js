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
  const id = context.params.id;
  const thread = await context.env.DB.prepare('SELECT id FROM threads WHERE id = ?').bind(id).first();
  if (!thread) return json({ error: 'not found' }, 404);
  const commentId = crypto.randomUUID();
  await context.env.DB.prepare('INSERT INTO comments (id, thread_id, body, author, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(commentId, id, body, user, new Date().toISOString())
    .run();
  return json({ id: commentId }, 201);
}
