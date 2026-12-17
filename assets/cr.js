import { Marked } from './marked.esm.js';
import { el, icon, ago, pageUrl, srcUrl, isSpecialPage, loadIndexes, shortName, avatar, api, me, textBox, emptyState, store, AuthError, login, loginBox } from './ui.js';

const STATUS = {
  draft: { label: 'Draft', icon: 'draft' },
  in_review: { label: 'In review', icon: 'review' },
  merged: { label: 'Merged', icon: 'merged' },
  archived: { label: 'Archived', icon: 'archived' },
};
const ORDER = ['draft', 'in_review', 'merged', 'archived'];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const appendAll = (node, ...kids) => node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function initCR(ctx) {
  const { MODE, PAGE, panel, article, canvas } = ctx;
  const body = document.body;
  const SRC_HASH = body.dataset.srcHash || '';
  const EDITABLE = body.dataset.editable === '1';
  const params = new URLSearchParams(location.search);

  const list = {
    status: (store.get('rb-cr-status') || 'draft,in_review').split(',').filter((s) => STATUS[s]),
    mine: store.get('rb-cr-mine') === '1',
    thisPage: store.get('rb-cr-page') === '1',
    menu: false,
  };
  const cur = { id: null, cr: null, can: null, base: '', tokens: [], edits: {}, stale: false, editing: null, save: '', saveError: '', error: '' };
  let renderSeq = 0;

  function resolveHref(href) {
    if (!href || /^(https?:|mailto:|tel:|#|\/)/i.test(href)) return href;
    const [p, hash] = href.split('#');
    const parts = PAGE.split('/').slice(0, -1);
    for (const seg of p.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg && seg !== '.') parts.push(seg);
    }
    const target = parts.join('/');
    return (/\.md$/i.test(target) ? pageUrl(target) : '/' + target) + (hash ? '#' + hash : '');
  }

  const md = new Marked({
    gfm: true,
    renderer: {
      html({ text }) {
        return esc(text);
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        return `<a href="${esc(resolveHref(href))}"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`;
      },
      image({ href, title, text }) {
        return `<img src="${esc(resolveHref(href))}" alt="${esc(text)}"${title ? ` title="${esc(title)}"` : ''} loading="lazy">`;
      },
      code({ text, lang }) {
        return `<pre><code${lang ? ` class="language-${esc(lang)}"` : ''}>${esc(text)}</code></pre>\n`;
      },
    },
  });

  const renderMd = (src) => md.parser(md.lexer(src));
  const blockNode = (i) => article.querySelector(`.mdb[data-b="${i}"]`);
  const editKeys = () => Object.keys(cur.edits).map(Number).sort((a, b) => a - b);
  const proposed = () => cur.tokens.map((t, i) => (has(cur.edits, i) ? cur.edits[i] : t.raw)).join('');
  const plain = (raw) =>
    String(raw || '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(^|\n)\s*([-+*]|\d+\.)\s+/g, '$1')
      .replace(/[#>*_`|~]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  function statusPill(s) {
    const m = STATUS[s] || STATUS.draft;
    return el('span', { class: 'status-pill st-' + s }, icon(m.icon), m.label);
  }

  function panelHead(title, extra) {
    return el(
      'div',
      { class: 'cp-head' },
      extra || null,
      el('span', { class: 'cp-title' }, title),
      el('span', { class: 'grow' }),
      el('button', { class: 'icon-btn tiny', type: 'button', title: 'Хаах', onclick: () => ctx.closePanel() }, icon('x'))
    );
  }

  let titlesPromise = null;
  function pageTitles() {
    if (!titlesPromise)
      titlesPromise = loadIndexes()
        .then((a) => new Map(a.map((p) => [p.f, p.s ? `${p.s} · ${p.t}` : p.t])))
        .catch(() => new Map());
    return titlesPromise;
  }

  async function refreshCount() {
    try {
      const { crs } = await api('/api/crs?status=draft,in_review');
      const c = document.getElementById('rb-cr-count');
      if (c) c.textContent = crs.length ? String(crs.length) : '';
    } catch {}
  }

  async function startEdit() {
    if (!EDITABLE) {
      alert('Энэ хуудсыг засварлах боломжгүй.');
      return;
    }
    try {
      const { email } = await me();
      const { crs } = await api(`/api/crs?page=${encodeURIComponent(PAGE)}&mine=1&status=draft,in_review`);
      const mine = crs.find((c) => c.base_hash === SRC_HASH && c.created_by === email);
      location.href = `${location.pathname}?edit=${mine ? mine.id : 'new'}`;
    } catch (e) {
      if (e instanceof AuthError) return login();
      alert(e.message);
    }
  }

  function renderList() {
    const seq = ++renderSeq;
    const statusLabel = list.status.length === 0 || list.status.length === ORDER.length ? 'Бүгд' : list.status.map((s) => STATUS[s].label).join(', ');
    const menu = el(
      'div',
      { class: 'menu', hidden: !list.menu },
      ORDER.map((s) =>
        el(
          'button',
          {
            class: 'menu-item' + (list.status.includes(s) ? ' checked' : ''),
            type: 'button',
            onclick: () => {
              list.status = list.status.includes(s) ? list.status.filter((x) => x !== s) : ORDER.filter((x) => x === s || list.status.includes(x));
              store.set('rb-cr-status', list.status.join(','));
              renderList();
            },
          },
          el('span', { class: 'box' }, icon('check')),
          el('span', { class: 'st-' + s }, icon(STATUS[s].icon)),
          STATUS[s].label
        )
      )
    );
    const filters = el(
      'div',
      { class: 'cr-filters' },
      el(
        'div',
        { class: 'dd' },
        el(
          'button',
          {
            class: 'chip-btn',
            type: 'button',
            onclick: () => {
              list.menu = !list.menu;
              renderList();
            },
          },
          icon('draft'),
          `Status: ${statusLabel}`,
          icon('chevronDown')
        ),
        menu
      ),
      el(
        'button',
        {
          class: 'chip-btn' + (list.mine ? ' on' : ''),
          type: 'button',
          onclick: () => {
            list.mine = !list.mine;
            store.set('rb-cr-mine', list.mine ? '1' : '0');
            renderList();
          },
        },
        'Миний'
      ),
      !isSpecialPage(PAGE)
        ? el(
            'button',
            {
              class: 'chip-btn' + (list.thisPage ? ' on' : ''),
              type: 'button',
              onclick: () => {
                list.thisPage = !list.thisPage;
                store.set('rb-cr-page', list.thisPage ? '1' : '0');
                renderList();
              },
            },
            'Энэ хуудас'
          )
        : null
    );
    const back = MODE !== 'view' ? el('button', { class: 'icon-btn tiny', type: 'button', title: 'Буцах', onclick: () => ctx.openPanel('cr') }, icon('left')) : null;
    const host = el('div', { class: 'cp-list' }, el('div', { class: 'cp-loading' }, 'Ачаалж байна…'));
    panel.replaceChildren(panelHead('Change requests', back), filters, host);
    const q = new URLSearchParams();
    if (list.status.length) q.set('status', list.status.join(','));
    if (list.mine) q.set('mine', '1');
    if (list.thisPage && !isSpecialPage(PAGE)) q.set('page', PAGE);
    Promise.all([api('/api/crs?' + q), pageTitles()])
      .then(([{ crs }, titles]) => {
        if (seq !== renderSeq) return;
        if (!crs.length) {
          host.replaceChildren(
            emptyState('Change request алга', EDITABLE ? 'Хуудсыг өөрчлөхийн тулд дээд талын «Засах» товчийг дарна уу.' : 'Шүүлтүүрт тохирох change request алга.')
          );
          return;
        }
        host.replaceChildren(
          ...crs.map((c) =>
            el(
              'a',
              { class: 'cr-item' + (c.id === cur.id ? ' current' : ''), href: `${pageUrl(c.page)}?cr=${c.id}` },
              el('span', { class: 'cr-item-ic st-' + c.status, title: STATUS[c.status]?.label }, icon(STATUS[c.status]?.icon || 'draft')),
              el(
                'span',
                { class: 'cr-item-main' },
                el('span', { class: 'cr-item-title' }, c.title),
                el('span', { class: 'cr-item-page' }, icon('file'), titles.get(c.page) || c.page),
                el(
                  'span',
                  { class: 'cr-item-meta' },
                  `${shortName(c.created_by)} · ${c.change_count} өөрчлөлт`,
                  c.comment_count ? ` · ${c.comment_count} comment` : '',
                  ` · ${ago(c.updated_at)}`
                )
              )
            )
          )
        );
      })
      .catch((e) => {
        if (seq === renderSeq)
          host.replaceChildren(
            e instanceof AuthError
              ? loginBox('Change request харахын тулд нэвтэрнэ үү', 'Баримтыг нэвтрэлтгүй уншиж болно. Засварт имэйлээр ирэх кодоор нэвтэрнэ.')
              : el('p', { class: 'error pad' }, e.message)
          );
      });
  }

  document.addEventListener('mousedown', (e) => {
    if (!list.menu || e.target.closest?.('.dd')) return;
    list.menu = false;
    if (ctx.isPanelMode('crs')) renderList();
  });

  function changeList() {
    const keys = editKeys();
    if (!keys.length) return el('p', { class: 'cr-muted' }, MODE === 'edit' ? 'Өөрчлөлт алга. Блок дээр дарж засна уу.' : 'Өөрчлөлт алга.');
    return el(
      'div',
      { class: 'cr-changes' },
      keys.map((i) => {
        const deleted = cur.edits[i] === '';
        return el(
          'button',
          {
            class: 'cr-change' + (deleted ? ' del' : ' add'),
            type: 'button',
            onclick: () => focusBlock(i),
          },
          el('span', { class: 'cr-change-kind' }, deleted ? 'Устгасан' : 'Өөрчилсөн'),
          el('span', { class: 'cr-change-text' }, plain(deleted ? cur.tokens[i]?.raw : cur.edits[i]).slice(0, 160) || '…')
        );
      })
    );
  }

  function focusBlock(i) {
    const node = blockNode(i);
    if (!node) return;
    node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    node.classList.add('mdb-flash');
    setTimeout(() => node.classList.remove('mdb-flash'), 1300);
  }

  function renderDetail() {
    if (cur.error) {
      panel.replaceChildren(panelHead('Change request'), el('p', { class: 'error pad' }, cur.error));
      return;
    }
    if (!cur.cr) {
      panel.replaceChildren(panelHead('Change request'), el('div', { class: 'cp-loading' }, 'Ачаалж байна…'));
      return;
    }
    const c = cur.cr;
    const box = el('div', { class: 'cr-detail' });
    if (MODE === 'edit') {
      const title = el('input', { class: 'cr-title-input', type: 'text', maxlength: 200, value: c.title, placeholder: 'Гарчиг' });
      title.addEventListener('input', () => {
        c.title = title.value;
        if (title.value.trim()) save();
      });
      const desc = el('textarea', { class: 'cr-desc-input', rows: 3, maxlength: 4000, placeholder: 'Юуг, яагаад өөрчилж байгаагаа товч бичнэ үү (заавал биш)' });
      desc.value = c.description || '';
      desc.addEventListener('input', () => {
        c.description = desc.value;
        save();
      });
      const submit = el('button', { class: 'btn primary', type: 'button', disabled: !editKeys().length }, c.status === 'in_review' ? 'Review харах' : 'Review-д илгээх');
      submit.addEventListener('click', submitForReview);
      appendAll(box,
        el('div', { class: 'cr-row' }, statusPill(c.status), el('span', { class: 'cr-muted' }, saveText())),
        cur.stale ? el('div', { class: 'cr-warn' }, icon('alert'), el('span', {}, 'Эх файл энэ change request үүссэнээс хойш өөрчлөгдсөн. Хуучин хувилбар дээр засаж байна.')) : null,
        el('label', { class: 'cr-label' }, 'Гарчиг'),
        title,
        el('label', { class: 'cr-label' }, 'Тайлбар'),
        desc,
        el('div', { class: 'cr-label' }, `Өөрчлөлт (${editKeys().length})`),
        changeList(),
        el('p', { class: 'cr-hint' }, 'Блок дээр дарж Markdown-оор засна. Өөрчлөлт автоматаар хадгалагдана.'),
        el(
          'div',
          { class: 'cr-actions' },
          submit,
          el('button', { class: 'btn', type: 'button', onclick: exitEdit }, 'Гарах'),
          cur.id ? el('button', { class: 'btn ghost', type: 'button', onclick: () => setStatus('archived') }, 'Архивлах') : null
        )
      );
      panel.replaceChildren(panelHead('Change request'), box);
      return;
    }
    const can = cur.can || {};
    const ownerOrEditor = can.owner || can.editor;
    const actions = [];
    if (can.edit) actions.push(el('a', { class: 'btn', href: `${location.pathname}?edit=${cur.id}` }, icon('pencil'), 'Засах'));
    if (c.status === 'draft' && can.owner) actions.push(el('button', { class: 'btn primary', type: 'button', onclick: () => setStatus('in_review') }, 'Review-д илгээх'));
    if (c.status === 'in_review' && can.editor) actions.push(el('button', { class: 'btn merge', type: 'button', onclick: merge }, icon('merged'), 'Merge'));
    if (c.status === 'in_review' && ownerOrEditor) actions.push(el('button', { class: 'btn', type: 'button', onclick: () => setStatus('draft') }, 'Draft руу буцаах'));
    if ((c.status === 'draft' || c.status === 'in_review') && ownerOrEditor)
      actions.push(el('button', { class: 'btn ghost', type: 'button', onclick: () => setStatus('archived') }, 'Архивлах'));
    if (c.status === 'archived' && ownerOrEditor) actions.push(el('button', { class: 'btn', type: 'button', onclick: () => setStatus('draft') }, 'Дахин нээх'));
    actions.push(el('button', { class: 'btn ghost', type: 'button', onclick: download, title: 'Санал болгосон хувилбарыг .md файлаар татах' }, icon('download'), 'Markdown'));

    const { box: input, submit } = textBox({
      placeholder: 'Comment бичих…',
      onSend: async (text) => {
        await api(`/api/crs/${cur.id}/comments`, { method: 'POST', body: JSON.stringify({ body: text }) });
        await reload();
      },
    });
    appendAll(box,
      el('div', { class: 'cr-row' }, statusPill(c.status), el('span', { class: 'cr-muted' }, `${shortName(c.created_by)} · ${ago(c.created_at)}`)),
      el('h3', { class: 'cr-title' }, c.title),
      c.description ? el('p', { class: 'cr-desc' }, c.description) : null,
      c.status_by && c.status !== 'draft' ? el('p', { class: 'cr-muted' }, `${STATUS[c.status].label}: ${shortName(c.status_by)} · ${ago(c.status_at)}`) : null,
      cur.stale
        ? el('div', { class: 'cr-warn' }, icon('alert'), el('span', {}, 'Энэ change request үүссэнээс хойш эх файл өөрчлөгдсөн. Хуудсыг тухайн үеийн хувилбараар харуулж байна; merge хийхдээ шалгана уу.'))
        : null,
      el('div', { class: 'cr-actions' }, actions),
      el('div', { class: 'cr-label' }, `Өөрчлөлт (${editKeys().length})`),
      changeList(),
      el('div', { class: 'cr-label' }, `Хэлэлцүүлэг (${c.comments.length})`),
      el(
        'div',
        { class: 'cr-thread' },
        c.comments.map((m) =>
          el(
            'div',
            { class: 'comment' },
            avatar(m.author),
            el('div', { class: 'comment-main' }, el('div', { class: 'meta' }, el('strong', {}, shortName(m.author)), el('span', {}, ago(m.created_at))), el('div', { class: 'body' }, m.body))
          )
        )
      )
    );
    panel.replaceChildren(
      panelHead('Change request'),
      el('div', { class: 'cp-list' }, box),
      el('div', { class: 'cp-compose' }, el('div', { class: 'cp-compose-box' }, input, el('div', { class: 'compose-actions' }, el('span', { class: 'hint' }, 'Ctrl + Enter'), submit)))
    );
  }

  function renderPanel(mode) {
    if (mode === 'cr' && MODE !== 'view') renderDetail();
    else renderList();
  }

  function setBar() {
    let bar = document.getElementById('rb-cr-bar');
    if (!bar) {
      bar = el('div', { class: 'cr-bar', id: 'rb-cr-bar' });
      canvas.prepend(bar);
    }
    const back = el('a', { class: 'btn ghost', href: location.pathname }, icon('left'), 'Хуудас руу');
    if (cur.error) {
      bar.replaceChildren(el('span', { class: 'cr-bar-title error' }, cur.error), el('span', { class: 'grow' }), back);
      return;
    }
    if (MODE === 'edit') {
      const exit = el('button', { class: 'btn', type: 'button', onclick: exitEdit }, 'Гарах');
      const submit = el('button', { class: 'btn primary', type: 'button', disabled: !editKeys().length, onclick: submitForReview }, cur.cr?.status === 'in_review' ? 'Review харах' : 'Review-д илгээх');
      bar.replaceChildren(
        el('span', { class: 'cr-bar-ic edit' }, icon('pencil')),
        el('span', { class: 'cr-bar-title' }, 'Засварлаж байна'),
        el('span', { class: 'cr-muted' }, `${editKeys().length} өөрчлөлт · ${saveText()}`),
        el('span', { class: 'grow' }),
        exit,
        submit
      );
      return;
    }
    bar.replaceChildren(
      cur.cr ? statusPill(cur.cr.status) : null,
      el('span', { class: 'cr-bar-title' }, cur.cr ? cur.cr.title : 'Ачаалж байна…'),
      cur.cr ? el('span', { class: 'cr-muted' }, `${editKeys().length} өөрчлөлт`) : null,
      el('span', { class: 'grow' }),
      back
    );
  }

  function saveText() {
    if (cur.save === 'saving') return 'Хадгалж байна…';
    if (cur.save === 'error') return 'Хадгалж чадсангүй: ' + cur.saveError;
    if (cur.save === 'saved') return 'Хадгалсан';
    return cur.id ? 'Хадгалсан' : 'Хадгалаагүй';
  }

  function refreshChrome() {
    setBar();
    if (ctx.isPanelMode('cr')) renderDetail();
  }

  let saveTimer = null;
  let chain = Promise.resolve();
  function save() {
    clearTimeout(saveTimer);
    cur.save = 'saving';
    setBar();
    saveTimer = setTimeout(() => {
      chain = chain.then(doSave);
    }, 400);
  }

  async function doSave() {
    try {
      if (!cur.id) {
        if (!editKeys().length) {
          cur.save = '';
          setBar();
          return;
        }
        const { id } = await api('/api/crs', {
          method: 'POST',
          body: JSON.stringify({ page: PAGE, title: cur.cr.title.trim() || defaultTitle(), description: cur.cr.description, edits: cur.edits }),
        });
        cur.id = id;
        history.replaceState(null, '', `${location.pathname}?edit=${id}`);
        refreshCount();
      } else {
        const payload = { description: cur.cr.description, edits: cur.edits };
        if (cur.cr.title.trim()) payload.title = cur.cr.title;
        await api(`/api/crs/${cur.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      }
      cur.save = 'saved';
    } catch (e) {
      cur.save = 'error';
      cur.saveError = e.message;
    }
    refreshChrome();
  }

  async function flush() {
    if (cur.editing) commitEditor();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      chain = chain.then(doSave);
    }
    await chain;
  }

  async function exitEdit() {
    await flush();
    location.href = location.pathname;
  }

  async function submitForReview() {
    await flush();
    if (!cur.id) return;
    if (cur.save === 'error') return alert(cur.saveError);
    try {
      if (cur.cr.status === 'draft') await api(`/api/crs/${cur.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'in_review' }) });
      location.href = `${location.pathname}?cr=${cur.id}`;
    } catch (e) {
      alert(e.message);
    }
  }

  async function setStatus(status) {
    if (status === 'archived' && !confirm('Энэ change request-ийг архивлах уу?')) return;
    try {
      if (MODE === 'edit') await flush();
      await api(`/api/crs/${cur.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      refreshCount();
      if (MODE === 'edit') {
        location.href = status === 'archived' ? location.pathname : `${location.pathname}?cr=${cur.id}`;
        return;
      }
      await reload();
    } catch (e) {
      alert(e.message);
    }
  }

  function download() {
    const blob = new Blob([proposed()], { type: 'text/markdown;charset=utf-8' });
    const a = el('a', { href: URL.createObjectURL(blob), download: PAGE.split('/').pop() });
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 0);
  }

  async function merge() {
    const name = PAGE.split('/').pop();
    if (!confirm(`«${name}» файлын шинэ хувилбар татагдана.\nТүүнийг repo-ийн ${PAGE.slice(PAGE.indexOf('/') + 1)} файлд хуулж commit хийнэ үү.\n\nMerged гэж тэмдэглэх үү?`)) return;
    download();
    await setStatus('merged');
  }

  const defaultTitle = () => `${(document.querySelector('article.doc h1')?.textContent || PAGE.split('/').pop()).trim()} — засвар`;

  function checkBlocks() {
    const nodes = article.querySelectorAll('.mdb');
    if (!nodes.length) return false;
    for (const n of nodes) {
      const t = cur.tokens[Number(n.dataset.b)];
      if (!t || t.type === 'space') return false;
    }
    return true;
  }

  function renderAllFromBase() {
    const nodes = [];
    cur.tokens.forEach((t, i) => {
      if (t.type === 'space') return;
      const one = [t];
      one.links = cur.tokens.links;
      const html = md.parser(one);
      if (!html.trim()) return;
      const node = el('div', { class: 'mdb', 'data-b': String(i) });
      node.innerHTML = html;
      nodes.push(node);
    });
    article.replaceChildren(...nodes);
  }

  function setBlock(i) {
    const node = blockNode(i);
    if (!node) return;
    if (node._orig == null) node._orig = node.innerHTML;
    const changed = has(cur.edits, i);
    const deleted = changed && cur.edits[i] === '';
    node.classList.toggle('mdb-changed', changed && !deleted);
    node.classList.toggle('mdb-deleted', deleted);
    if (!changed || deleted) {
      node.innerHTML = node._orig;
    } else {
      node.innerHTML = renderMd(cur.edits[i]);
    }
    if (MODE === 'cr' && changed && !deleted) {
      const old = el('div', { class: 'mdb-old', hidden: true });
      old.innerHTML = node._orig;
      const chip = el('button', { class: 'mdb-chip', type: 'button', title: 'Өмнөх хувилбарыг харах' }, 'Өмнөх');
      chip.addEventListener('click', () => {
        old.hidden = !old.hidden;
        chip.classList.toggle('on', !old.hidden);
      });
      node.prepend(old);
      node.append(chip);
    }
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(ta.scrollHeight + 2, 64)}px`;
  }

  function openEditor(i) {
    if (cur.editing && cur.editing.i === i) return;
    if (cur.editing) commitEditor();
    const node = blockNode(i);
    const t = cur.tokens[i];
    if (!node || !t) return;
    if (node._orig == null) node._orig = node.innerHTML;
    const ta = el('textarea', { class: 'mdb-input', spellcheck: 'false' });
    ta.value = (has(cur.edits, i) ? cur.edits[i] : t.raw).replace(/\s+$/, '');
    const done = el('button', { class: 'btn primary', type: 'button', onclick: commitEditor }, 'Болсон');
    const cancel = el('button', { class: 'btn', type: 'button', onclick: cancelEditor }, 'Болих');
    const revert = has(cur.edits, i)
      ? el(
          'button',
          {
            class: 'link-btn',
            type: 'button',
            onclick: () => {
              delete cur.edits[i];
              endEditor();
            },
          },
          icon('undo'),
          'Анхных руу'
        )
      : null;
    const remove = el(
      'button',
      {
        class: 'link-btn danger',
        type: 'button',
        onclick: () => {
          cur.edits[i] = '';
          endEditor();
        },
      },
      'Блок устгах'
    );
    ta.addEventListener('input', () => autosize(ta));
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        commitEditor();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEditor();
      }
    });
    node.classList.add('mdb-editing');
    node.replaceChildren(
      el(
        'div',
        { class: 'mdb-editor' },
        ta,
        el('div', { class: 'mdb-editor-bar' }, el('span', { class: 'hint' }, 'Markdown · Ctrl+Enter · Esc'), el('span', { class: 'grow' }), revert, remove, cancel, done)
      )
    );
    cur.editing = { i, ta };
    autosize(ta);
    ta.focus();
  }

  function commitEditor() {
    if (!cur.editing) return;
    const { i, ta } = cur.editing;
    const raw = cur.tokens[i].raw;
    const tail = raw.match(/\s*$/)[0];
    const v = ta.value.replace(/\s+$/, '');
    const next = v ? v + tail : '';
    if (next === raw) delete cur.edits[i];
    else cur.edits[i] = next;
    endEditor();
  }

  function cancelEditor() {
    if (!cur.editing) return;
    const { i } = cur.editing;
    cur.editing = null;
    blockNode(i)?.classList.remove('mdb-editing');
    setBlock(i);
  }

  function endEditor() {
    const { i } = cur.editing;
    cur.editing = null;
    blockNode(i)?.classList.remove('mdb-editing');
    setBlock(i);
    save();
    refreshChrome();
  }

  function bindEditing() {
    article.addEventListener('click', (e) => {
      if (e.target.closest('.mdb-editor')) return;
      const node = e.target.closest('.mdb');
      if (!node) return;
      e.preventDefault();
      openEditor(Number(node.dataset.b));
    });
    window.addEventListener('beforeunload', (e) => {
      if (cur.editing || saveTimer || cur.save === 'saving') {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function reload() {
    const data = await api(`/api/crs/${cur.id}`);
    cur.cr = data.cr;
    cur.can = data.can;
    refreshChrome();
  }

  async function start() {
    setBar();
    try {
      const id = params.get(MODE === 'edit' ? 'edit' : 'cr');
      if (MODE === 'edit' && !EDITABLE) throw new Error('Энэ хуудсыг засварлах боломжгүй.');
      if (MODE === 'edit' && !(await me()).email) throw new AuthError('Нэвтрэх шаардлагатай.');
      if (id && id !== 'new') {
        const data = await api(`/api/crs/${encodeURIComponent(id)}`);
        if (data.cr.page !== PAGE) {
          location.replace(`${pageUrl(data.cr.page)}?${MODE === 'edit' ? 'edit' : 'cr'}=${id}`);
          return;
        }
        if (MODE === 'edit' && !data.can.edit) {
          location.replace(`${location.pathname}?cr=${id}`);
          return;
        }
        cur.id = id;
        cur.cr = data.cr;
        cur.can = data.can;
        cur.base = data.cr.base;
        cur.edits = { ...data.cr.edits };
        cur.stale = data.cr.base_hash !== SRC_HASH;
      } else if (MODE === 'edit') {
        const res = await fetch(srcUrl(PAGE), { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Эх файл олдсонгүй.');
        cur.base = await res.text();
        cur.cr = { title: defaultTitle(), description: '', status: 'draft', comments: [] };
      } else {
        throw new Error('Change request олдсонгүй.');
      }
      cur.tokens = md.lexer(cur.base);
      if (cur.stale || !checkBlocks()) renderAllFromBase();
      for (const i of editKeys()) setBlock(i);
      if (MODE === 'edit') bindEditing();
    } catch (e) {
      if (e instanceof AuthError) {
        login();
        return;
      }
      cur.error = e.message;
    }
    refreshChrome();
  }

  return { renderPanel, start, startEdit, refreshCount };
}
