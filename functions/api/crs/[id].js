import { requireUser, json, clean, cleanEdits, isEditor, LIMITS } from '../../../lib/auth.js';

const TRANSITIONS = {
  draft: { in_review: 'owner', archived: 'either' },
  in_review: { draft: 'either', merged: 'editor', archived: 'either' },
  archived: { draft: 'either' },
  merged: {},
};

async function loadCr(db, id) {
  return db.prepare('SELECT * FROM change_requests WHERE id = ?').bind(id).first();
}

export async function onRequestGet(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  const cr = await loadCr(context.env.DB, context.params.id);
  if (!cr) return json({ error: 'not found' }, 404);
  const comments = (await context.env.DB.prepare('SELECT * FROM cr_comments WHERE cr_id = ? ORDER BY created_at').bind(cr.id).all()).results;
  return json({
    cr: { ...cr, edits: JSON.parse(cr.edits || '{}'), comments },
    can: { edit: cr.created_by === user && (cr.status === 'draft' || cr.status === 'in_review'), editor: isEditor(user, context.env), owner: cr.created_by === user },
  });
}

export async function onRequestPatch(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  let input;
  try {
    input = await context.request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const db = context.env.DB;
  const cr = await loadCr(db, context.params.id);
  if (!cr) return json({ error: 'not found' }, 404);
  const owner = cr.created_by === user;
  const editor = isEditor(user, context.env);
  const now = new Date().toISOString();
  const sets = [];
  const args = [];

  if (input.status !== undefined && input.status !== cr.status) {
    const need = (TRANSITIONS[cr.status] || {})[input.status];
    if (!need) return json({ error: `${cr.status} → ${input.status} боломжгүй` }, 400);
    const allowed = need === 'owner' ? owner : need === 'editor' ? editor : owner || editor;
    if (!allowed) return json({ error: 'эрх хүрэхгүй' }, 403);
    sets.push('status = ?', 'status_by = ?', 'status_at = ?');
    args.push(input.status, user, now);
  }

  const touchesContent = input.title !== undefined || input.description !== undefined || input.edits !== undefined;
  if (touchesContent) {
    if (!owner) return json({ error: 'зөвхөн үүсгэсэн хүн засна' }, 403);
    if (cr.status !== 'draft' && cr.status !== 'in_review') return json({ error: 'хаагдсан change request' }, 400);
    if (input.title !== undefined) {
      const title = clean(input.title, LIMITS.title).trim();
      if (!title) return json({ error: 'title required' }, 400);
      sets.push('title = ?');
      args.push(title);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      args.push(clean(input.description, LIMITS.description));
    }
    if (input.edits !== undefined) {
      const edits = cleanEdits(input.edits);
      if (!edits) return json({ error: 'bad edits' }, 400);
      sets.push('edits = ?', 'change_count = ?');
      args.push(JSON.stringify(edits), Object.keys(edits).length);
    }
  }

  if (!sets.length) return json({ id: cr.id, status: cr.status });
  sets.push('updated_at = ?');
  args.push(now);
  await db.prepare(`UPDATE change_requests SET ${sets.join(', ')} WHERE id = ?`).bind(...args, cr.id).run();
  return json({ id: cr.id, status: input.status || cr.status, updated_at: now });
}
