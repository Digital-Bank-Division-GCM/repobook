import { requireUser, json, clean, validPage, LIMITS } from '../../lib/auth.js';

async function loadThreads(db, page, status) {
  const where = [];
  const args = [];
  if (page) {
    where.push('page = ?');
    args.push(page);
  }
  if (status === 'open' || status === 'resolved') {
    where.push('status = ?');
    args.push(status);
  }
  const sql = `SELECT * FROM threads ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at`;
  const threads = (await db.prepare(sql).bind(...args).all()).results;
  if (!threads.length) return [];
  const ids = threads.map((t) => t.id);
  const placeholders = ids.map(() => '?').join(',');
  const comments = (
    await db.prepare(`SELECT * FROM comments WHERE thread_id IN (${placeholders}) ORDER BY created_at`).bind(...ids).all()
  ).results;
  const byThread = new Map(threads.map((t) => [t.id, { ...t, comments: [] }]));
  for (const c of comments) byThread.get(c.thread_id)?.comments.push(c);
  return [...byThread.values()];
}

export async function onRequestGet(context) {
  const { error } = await requireUser(context);
  if (error) return error;
  const url = new URL(context.request.url);
  const page = url.searchParams.get('page');
  if (page && !validPage(page)) return json({ error: 'bad page' }, 400);
  const threads = await loadThreads(context.env.DB, page, url.searchParams.get('status'));
  return json({ threads });
}

export async function onRequestPost(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  let input;
  try {
    input = await context.request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  const page = input.page;
  const quote = clean(input.quote, LIMITS.quote).trim();
  const body = clean(input.body, LIMITS.body).trim();
  if (!validPage(page) || !quote || !body) return json({ error: 'page, quote, body required' }, 400);
  const now = new Date().toISOString();
  const threadId = crypto.randomUUID();
  const commentId = crypto.randomUUID();
  const kind = ['block', 'page'].includes(input.kind) ? input.kind : 'text';
  await context.env.DB.batch([
    context.env.DB.prepare(
      'INSERT INTO threads (id, page, quote, prefix, suffix, status, created_by, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(threadId, page, quote, clean(input.prefix, LIMITS.context), clean(input.suffix, LIMITS.context), 'open', user, now, kind),
    context.env.DB.prepare('INSERT INTO comments (id, thread_id, body, author, created_at) VALUES (?, ?, ?, ?, ?)').bind(
      commentId,
      threadId,
      body,
      user,
      now
    ),
  ]);
  return json({ id: threadId }, 201);
}
