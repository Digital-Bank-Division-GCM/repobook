import { requireUser, json } from '../../../lib/auth.js';

export async function onRequestPatch(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  let input;
  try {
    input = await context.request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const id = context.params.id;
  const now = new Date().toISOString();
  let stmt;
  if (input.status === 'resolved') {
    stmt = context.env.DB.prepare("UPDATE threads SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?").bind(user, now, id);
  } else if (input.status === 'open') {
    stmt = context.env.DB.prepare("UPDATE threads SET status = 'open', resolved_by = NULL, resolved_at = NULL WHERE id = ?").bind(id);
  } else {
    return json({ error: 'status must be open or resolved' }, 400);
  }
  const res = await stmt.run();
  if (!res.meta.changes) return json({ error: 'not found' }, 404);
  return json({ id, status: input.status });
}
