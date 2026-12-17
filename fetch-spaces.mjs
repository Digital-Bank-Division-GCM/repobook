import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(process.env.CONTENT_ROOT || 'content');
const config = JSON.parse(fs.readFileSync('spaces.json', 'utf8'));
const owner = config.owner;
const tokenEnv = config.tokens || {};
const RESERVED = new Set(['assets', 'api', 'src-md', 'comments', 'index']);

const tokenFor = (who) => process.env[tokenEnv[who]] || process.env.CONTENT_TOKEN || '';
const allTokens = [...new Set([process.env.CONTENT_TOKEN, ...Object.values(tokenEnv).map((k) => process.env[k])].filter(Boolean))];
const hide = (text) => allTokens.reduce((t, secret) => t.split(secret).join('***'), String(text));

async function gh(url, who) {
  const token = tokenFor(who);
  const res = await fetch(`https://api.github.com${url}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'repobook-ci',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function discover(who) {
  const info = await gh(`/users/${who}`, who);
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const url =
      info.type === 'Organization'
        ? `/orgs/${who}/repos?type=all&per_page=100&page=${page}`
        : `/user/repos?per_page=100&page=${page}&affiliation=owner`;
    const batch = await gh(url, who);
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.filter((r) => r.owner?.login?.toLowerCase() === who.toLowerCase());
}

async function looksLikeDocs(repo) {
  try {
    const list = await gh(`/repos/${repo.full_name}/contents?ref=${encodeURIComponent(repo.default_branch)}`, repo.owner.login);
    return list.some((f) => (f.type === 'file' && f.name === 'SUMMARY.md') || (f.type === 'dir' && f.name === 'docs'));
  } catch {
    return false;
  }
}

async function resolveSpaces() {
  const skip = new Set((config.skip || []).map((s) => s.toLowerCase()));
  const configured = (config.spaces || []).map((s) => ({ ...s, owner: s.owner || owner }));
  const listed = new Set(configured.map((s) => `${s.owner}/${s.repo}`.toLowerCase()));
  const discoverOwners = Array.isArray(config.discover) ? config.discover : config.discover ? [owner] : [];
  let repos = [];
  for (const who of discoverOwners) {
    if (!tokenFor(who)) continue;
    try {
      const found = await discover(who);
      repos.push(...found);
      console.log(`discovered ${found.length} repos in ${who}: ${found.map((r) => r.name).join(', ')}`);
    } catch (e) {
      console.log(`::warning::repo discovery in ${who} failed (${e.message})`);
    }
  }
  const meta = new Map(repos.map((r) => [r.full_name.toLowerCase(), r]));
  const spaces = [];
  for (const s of configured) {
    const r = meta.get(`${s.owner}/${s.repo}`.toLowerCase());
    spaces.push({ ...s, id: s.id || slug(s.repo), ref: s.ref || r?.default_branch || 'main', description: s.description ?? r?.description ?? '' });
  }
  for (const r of repos) {
    if (listed.has(r.full_name.toLowerCase()) || skip.has(r.name.toLowerCase()) || r.archived || r.fork) continue;
    if (!(await looksLikeDocs(r))) continue;
    spaces.push({ owner: r.owner.login, repo: r.name, id: slug(r.name), title: r.name, ref: r.default_branch, description: r.description || '', public: false });
  }
  const seen = new Set();
  return spaces.filter((s) => {
    if (!s.id || RESERVED.has(s.id) || seen.has(s.id)) {
      console.log(`::warning::skip space ${s.owner}/${s.repo}: bad or duplicate id "${s.id}"`);
      return false;
    }
    seen.add(s.id);
    return true;
  });
}

async function apiStatus(s) {
  try {
    const token = tokenFor(s.owner);
    const res = await fetch(`https://api.github.com/repos/${s.owner}/${s.repo}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'repobook-ci', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const body = res.ok ? await res.json() : null;
    return `api ${res.status}${body ? ` owner=${body.owner?.login} private=${body.private} default=${body.default_branch}` : ''}`;
  } catch (e) {
    return `api error ${e.message}`;
  }
}

const spaces = await resolveSpaces();
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });

const owners = [...new Set(spaces.map((s) => s.owner))];
console.log(`tokens: ${owners.map((o) => `${o}=${tokenFor(o) ? (process.env[tokenEnv[o]] ? tokenEnv[o] : 'CONTENT_TOKEN') : 'missing'}`).join(', ')}`);
console.log(`spaces: ${spaces.map((s) => `${s.id}=${s.owner}/${s.repo}@${s.ref}`).join(', ')}`);

const fetched = [];
for (const s of spaces) {
  const token = tokenFor(s.owner);
  const auth = token ? `x-access-token:${token}@` : '';
  const url = `https://${auth}github.com/${s.owner}/${s.repo}.git`;
  try {
    execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', s.ref, url, path.join(root, s.id)], { stdio: ['ignore', 'ignore', 'pipe'] });
    fetched.push(s);
    console.log(`fetched ${s.id} (${s.owner}/${s.repo}@${s.ref})${s.public ? ' public' : ''}`);
  } catch (e) {
    const reason = hide((e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' | '));
    console.log(`::warning::could not fetch ${s.id} (${s.owner}/${s.repo}@${s.ref}): ${reason}; ${await apiStatus(s)}`);
  }
}
if (!fetched.length) process.exit(1);
fs.writeFileSync(path.join(root, 'spaces.resolved.json'), JSON.stringify({ owner, spaces: fetched }, null, 2));
