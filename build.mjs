import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Marked } from 'marked';
import { renderErds, erdSources } from './erd.mjs';

const OUT_DIR = path.resolve('dist');
const SITE_TITLE = process.env.SITE_TITLE || 'DBD Docs';
const ASSET_EXT = new Set(['.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf']);
const SKIP_FILES = new Set(['AGENTS.md', 'CLAUDE.md', 'SUMMARY.md']);

const posix = path.posix;

const ICONS = {
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  list: '<path d="M17 6H3"/><path d="M21 12H3"/><path d="M15 18H3"/>',
  left: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  right: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  review: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
};

function svg(name, cls = '') {
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSummary(text) {
  const groups = [];
  let current = { title: '', items: [] };
  groups.push(current);
  for (const line of text.split('\n')) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      current = { title: heading[1].trim(), items: [] };
      groups.push(current);
      continue;
    }
    const item = line.match(/^(\s*)[*-]\s+\[([^\]]+)\]\(([^)]+)\)/);
    if (item) {
      const depth = Math.floor(item[1].replace(/\t/g, '  ').length / 2);
      current.items.push({ title: item[2].trim(), file: posix.normalize(item[3].trim()), depth, group: current.title });
    }
  }
  return groups.filter((g) => g.items.length);
}

function listMd(dir, rel = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listMd(dir, relPath));
    else if (/\.md$/i.test(entry.name)) out.push(relPath);
  }
  return out;
}

function headingOf(dir, file) {
  const m = readText(path.join(dir, file)).match(/^#\s+(.+)$/m);
  return m ? m[1].replace(/[*_`]/g, '').trim() : '';
}

function humanize(name) {
  const s = name.replace(/^\d+[-_.\s]*/, '').replace(/[-_]+/g, ' ').trim() || name;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function readmeFirst(a, b) {
  const da = posix.dirname(a);
  const db = posix.dirname(b);
  if (da !== db) return da < db ? -1 : 1;
  const ra = /^README\.md$/i.test(posix.basename(a)) ? 0 : 1;
  const rb = /^README\.md$/i.test(posix.basename(b)) ? 0 : 1;
  if (ra !== rb) return ra - rb;
  return a < b ? -1 : a > b ? 1 : 0;
}

function autoSummary(dir, exclude) {
  const skip = new Set(exclude || []);
  const files = listMd(dir)
    .filter((f) => !skip.has(f) && !(SKIP_FILES.has(f)))
    .sort(readmeFirst);
  const base = fs.existsSync(path.join(dir, 'docs')) ? 'docs/' : '';
  const groups = new Map();
  const top = { title: '', items: [] };
  for (const f of files) {
    if (!f.includes('/')) {
      top.items.push({ title: headingOf(dir, f) || humanize(posix.basename(f, '.md')), file: f, depth: 0, group: '' });
      continue;
    }
    const inner = base && f.startsWith(base) ? f.slice(base.length) : f;
    const folder = inner.includes('/') ? inner.split('/')[0] : '';
    const key = (base && f.startsWith(base) ? base : '') + folder;
    if (!groups.has(key)) {
      const readme = folder ? `${key}/README.md` : '';
      const title = (readme && fs.existsSync(path.join(dir, readme)) && headingOf(dir, readme)) || humanize(folder || posix.basename(base));
      groups.set(key, { title, items: [] });
    }
    const g = groups.get(key);
    const sub = posix.dirname(inner).split('/').slice(1).join(' / ');
    const heading = headingOf(dir, f) || humanize(posix.basename(f, '.md'));
    const title = sub && !heading.includes(sub) ? `${sub} · ${heading}` : heading;
    g.items.push({ title, file: f, depth: 0, group: g.title });
  }
  return [top, ...groups.values()].filter((g) => g.items.length);
}

function pageUrl(key) {
  return '/' + key.replace(/(^|\/)README\.md$/i, '$1').replace(/\.md$/i, '');
}

function outPath(key) {
  return key.replace(/(^|\/)README\.md$/i, '$1index.html').replace(/\.md$/i, '.html');
}

function slugify(text) {
  return text
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function makeResolver(space, pages) {
  const blob = space.fullRepo ? `https://github.com/${space.fullRepo}/blob/${space.ref || 'main'}` : '';
  const tree = space.fullRepo ? `https://github.com/${space.fullRepo}/tree/${space.ref || 'main'}` : '';
  return function resolve(href, fromFile) {
    if (!href || /^(https?:|mailto:|tel:|#)/i.test(href)) return href;
    const [rawPath, hash] = href.split('#');
    const suffix = hash ? '#' + hash : '';
    let target;
    try {
      target = posix.normalize(posix.join(posix.dirname(fromFile), decodeURI(rawPath))).replace(/^\.\//, '');
    } catch {
      return null;
    }
    target = target.replace(/\/$/, '');
    if (target.startsWith('..')) return null;
    if (/\.md$/i.test(target)) {
      if (pages.has(target)) return pageUrl(`${space.id}/${target}`) + suffix;
      return blob ? `${blob}/${target}${suffix}` : null;
    }
    const abs = path.join(space.dir, target);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      const readme = target ? posix.join(target, 'README.md') : 'README.md';
      if (pages.has(readme)) return pageUrl(`${space.id}/${readme}`) + suffix;
      return tree ? `${tree}/${target}` : null;
    }
    return `/${space.id}/${target}${suffix}`;
  };
}

function renderPage(space, file, resolve) {
  const slugs = new Map();
  let hasMermaid = false;
  const toc = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const base = slugify(text) || 'section';
        const n = slugs.get(base) || 0;
        slugs.set(base, n + 1);
        const id = n ? `${base}-${n}` : base;
        if (depth === 2 || depth === 3) toc.push({ id, text: stripTags(text), depth });
        return `<h${depth} id="${escapeHtml(id)}">${text}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const target = resolve(href, file);
        if (target === null) return `<span class="dead-link">${text}</span>`;
        const external = /^https?:/i.test(target);
        const t = title ? ` title="${escapeHtml(title)}"` : '';
        return `<a href="${escapeHtml(target)}"${t}${external ? ' target="_blank" rel="noopener" class="ext"' : ''}>${text}</a>`;
      },
      image({ href, title, text }) {
        const src = resolve(href, file) || href;
        const t = title ? ` title="${escapeHtml(title)}"` : '';
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(text)}"${t} loading="lazy">`;
      },
      code({ text, lang }) {
        if (lang === 'mermaid') {
          hasMermaid = true;
          return `<pre class="mermaid">${escapeHtml(text)}</pre>\n`;
        }
        return `<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ''}>${escapeHtml(text)}</code></pre>\n`;
      },
    },
  });
  const src = readText(path.join(space.dir, file));
  const tokens = marked.lexer(src);
  const editable = tokens.map((t) => t.raw).join('') === src;
  const html = tokens
    .map((t, i) => {
      if (t.type === 'space') return '';
      const one = [t];
      one.links = tokens.links;
      const inner = marked.parser(one);
      if (!editable || !inner.trim()) return inner;
      return `<div class="mdb" data-b="${i}">${inner}</div>\n`;
    })
    .join('');
  const hash = crypto.createHash('sha256').update(src, 'utf8').digest('hex').slice(0, 16);
  return { html, hasMermaid, toc, src, editable, hash };
}

function navTree(items) {
  const roots = [];
  const stack = [];
  for (const it of items) {
    const node = { ...it, children: [] };
    while (stack.length && stack[stack.length - 1].depth >= it.depth) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

function containsFile(node, file) {
  return node.file === file || node.children.some((c) => containsFile(c, file));
}

function navNodes(space, nodes, activeFile) {
  return nodes
    .map((n) => {
      const href = pageUrl(`${space.id}/${n.file}`);
      const active = n.file === activeFile ? ' class="active" aria-current="page"' : '';
      if (!n.children.length) return `<li><a${active} href="${href}">${escapeHtml(n.title)}</a></li>`;
      const open = containsFile(n, activeFile) ? ' open' : '';
      return `<li class="has-children${open}"><div class="nav-row"><a${active} href="${href}">${escapeHtml(n.title)}</a><button class="chev" type="button" aria-label="Нээх, хаах">${svg('chevron')}</button></div><ul>${navNodes(space, n.children, activeFile)}</ul></li>`;
    })
    .join('');
}

function navHtml(space, groups, activeFile) {
  return groups
    .map((g) => {
      const title = g.title ? `<div class="nav-title">${escapeHtml(g.title)}</div>` : '';
      return `<div class="nav-group">${title}<ul>${navNodes(space, navTree(g.items), activeFile)}</ul></div>`;
    })
    .join('');
}

function spacesNav(spaces) {
  return `<div class="nav-group"><div class="nav-title">Space</div><ul>${spaces
    .map((s) => `<li><a href="${s.home}">${escapeHtml(s.title)}</a></li>`)
    .join('')}</ul></div>`;
}

function railHtml(toc) {
  if (!toc.length) return '';
  const items = toc.map((t) => `<li class="d${t.depth}"><a href="#${escapeHtml(t.id)}" data-id="${escapeHtml(t.id)}">${escapeHtml(t.text)}</a></li>`).join('');
  return `<div class="rail-title">${svg('list')}<span>Энэ хуудсанд</span></div><ul class="rail-toc">${items}</ul>`;
}

function pagerHtml(space, prev, next) {
  const card = (it, dir) =>
    it
      ? `<a class="pager-card ${dir}" href="${pageUrl(`${space.id}/${it.file}`)}">${dir === 'prev' ? svg('left') : ''}<span class="pager-text"><span class="pager-dir">${dir === 'prev' ? 'Өмнөх' : 'Дараах'}</span><span class="pager-title">${escapeHtml(it.title)}</span></span>${dir === 'next' ? svg('right') : ''}</a>`
      : '<span></span>';
  return `<nav class="pager">${card(prev, 'prev')}${card(next, 'next')}</nav>`;
}

function switcherHtml(current, spaces) {
  const items = spaces
    .map((s) => `<a class="menu-item${current && s.id === current.id ? ' checked' : ''}" href="${s.home}" role="menuitem">${svg('book')}<span>${escapeHtml(s.title)}</span></a>`)
    .join('');
  return `<div class="space-switch"><button class="space" type="button" aria-haspopup="menu">${svg('book')}<span>${escapeHtml(current ? current.title : SITE_TITLE)}</span>${svg('chevronDown', 'caret')}</button><div class="menu space-menu" role="menu" hidden>${items}<a class="menu-item" href="/" role="menuitem">${svg('list')}<span>Бүх space</span></a></div></div>`;
}

const boot =
  "(function(){var d=document.documentElement,t='light',p='1';try{t=localStorage.getItem('rb-theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');p=localStorage.getItem('rb-panel')||'1'}catch(e){}d.setAttribute('data-theme',t==='dark'?'dark':'light');if(p==='0'||innerWidth<1100)d.classList.add('panel-closed')})();";

function layout({ title, group, nav, body, page, mermaid, rail, pager, hash = '', editable = false, space = null, spaces }) {
  const mermaidScript = mermaid
    ? '<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.esm.min.mjs";mermaid.initialize({startOnLoad:true,securityLevel:"strict",theme:document.documentElement.dataset.theme==="dark"?"dark":"neutral"});</script>'
    : '';
  return `<!doctype html>
<html lang="mn" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<title>${escapeHtml(title)} · ${escapeHtml(space ? space.title : SITE_TITLE)}</title>
<script>${boot}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="/assets/app.css">
<link rel="stylesheet" href="/assets/cr.css">
</head>
<body data-page="${escapeHtml(page)}" data-space="${space ? space.id : ''}" data-spaces="${spaces.map((s) => s.id).join(',')}" data-src-hash="${hash}" data-editable="${editable ? '1' : '0'}">
<div class="app">
<header class="topbar">
<button class="icon-btn nav-toggle" type="button" aria-label="Цэс">${svg('menu')}</button>
${switcherHtml(space, spaces)}
<span class="chip">Review</span>
<span class="spacer"></span>
<button class="search-trigger" type="button">${svg('search')}<span class="ph">Хайх…</span><kbd>Ctrl K</kbd></button>
<button class="icon-btn theme-toggle" type="button" title="Өнгө солих" aria-label="Өнгө солих">${svg('moon', 'i-moon')}${svg('sun', 'i-sun')}</button>
<button class="icon-btn comments-toggle" type="button" title="Comments">${svg('message')}<span class="count" id="rb-count"></span></button>
<button class="tb-btn cr-toggle" type="button" title="Change requests">${svg('review')}<span class="tb-label">Change requests</span><span class="count" id="rb-cr-count"></span></button>
<button class="tb-btn primary edit-btn" type="button" title="Засах">${svg('pencil')}<span class="tb-label">Засах</span></button>
<button class="me" id="rb-me" type="button" aria-haspopup="menu"></button>
</header>
<div class="workspace">
<aside class="sidebar" aria-label="Хуудсууд">
<div class="side-tabs"><span class="side-tab active">Хуудсууд</span></div>
<label class="find">${svg('search')}<input type="search" id="rb-find" placeholder="Хуудас хайх…" autocomplete="off"></label>
<nav class="tree">${nav}</nav>
</aside>
<main class="canvas" id="rb-canvas">
<div class="canvas-inner">
<div class="page" id="rb-page">
${group ? `<div class="crumb">${escapeHtml(group)}</div>` : ''}
<article class="doc">${body}</article>
${pager || ''}
</div>
<aside class="rail">${rail || ''}</aside>
</div>
</main>
<aside class="comments-panel" id="rb-panel" aria-label="Comments"></aside>
</div>
</div>
<script type="module" src="/assets/app.js"></script>
${mermaidScript}
</body>
</html>
`;
}

function copyAssets(space, dir = space.dir, rel = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const src = path.join(dir, entry.name);
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) copyAssets(space, src, relPath);
    else if (ASSET_EXT.has(path.extname(entry.name).toLowerCase())) {
      const dest = path.join(OUT_DIR, space.id, relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
  }
}

function writeFile(rel, content) {
  const dest = path.join(OUT_DIR, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
}

function loadSpaces() {
  const root = path.resolve(process.env.CONTENT_ROOT || 'content');
  const resolvedFile = path.join(root, 'spaces.resolved.json');
  const useResolved = !process.env.SPACE_DIRS && fs.existsSync(resolvedFile);
  const raw = JSON.parse(readText(useResolved ? resolvedFile : path.resolve('spaces.json')));
  const owner = raw.owner;
  const config = (raw.spaces || []).map((s) => ({ ...s, id: s.id || s.repo.toLowerCase().replace(/[^a-z0-9-]+/g, '-'), fullRepo: `${s.owner || owner}/${s.repo}` }));
  const overrides = new Map(
    (process.env.SPACE_DIRS || '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf('=');
        return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
      })
  );
  const spaces = [];
  for (const s of config) {
    if (!/^[a-z0-9-]+$/.test(s.id) || ['assets', 'api', 'src-md', 'comments'].includes(s.id)) throw new Error(`bad space id: ${s.id}`);
    const dir = path.resolve(overrides.get(s.id) || path.join(root, s.id));
    if (!fs.existsSync(dir)) {
      console.log(`skip space ${s.id}: ${dir} not found`);
      continue;
    }
    spaces.push({ ...s, dir });
  }
  if (!spaces.length) throw new Error('no spaces to build');
  return spaces;
}

function buildSpace(space, spaces) {
  const summaryFile = path.join(space.dir, 'SUMMARY.md');
  const groups = fs.existsSync(summaryFile) ? parseSummary(readText(summaryFile)) : autoSummary(space.dir, space.exclude);
  const all = groups.flatMap((g) => g.items);
  const flat = all.filter((i) => fs.existsSync(path.join(space.dir, i.file)));
  const missing = all.filter((i) => !flat.includes(i)).map((i) => i.file);
  const pages = new Set(flat.map((i) => i.file));
  const resolve = makeResolver(space, pages);
  const index = [];
  flat.forEach((item, i) => {
    const key = `${space.id}/${item.file}`;
    const { html, hasMermaid, toc, src, editable, hash } = renderPage(space, item.file, resolve);
    if (!editable) console.log(`not editable (lexer raw mismatch): ${key}`);
    writeFile(`${space.id}/src-md/${item.file}`, src);
    writeFile(
      outPath(key),
      layout({
        title: item.title,
        group: item.group,
        nav: navHtml(space, groups, item.file),
        body: html,
        page: key,
        mermaid: hasMermaid,
        hash,
        editable,
        rail: railHtml(toc),
        pager: pagerHtml(space, flat[i - 1], flat[i + 1]),
        space,
        spaces,
      })
    );
    index.push({ u: pageUrl(key), f: key, t: item.title, g: item.group, s: space.title, h: toc.map((t) => t.text), x: stripTags(html).slice(0, 20000) });
  });
  if (!pages.has('README.md') && flat.length) writeFile(`${space.id}/index.html`, redirectPage(pageUrl(`${space.id}/${flat[0].file}`)));
  writeFile(`${space.id}/search.json`, JSON.stringify(index));
  copyAssets(space);
  if (space.erd) renderSpaceErd(space);
  console.log(`built ${space.id}: ${flat.length} pages from ${space.dir}`);
  if (missing.length) console.log(`missing in ${space.id}: ${missing.join(', ')}`);
  return flat.length;
}

function renderSpaceErd(space) {
  try {
    const norm = posix.normalize(space.erd.dir || '.');
    const dir = norm === '.' ? '' : norm.replace(/\/$/, '');
    if (dir.startsWith('..') || posix.isAbsolute(dir)) throw new Error(`bad dir ${space.erd.dir}`);
    const base = path.join(space.dir, dir);
    const layout = JSON.parse(readText(path.join(base, space.erd.layout || 'erd-layout.json')));
    const sources = {};
    for (const f of space.erd.sources || erdSources(layout)) {
      const file = path.join(base, f);
      if (fs.existsSync(file)) sources[f] = readText(file);
    }
    const files = renderErds(
      { sources, layout },
      {
        onError: (file, e) => console.log(`::warning::erd ${space.id}/${file}: ${e.message}; committed SVG kept`),
        onInfo: (file, info) => {
          for (const w of [...info.warn, ...info.issues]) console.log(`::warning::erd ${space.id}/${file}: ${w}`);
          if (info.unplaced.length) console.log(`erd ${space.id}/${file}: auto-placed ${info.unplaced.join(', ')}`);
        },
      }
    );
    for (const [file, svg] of Object.entries(files)) writeFile(dir ? `${space.id}/${dir}/${file}` : `${space.id}/${file}`, svg);
    console.log(`erd ${space.id}: rendered ${Object.keys(files).join(', ') || 'nothing'}`);
  } catch (e) {
    console.log(`::warning::erd ${space.id}: ${e.message}; committed SVGs kept`);
  }
}

function redirectPage(to) {
  return `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0; url=${escapeHtml(to)}"><link rel="canonical" href="${escapeHtml(to)}"><a href="${escapeHtml(to)}">${escapeHtml(to)}</a>`;
}

function homeBody(spaces, counts) {
  const cards = spaces
    .map(
      (s) =>
        `<a class="space-card" href="${s.home}"><span class="space-card-ic">${svg('book')}</span><span class="space-card-title">${escapeHtml(s.title)}${s.public ? '' : '<span class="space-lock">Нэвтрэлттэй</span>'}</span>${
          s.description ? `<span class="space-card-desc">${escapeHtml(s.description)}</span>` : ''
        }<span class="space-card-meta">${counts.get(s.id)} хуудас</span></a>`
    )
    .join('');
  return `<h1>${escapeHtml(SITE_TITLE)}</h1><p>Баримт бичгүүд. Блок дээр хулганаа аваачиж comment бичнэ, «Засах»-аар өөрчлөлт санал болгоно.</p><div class="space-cards">${cards}</div>`;
}

function main() {
  const spaces = loadSpaces();
  for (const s of spaces) s.home = `/${s.id}/`;
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const counts = new Map();
  for (const s of spaces) counts.set(s.id, buildSpace(s, spaces));
  writeFile('index.html', layout({ title: 'Нүүр', group: '', nav: spacesNav(spaces), body: homeBody(spaces, counts), page: '__home', mermaid: false, rail: '', pager: '', spaces }));
  writeFile(
    'comments.html',
    layout({ title: 'Бүх comment', group: '', nav: spacesNav(spaces), body: '<h1>Бүх comment</h1><div id="rb-all"></div>', page: '__all', mermaid: false, rail: '', pager: '', spaces })
  );
  const redirects = spaces.filter((s) => s.legacyRoot).map((s) => `/docs/* /${s.id}/docs/:splat 301`);
  if (redirects.length) writeFile('_redirects', redirects.join('\n') + '\n');
  writeFile(
    '404.html',
    layout({ title: 'Хуудас олдсонгүй', group: '', nav: spacesNav(spaces), body: '<h1>Хуудас олдсонгүй</h1><p>Энэ хаягаар хуудас алга. <a href="/">Нүүр хуудас</a> руу буцна уу.</p>', page: '__404', mermaid: false, rail: '', pager: '', spaces })
  );
  writeFile('spaces-meta.json', JSON.stringify(spaces.map((s) => ({ id: s.id, title: s.title, public: !!s.public }))));
  const privateIds = spaces.filter((s) => !s.public).map((s) => s.id);
  writeFile('_routes.json', JSON.stringify({ version: 1, include: ['/api/*', ...privateIds.map((id) => `/${id}/*`)], exclude: [] }));
  writeFile('robots.txt', 'User-agent: *\nDisallow: /\n');
  writeFile(
    'favicon.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1b1b1b"/><g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" transform="translate(4 4) scale(.667)"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></g></svg>'
  );
  writeFile('_headers', '/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n');
  fs.mkdirSync(path.join(OUT_DIR, 'assets'), { recursive: true });
  for (const f of fs.readdirSync('assets')) fs.copyFileSync(path.join('assets', f), path.join(OUT_DIR, 'assets', f));
  fs.copyFileSync(path.join('node_modules', 'marked', 'lib', 'marked.esm.js'), path.join(OUT_DIR, 'assets', 'marked.esm.js'));
}

main();
