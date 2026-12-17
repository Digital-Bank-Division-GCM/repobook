import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const token = process.env.CONTENT_TOKEN || '';
const root = path.resolve(process.env.CONTENT_ROOT || 'content');
const config = JSON.parse(fs.readFileSync('spaces.json', 'utf8'));
const owner = config.owner;
const RESERVED = new Set(['assets', 'api', 'src-md', 'comments', 'index']);

async function gh(url) {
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

async function discover() {
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await gh(`/user/repos?per_page=100&page=${page}&affiliation=owner,collaborator,organization_member`);
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  return repos.filter((r) => r.owner?.login?.toLowerCase() === owner.toLowerCase());
}

async function looksLikeDocs(repo) {
  try {
    const list = await gh(`/repos/${repo.full_name}/contents?ref=${encodeURIComponent(repo.default_branch)}`);
    return list.some((f) => (f.type === 'file' && f.name === 'SUMMARY.md') || (f.type === 'dir' && f.name === 'docs'));
  } catch {
    return false;
  }
}

async function resolveSpaces() {
  const skip = new Set((config.skip || []).map((s) => s.toLowerCase()));
  const configured = config.spaces || [];
  const byRepo = new Map(configured.map((s) => [s.repo.toLowerCase(), s]));
  let repos = [];
  if (config.discover && token) {
    try {
      repos = await discover();
      console.log(`discovered ${repos.length} repos: ${repos.map((r) => r.name).join(', ')}`);
    } catch (e) {
      console.log(`::warning::repo discovery failed (${e.message}); using spaces.json only`);
    }
  }
  const meta = new Map(repos.map((r) => [r.name.toLowerCase(), r]));
  const spaces = [];
  for (const s of configured) {
    const r = meta.get(s.repo.toLowerCase());
    spaces.push({ ...s, id: s.id || slug(s.repo), ref: s.ref || r?.default_branch || 'main', description: s.description ?? r?.description ?? '' });
  }
  for (const r of repos) {
    const key = r.name.toLowerCase();
    if (byRepo.has(key) || skip.has(key) || r.archived || r.fork) continue;
    if (!(await looksLikeDocs(r))) continue;
    spaces.push({ repo: r.name, id: slug(r.name), title: r.name, ref: r.default_branch, description: r.description || '', public: false });
  }
  const seen = new Set();
  return spaces.filter((s) => {
    if (!s.id || RESERVED.has(s.id) || seen.has(s.id)) {
      console.log(`::warning::skip space ${s.repo}: bad or duplicate id "${s.id}"`);
      return false;
    }
    seen.add(s.id);
    return true;
  });
}

const spaces = await resolveSpaces();
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root, { recursive: true });

const hide = (text) => (token ? String(text).split(token).join('***') : String(text));

async function apiStatus(repo) {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'repobook-ci', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const body = res.ok ? await res.json() : null;
    return `api ${res.status}${body ? ` owner=${body.owner?.login} private=${body.private} default=${body.default_branch}` : ''}`;
  } catch (e) {
    return `api error ${e.message}`;
  }
}

console.log(`token: ${token ? 'set' : 'missing'}; spaces: ${spaces.map((s) => `${s.id}=${s.repo}@${s.ref}`).join(', ')}`);

const fetched = [];
for (const s of spaces) {
  const auth = token ? `x-access-token:${token}@` : '';
  const url = `https://${auth}github.com/${owner}/${s.repo}.git`;
  try {
    execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', s.ref, url, path.join(root, s.id)], { stdio: ['ignore', 'ignore', 'pipe'] });
    fetched.push(s);
    console.log(`fetched ${s.id} (${owner}/${s.repo}@${s.ref})${s.public ? ' public' : ''}`);
  } catch (e) {
    const reason = hide((e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' | '));
    console.log(`::warning::could not fetch ${s.id} (${owner}/${s.repo}@${s.ref}): ${reason}; ${await apiStatus(s.repo)}`);
  }
}
if (!fetched.length) process.exit(1);
fs.writeFileSync(path.join(root, 'spaces.resolved.json'), JSON.stringify({ owner, spaces: fetched }, null, 2));
