import { requireUser, json, clean, validPage, cleanEdits, sha16, LIMITS } from '../../lib/auth.js';

const STATUSES = ['draft', 'in_review', 'merged', 'archived'];

export async function onRequestGet(context) {
  const { user, error } = await requireUser(context);
  if (error) return error;
  const url = new URL(context.request.url);
  const where = [];
  const args = [];
  const page = url.searchParams.get('page');
  if (page) {
    if (!validPage(page)) return json({ error: 'bad page' }, 400);
    where.push('c.page = ?');
    args.push(page);
  }
  const statuses = (url.searchParams.get('status') || '').split(',').filter((s) => STATUSES.includes(s));
  if (statuses.length) {
    where.push(`c.status IN (${statuses.map(() => '?').join(',')})`);
    args.push(...statuses);
  }
  if (url.searchParams.get('mine') === '1') {
    where.push('c.created_by = ?');
    args.push(user);
  }
  const sql = `SELECT c.id, c.page, c.title, c.status, c.base_hash, c.change_count, c.created_by, c.created_at, c.updated_at, c.status_by, c.status_at,
    (SELECT COUNT(*) FROM cr_comments m WHERE m.cr_id = c.id) AS comment_count
    FROM change_requests c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.updated_at DESC LIMIT 200`;
  const crs = (await context.env.DB.prepare(sql).bind(...args).all()).results;
  return json({ crs });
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
  if (!validPage(page) || !/\.md$/i.test(page)) return json({ error: 'bad page' }, 400);
  const title = clean(input.title, LIMITS.title).trim();
  if (!title) return json({ error: 'title required' }, 400);
  const edits = cleanEdits(input.edits || {});
  if (!edits) return json({ error: 'bad edits' }, 400);
  const slash = page.indexOf('/');
  if (slash < 1) return json({ error: 'bad page' }, 400);
  const res = await context.env.ASSETS.fetch(new URL(`/${page.slice(0, slash)}/src-md/${page.slice(slash + 1)}`, context.request.url));
  if (!res.ok) return json({ error: 'page source not found' }, 404);
  const base = await res.text();
  const baseHash = await sha16(base);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await context.env.DB.prepare(
    'INSERT INTO change_requests (id, page, title, description, status, base_hash, base, edits, change_count, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, page, title, clean(input.description, LIMITS.description), 'draft', baseHash, base, JSON.stringify(edits), Object.keys(edits).length, user, now, now)
    .run();
  return json({ id, base_hash: baseHash }, 201);
}
