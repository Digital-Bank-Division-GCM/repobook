import { el, icon, ago, pageUrl, initials, shortName, avatar, store, api, me, emptyState, AuthError, login, loginBox, isSpecialPage, loadIndexes } from './ui.js';
import { initCR } from './cr.js';
import { initZoom } from './zoom.js';

(() => {
  const PAGE = document.body.dataset.page;
  const root = document.documentElement;
  const panel = document.getElementById('rb-panel');
  const canvas = document.getElementById('rb-canvas');
  const pageEl = document.getElementById('rb-page');
  const article = document.querySelector('article.doc');
  const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, table, figure, img';
  const params = new URLSearchParams(location.search);
  const SPECIAL = isSpecialPage(PAGE);
  const MODE = !SPECIAL && params.has('edit') ? 'edit' : !SPECIAL && params.has('cr') ? 'cr' : 'view';
  const savedMode = store.get('rb-panel-mode');
  const state = {
    threads: [],
    all: null,
    tab: 'page',
    showResolved: false,
    pop: null,
    me: '',
    anon: false,
    panelMode: MODE !== 'view' ? 'cr' : SPECIAL ? 'crs' : savedMode === 'crs' ? 'crs' : 'comments',
  };
  document.body.classList.add('mode-' + MODE);
  if (!SPECIAL) initZoom(article);

  document.querySelector('.theme-toggle')?.addEventListener('click', () => {
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', t);
    store.set('rb-theme', t);
  });
  document.querySelector('.nav-toggle')?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
  document.querySelectorAll('.tree .chev').forEach((b) => b.addEventListener('click', () => b.closest('li').classList.toggle('open')));
  document.querySelector('.tree a.active')?.scrollIntoView({ block: 'center' });

  const cr = initCR({
    MODE,
    PAGE,
    root,
    panel,
    article,
    pageEl,
    canvas,
    openPanel,
    closePanel,
    isPanelMode: (m) => state.panelMode === m && !root.classList.contains('panel-closed'),
  });

  function syncToggles() {
    const open = !root.classList.contains('panel-closed');
    document.querySelector('.comments-toggle')?.classList.toggle('on', open && state.panelMode === 'comments');
    document.querySelector('.cr-toggle')?.classList.toggle('on', open && state.panelMode !== 'comments');
  }

  function showPanel() {
    if (state.panelMode === 'comments' && MODE === 'view' && !SPECIAL) renderPanel();
    else cr.renderPanel(state.panelMode);
    syncToggles();
  }

  function openPanel(mode) {
    state.panelMode = mode;
    if (MODE === 'view' && !SPECIAL) store.set('rb-panel-mode', mode);
    root.classList.remove('panel-closed');
    if (window.innerWidth >= 1100 && !SPECIAL) store.set('rb-panel', '1');
    showPanel();
    window.dispatchEvent(new Event('resize'));
  }

  function closePanel() {
    root.classList.add('panel-closed');
    if (window.innerWidth >= 1100 && !SPECIAL) store.set('rb-panel', '0');
    syncToggles();
    window.dispatchEvent(new Event('resize'));
  }

  function togglePanel(mode) {
    if (!root.classList.contains('panel-closed') && state.panelMode === mode) closePanel();
    else openPanel(mode);
  }

  document.querySelector('.comments-toggle')?.addEventListener('click', () => togglePanel('comments'));
  document.querySelector('.cr-toggle')?.addEventListener('click', () => togglePanel('crs'));
  document.querySelector('.edit-btn')?.addEventListener('click', () => cr.startEdit());

  setupFind();
  setupSearch();
  cr.refreshCount();

  me().then((d) => {
    state.me = d.email;
    const meEl = document.getElementById('rb-me');
    if (meEl && d.email) {
      meEl.textContent = initials(d.email);
      meEl.title = d.email;
      setupMeMenu(meEl, d);
    } else if (meEl) {
      state.anon = true;
      meEl.replaceWith(el('button', { class: 'tb-btn login-btn', type: 'button', onclick: login }, 'Нэвтрэх'));
    }
    document.querySelectorAll('.cp-compose .avatar').forEach((a) => {
      a.textContent = initials(d.email);
      a.title = d.email;
    });
  });

  setupSpaceSwitch();

  if (SPECIAL) {
    root.classList.add('panel-closed');
    syncToggles();
    if (PAGE === '__all') renderAllPage();
    return;
  }
  if (!article || !panel || !pageEl) return;

  setupScrollSpy();

  if (MODE !== 'view') {
    root.classList.remove('panel-closed');
    cr.start();
    showPanel();
    return;
  }
  if (state.panelMode === 'crs' && !root.classList.contains('panel-closed')) showPanel();
  syncToggles();

  function textNodes() {
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest('.mermaid') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const out = [];
    let n;
    while ((n = walker.nextNode())) out.push(n);
    return out;
  }

  const fullText = (nodes = textNodes()) => nodes.map((n) => n.nodeValue).join('');

  function offsetOf(container, offset, nodes) {
    const point = document.createRange();
    point.setStart(container, offset);
    point.collapse(true);
    let sum = 0;
    for (const n of nodes) {
      if (n === container) return sum + offset;
      if (point.comparePoint(n, n.nodeValue.length) <= 0) sum += n.nodeValue.length;
      else break;
    }
    return sum;
  }

  function nodeAtOffset(offset) {
    let pos = 0;
    for (const n of textNodes()) {
      if (offset < pos + n.nodeValue.length) return n;
      pos += n.nodeValue.length;
    }
    return null;
  }

  function commonSuffix(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
    return i;
  }

  function commonPrefix(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  }

  function locate(full, t) {
    let best = -1;
    let bestScore = -1;
    let idx = full.indexOf(t.quote);
    while (idx !== -1) {
      const before = full.slice(Math.max(0, idx - t.prefix.length), idx);
      const after = full.slice(idx + t.quote.length, idx + t.quote.length + t.suffix.length);
      const score = commonSuffix(before, t.prefix) + commonPrefix(after, t.suffix);
      if (score > bestScore) {
        best = idx;
        bestScore = score;
      }
      idx = full.indexOf(t.quote, idx + 1);
    }
    return best;
  }

  function wrap(start, end, id, resolved) {
    let pos = 0;
    for (const node of textNodes()) {
      const len = node.nodeValue.length;
      const nStart = pos;
      const nEnd = pos + len;
      pos = nEnd;
      if (nEnd <= start || nStart >= end) continue;
      const s = Math.max(start, nStart) - nStart;
      const e = Math.min(end, nEnd) - nStart;
      let target = node;
      if (s > 0) target = target.splitText(s);
      if (e - s < target.nodeValue.length) target.splitText(e - s);
      if (!target.nodeValue.trim()) continue;
      const mark = el('mark', { class: 'rb-hl' + (resolved ? ' resolved' : ''), 'data-thread': id });
      target.parentNode.insertBefore(mark, target);
      mark.appendChild(target);
    }
  }

  function clearMarks() {
    article.querySelectorAll('mark.rb-hl').forEach((m) => m.replaceWith(...m.childNodes));
    article.normalize();
  }

  function blockOf(node) {
    const start = node.nodeType === 1 ? node : node.parentElement;
    const b = start && start.closest(BLOCKS);
    if (!b || !article.contains(b)) return null;
    return b.closest('table') || b.closest('li') || b.closest('blockquote') || b;
  }

  function blockRange(block, nodes, full) {
    const range = document.createRange();
    range.selectNodeContents(block);
    let start = offsetOf(range.startContainer, range.startOffset, nodes);
    let end = offsetOf(range.endContainer, range.endOffset, nodes);
    while (start < end && /\s/.test(full[start])) start++;
    while (end > start && /\s/.test(full[end - 1])) end--;
    return { start, end: Math.min(end, start + 1000) };
  }

  const blockOfThread = new Map();
  const threadsInBlock = (block) => state.threads.filter((t) => blockOfThread.get(t.id) === block);

  function highlight() {
    clearMarks();
    blockOfThread.clear();
    const full = fullText();
    for (const t of state.threads) {
      t.outdated = false;
      if (t.kind === 'page') continue;
      if (t.status === 'resolved' && !state.showResolved) continue;
      const i = locate(full, t);
      t.outdated = i === -1;
      if (i === -1) continue;
      if (t.kind === 'block') {
        const node = nodeAtOffset(i);
        const block = node && blockOf(node);
        if (block) blockOfThread.set(t.id, block);
      } else {
        wrap(i, i + t.quote.length, t.id, t.status === 'resolved');
        const mark = article.querySelector(`mark.rb-hl[data-thread="${t.id}"]`);
        const block = mark && blockOf(mark);
        if (block) blockOfThread.set(t.id, block);
      }
    }
    placeBadges();
  }

  const relTop = (node) => node.getBoundingClientRect().top - pageEl.getBoundingClientRect().top;
  const gutterX = () => article.getBoundingClientRect().right - pageEl.getBoundingClientRect().left + 8;

  const badges = [];
  function placeBadges() {
    badges.splice(0).forEach((b) => b.remove());
    const perBlock = new Map();
    for (const t of state.threads) {
      const block = blockOfThread.get(t.id);
      if (!block || t.status !== 'open') continue;
      if (!perBlock.has(block)) perBlock.set(block, 0);
      perBlock.set(block, perBlock.get(block) + 1);
    }
    for (const [block, count] of perBlock) {
      const badge = el('button', { class: 'rb-badge', type: 'button', title: 'Comment харах' }, icon('message'), String(count));
      badge.addEventListener('mousedown', (e) => e.preventDefault());
      badge.addEventListener('click', () => openPop(block, null));
      badge.style.top = `${relTop(block)}px`;
      badge.style.left = `${gutterX()}px`;
      badge._block = block;
      pageEl.append(badge);
      badges.push(badge);
    }
  }

  const hoverBtn = el('button', { class: 'rb-hover', type: 'button', title: 'Comment бичих', hidden: true }, icon('messagePlus'));
  pageEl.append(hoverBtn);
  let hoverBlock = null;

  const hasThreads = (block) => badges.some((b) => b._block === block);
  let previewTimer = null;

  function schedulePreview(block) {
    clearTimeout(previewTimer);
    previewTimer = null;
    if (!block || !hasThreads(block)) return;
    previewTimer = setTimeout(() => {
      previewTimer = null;
      const sel = window.getSelection();
      if (hoverBlock !== block || (sel && !sel.isCollapsed) || (state.pop && !state.pop.preview)) return;
      openPop(block, null, true);
    }, 200);
  }

  function inPopZone(e) {
    if (pop.hidden) return false;
    const r = pop.getBoundingClientRect();
    return e.clientX >= r.left - 18 && e.clientX <= r.right + 18 && e.clientY >= r.top - 18 && e.clientY <= r.bottom + 18;
  }

  function setHover(block) {
    const changed = hoverBlock !== block;
    if (hoverBlock && hoverBlock !== block) hoverBlock.classList.remove('rb-block-hover');
    hoverBlock = block;
    if (changed) schedulePreview(block);
    if (!block) {
      hoverBtn.hidden = true;
      return;
    }
    block.classList.add('rb-block-hover');
    hoverBtn.hidden = badges.some((b) => b._block === block);
    hoverBtn.style.top = `${relTop(block)}px`;
    hoverBtn.style.left = `${gutterX()}px`;
  }

  function inHoverZone(e, block) {
    const r = block.getBoundingClientRect();
    const right = article.getBoundingClientRect().right + 48;
    return e.clientY >= r.top - 10 && e.clientY <= r.bottom + 10 && e.clientX >= r.left - 24 && e.clientX <= right;
  }

  document.addEventListener('mousemove', (e) => {
    if (state.pop && !state.pop.preview) return;
    if (e.buttons) return;
    if (state.pop && state.pop.preview) {
      if (inPopZone(e)) return;
      const under = article.contains(e.target) ? blockOf(e.target) : null;
      if (inHoverZone(e, state.pop.block) && (!under || under === state.pop.block)) return;
      closePop();
    }
    if (hoverBlock && inHoverZone(e, hoverBlock)) {
      const under = article.contains(e.target) ? blockOf(e.target) : null;
      if (under && under !== hoverBlock && under.textContent.trim()) setHover(under);
      return;
    }
    const block = article.contains(e.target) ? blockOf(e.target) : null;
    setHover(block && block.textContent.trim() ? block : null);
  });
  hoverBtn.addEventListener('mousedown', (e) => e.preventDefault());
  hoverBtn.addEventListener('click', () => {
    if (state.anon) return login();
    if (hoverBlock) openPop(hoverBlock, null);
  });

  const pop = el('div', { class: 'rb-pop', hidden: true, role: 'dialog', 'aria-label': 'Comment' });
  pageEl.append(pop);
  pop.addEventListener('mousedown', () => pinPop());
  pop.addEventListener('focusin', () => pinPop());

  function makeDraft(block, selection) {
    const nodes = textNodes();
    const full = fullText(nodes);
    const { start, end } = selection || blockRange(block, nodes, full);
    const quote = full.slice(start, end);
    if (!quote) return null;
    return { quote, prefix: full.slice(Math.max(0, start - 60), start), suffix: full.slice(end, end + 60), isSelection: !!selection, kind: selection ? 'text' : 'block' };
  }

  function openPop(block, selection, preview = false) {
    clearTimeout(previewTimer);
    previewTimer = null;
    if (state.pop && state.pop.block !== block) state.pop.block.classList.remove('rb-block-active');
    state.pop = { block, draft: makeDraft(block, selection), preview };
    article.querySelectorAll('.rb-block-active').forEach((b) => b.classList.remove('rb-block-active'));
    block.classList.remove('rb-block-hover');
    block.classList.add('rb-block-active');
    hoverBtn.hidden = true;
    fab.hidden = true;
    if (!preview) window.getSelection()?.removeAllRanges();
    renderPop();
    if (!preview) pop.querySelector('.pop-compose textarea')?.focus();
  }

  const pinPop = () => {
    if (state.pop) state.pop.preview = false;
  };

  function closePop() {
    if (!state.pop) return;
    state.pop.block.classList.remove('rb-block-active');
    state.pop = null;
    pop.hidden = true;
    setHover(null);
  }

  function positionPop() {
    if (!state.pop) return;
    const pr = pageEl.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    const br = state.pop.block.getBoundingClientRect();
    const side = gutterX() + 54;
    const room = cr.right - pr.left - 12 - side;
    let width = Math.min(340, room);
    let left = side;
    let top = br.top - pr.top - 4;
    if (width < 280) {
      width = Math.min(340, cr.width - 24);
      left = Math.max(cr.left - pr.left + 12, Math.min(br.left - pr.left, cr.right - pr.left - width - 12));
      top = br.bottom - pr.top + 8;
    }
    pop.style.width = `${width}px`;
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function composer({ placeholder, onSend, compact }) {
    const box = el('textarea', { rows: compact ? 2 : 2, placeholder, maxlength: 4000 });
    const submit = el('button', { class: 'btn submit', type: 'button', disabled: true }, 'Илгээх', el('span', { class: 'enter' }, icon('enter')));
    box.addEventListener('input', () => {
      submit.disabled = !box.value.trim();
      box.style.height = 'auto';
      box.style.height = `${Math.min(box.scrollHeight, 220)}px`;
    });
    const send = () => {
      const body = box.value.trim();
      if (!body) return box.focus();
      act(() => onSend(body), submit);
    };
    submit.addEventListener('click', send);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
    });
    return { box, submit };
  }

  function renderPop() {
    if (!state.pop) return;
    if (!state.pop.draft) state.pop.draft = makeDraft(state.pop.block, null);
    const { block, draft } = state.pop;
    const list = threadsInBlock(block).filter((t) => state.showResolved || t.status === 'open');
    const { box, submit } = composer({
      placeholder: 'Comment бичих…',
      compact: true,
      onSend: async (body) => {
        await api('/api/threads', {
          method: 'POST',
          body: JSON.stringify({ page: PAGE, quote: draft.quote, prefix: draft.prefix, suffix: draft.suffix, kind: draft.kind, body }),
        });
        if (state.pop) state.pop.draft = null;
      },
    });
    pop.replaceChildren(
      ...[
        list.length ? el('div', { class: 'pop-list' }, list.map((t) => threadCard(t, true))) : null,
        el(
          'div',
          { class: 'pop-compose' },
          draft && draft.isSelection ? el('div', { class: 'quote' }, draft.quote) : null,
          box,
          el('div', { class: 'compose-actions' }, el('span', { class: 'hint' }, 'Ctrl + Enter'), submit)
        ),
      ].filter(Boolean)
    );
    pop.hidden = false;
    positionPop();
  }

  document.addEventListener('mousedown', (e) => {
    if (!state.pop) return;
    if (pop.contains(e.target) || e.target.closest?.('.rb-hover, .rb-badge, .rb-fab') || e.target.closest?.('mark.rb-hl')) return;
    closePop();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePop();
  });

  async function act(fn, button) {
    if (button) button.disabled = true;
    try {
      await fn();
      state.all = null;
      await load();
    } catch (e) {
      alert(e.message);
      if (button) button.disabled = false;
    }
  }


  function focusThreadTarget(t) {
    const marks = article.querySelectorAll(`mark.rb-hl[data-thread="${t.id}"]`);
    const target = marks[0] || blockOfThread.get(t.id);
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const flash = marks.length ? [...marks] : [target];
    flash.forEach((m) => m.classList.add('flash'));
    setTimeout(() => flash.forEach((m) => m.classList.remove('flash')), 1400);
  }

  function threadCard(t, compact) {
    const resolved = t.status === 'resolved';
    const toggle = el('button', { class: 'icon-btn tiny', type: 'button', title: resolved ? 'Дахин нээх' : 'Шийдсэн' }, icon(resolved ? 'reopen' : 'check'));
    toggle.addEventListener('click', () =>
      act(() => api(`/api/threads/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status: resolved ? 'open' : 'resolved' }) }), toggle)
    );
    const { box, submit } = composer({
      placeholder: 'Хариулах…',
      compact: true,
      onSend: (body) => api(`/api/threads/${t.id}/comments`, { method: 'POST', body: JSON.stringify({ body }) }),
    });
    const replyWrap = el('div', { class: 'reply', hidden: true }, box, el('div', { class: 'compose-actions' }, el('span', { class: 'hint' }, 'Ctrl + Enter'), submit));
    const replyLink = el('button', { class: 'link-btn', type: 'button' }, 'Хариулах');
    replyLink.addEventListener('click', () => {
      replyWrap.hidden = false;
      replyLink.hidden = true;
      box.focus();
    });
    const [first, ...rest] = t.comments;
    const showQuote = t.kind !== 'page' && !(compact && t.kind === 'block');
    const card = el(
      'div',
      { class: 'thread' + (resolved ? ' is-resolved' : '') + (t.outdated ? ' is-outdated' : ''), 'data-id': t.id },
      first
        ? el(
            'div',
            { class: 'comment first' },
            avatar(first.author),
            el(
              'div',
              { class: 'comment-main' },
              el('div', { class: 'meta' }, el('strong', {}, shortName(first.author)), el('span', { title: first.created_at }, ago(first.created_at)), el('span', { class: 'grow' }), toggle),
              showQuote ? el('div', { class: 'quote', title: 'Текст рүү очих', onclick: () => focusThreadTarget(t) }, t.quote) : null,
              t.outdated ? el('div', { class: 'note warn' }, 'Тэмдэглэсэн текст өөрчлөгдсөн') : null,
              el('div', { class: 'body' }, first.body)
            )
          )
        : null,
      rest.map((c) =>
        el(
          'div',
          { class: 'comment' },
          avatar(c.author),
          el('div', { class: 'comment-main' }, el('div', { class: 'meta' }, el('strong', {}, shortName(c.author)), el('span', { title: c.created_at }, ago(c.created_at))), el('div', { class: 'body' }, c.body))
        )
      ),
      resolved ? el('div', { class: 'note ok' }, icon('check'), `${shortName(t.resolved_by)} шийдсэн · ${ago(t.resolved_at)}`) : null,
      el('div', { class: 'thread-foot' }, replyLink),
      replyWrap
    );
    if (!compact && t.kind !== 'page') card.addEventListener('mouseenter', () => blockOfThread.get(t.id)?.classList.add('rb-block-peek'));
    if (!compact) card.addEventListener('mouseleave', () => blockOfThread.get(t.id)?.classList.remove('rb-block-peek'));
    return card;
  }

  async function renderPanel() {
    if (state.anon) {
      panel.replaceChildren(
        el('div', { class: 'cp-head' }, el('span', { class: 'cp-title' }, 'Comments'), el('span', { class: 'grow' }), el('button', { class: 'icon-btn tiny', type: 'button', title: 'Хаах', onclick: () => closePanel() }, icon('x'))),
        loginBox('Comment харах, бичихийн тулд нэвтэрнэ үү', 'Баримтыг нэвтрэлтгүй уншиж болно. Comment-д имэйлээр ирэх кодоор нэвтэрнэ.')
      );
      return;
    }
    const open = state.threads.filter((t) => t.status === 'open').length;
    const tabs = el(
      'div',
      { class: 'cp-tabs' },
      ...[
        ['page', 'Энэ хуудас'],
        ['all', 'Бүх хуудас'],
      ].map(([key, label]) =>
        el('button', { class: 'tab' + (state.tab === key ? ' active' : ''), type: 'button', onclick: () => {
          state.tab = key;
          renderPanel();
        } }, label)
      ),
      el('span', { class: 'grow' }),
      el('button', { class: 'icon-btn tiny' + (state.showResolved ? ' on' : ''), type: 'button', title: state.showResolved ? 'Шийдсэнийг нуух' : 'Шийдсэнийг харуулах', onclick: () => {
        state.showResolved = !state.showResolved;
        highlight();
        renderPanel();
        renderPop();
      } }, icon('filter'))
    );
    let list;
    if (state.tab === 'page') {
      const visible = state.threads.filter((t) => state.showResolved || t.status === 'open');
      list = visible.length
        ? visible.map((t) => threadCard(t, false))
        : emptyState('Энэ хуудсанд comment алга', 'Блок дээр хулганаа аваачиж comment бичнэ үү, эсвэл доор хуудсанд comment үлдээнэ үү.');
    } else {
      list = el('div', { class: 'cp-loading' }, 'Ачаалж байна…');
      loadAll();
    }
    const { box, submit } = composer({
      placeholder: 'Энэ хуудсанд comment бичих…',
      onSend: async (body) => {
        const title = article.querySelector('h1')?.textContent.trim() || PAGE;
        await api('/api/threads', { method: 'POST', body: JSON.stringify({ page: PAGE, quote: title.slice(0, 300), prefix: '', suffix: '', kind: 'page', body }) });
        state.tab = 'page';
      },
    });
    panel.replaceChildren(
      el(
        'div',
        { class: 'cp-head' },
        el('span', { class: 'cp-title' }, 'Comments'),
        open ? el('span', { class: 'pill' }, String(open)) : null,
        el('span', { class: 'grow' }),
        el('button', { class: 'icon-btn tiny', type: 'button', title: 'Хаах', onclick: () => closePanel() }, icon('x'))
      ),
      tabs,
      el('div', { class: 'cp-list', id: 'rb-cp-list' }, list),
      el('div', { class: 'cp-compose' }, avatar(state.me), el('div', { class: 'cp-compose-box' }, box, el('div', { class: 'compose-actions' }, el('span', { class: 'hint' }, 'Ctrl + Enter'), submit)))
    );
    const count = document.getElementById('rb-count');
    if (count) count.textContent = open ? String(open) : '';
  }

  async function loadAll() {
    try {
      if (!state.all) state.all = (await api('/api/threads')).threads;
      if (state.tab !== 'all') return;
      const host = document.getElementById('rb-cp-list');
      if (!host) return;
      const visible = state.all.filter((t) => state.showResolved || t.status === 'open');
      if (!visible.length) {
        host.replaceChildren(emptyState('Comment алга', 'Одоогоор аль ч хуудсанд нээлттэй comment алга.'));
        return;
      }
      const byPage = new Map();
      for (const t of visible) {
        if (!byPage.has(t.page)) byPage.set(t.page, []);
        byPage.get(t.page).push(t);
      }
      host.replaceChildren(
        ...[...byPage.entries()].map(([page, list]) =>
          el(
            'div',
            { class: 'cp-group' },
            el('a', { class: 'cp-group-title', href: pageUrl(page) }, icon('file'), el('span', {}, page), el('span', { class: 'pill' }, String(list.length))),
            list.map((t) =>
              el(
                'a',
                { class: 'cp-mini', href: pageUrl(page) },
                avatar(t.comments[0]?.author),
                el('div', { class: 'comment-main' }, el('div', { class: 'meta' }, el('strong', {}, shortName(t.comments[0]?.author)), el('span', {}, ago(t.created_at))), el('div', { class: 'body clamp' }, t.comments[0]?.body || ''))
              )
            )
          )
        )
      );
    } catch (e) {
      document.getElementById('rb-cp-list')?.replaceChildren(el('p', { class: 'error' }, e.message));
    }
  }

  async function load() {
    try {
      const data = await api('/api/threads?page=' + encodeURIComponent(PAGE));
      state.threads = data.threads;
      highlight();
      const open = state.threads.filter((t) => t.status === 'open').length;
      const count = document.getElementById('rb-count');
      if (count) count.textContent = open ? String(open) : '';
      if (state.panelMode === 'comments') renderPanel();
      renderPop();
    } catch (e) {
      if (e instanceof AuthError) {
        state.anon = true;
        if (state.panelMode === 'comments') renderPanel();
        return;
      }
      if (state.panelMode === 'comments') panel.replaceChildren(el('div', { class: 'cp-head' }, el('span', { class: 'cp-title' }, 'Comments')), el('p', { class: 'error pad' }, e.message));
    }
  }

  const fab = el('button', { class: 'rb-fab', type: 'button', hidden: true }, icon('messagePlus'), 'Comment');
  pageEl.append(fab);
  let pendingSel = null;
  fab.addEventListener('mousedown', (e) => e.preventDefault());
  fab.addEventListener('click', () => {
    if (state.anon) return login();
    if (pendingSel) openPop(pendingSel.block, { start: pendingSel.start, end: pendingSel.end });
  });

  function checkSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      fab.hidden = true;
      return;
    }
    const range = sel.getRangeAt(0);
    const anchor = range.commonAncestorContainer;
    const anchorEl = anchor.nodeType === 1 ? anchor : anchor.parentElement;
    if (!article.contains(anchor) || anchorEl?.closest('.mermaid')) {
      fab.hidden = true;
      return;
    }
    const nodes = textNodes();
    const full = fullText(nodes);
    let start = offsetOf(range.startContainer, range.startOffset, nodes);
    let end = offsetOf(range.endContainer, range.endOffset, nodes);
    while (start < end && /\s/.test(full[start])) start++;
    while (end > start && /\s/.test(full[end - 1])) end--;
    const block = blockOf(range.startContainer);
    if (!block || end <= start || end - start > 1000) {
      fab.hidden = true;
      return;
    }
    pendingSel = { block, start, end };
    const rect = range.getBoundingClientRect();
    const pr = pageEl.getBoundingClientRect();
    fab.style.top = `${rect.top - pr.top - 42}px`;
    fab.style.left = `${rect.left - pr.left + rect.width / 2}px`;
    fab.hidden = false;
  }

  document.addEventListener('mouseup', (e) => {
    if (pop.contains(e.target) || panel.contains(e.target) || fab.contains(e.target) || hoverBtn.contains(e.target)) return;
    setTimeout(checkSelection, 0);
  });
  article.addEventListener('click', (e) => {
    const mark = e.target.closest('mark.rb-hl');
    if (!mark || !window.getSelection()?.isCollapsed) return;
    const block = blockOf(mark);
    if (block) openPop(block, null);
  });

  let resizeTimer;
  function relayout() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      placeBadges();
      positionPop();
      if (hoverBlock) setHover(hoverBlock);
    }, 160);
  }
  window.addEventListener('resize', relayout);
  window.addEventListener('load', relayout);
  new ResizeObserver(relayout).observe(article);

  load();

  function setupScrollSpy() {
    const links = [...document.querySelectorAll('.rail-toc a')];
    if (!links.length || !canvas) return;
    const targets = links.map((a) => document.getElementById(a.dataset.id)).filter(Boolean);
    const update = () => {
      const top = canvas.getBoundingClientRect().top + 90;
      let current = targets[0];
      for (const h of targets) if (h.getBoundingClientRect().top < top) current = h;
      links.forEach((a) => a.classList.toggle('active', current && a.dataset.id === current.id));
    };
    canvas.addEventListener('scroll', update, { passive: true });
    update();
  }

  function setupSpaceSwitch() {
    const wrap = document.querySelector('.space-switch');
    if (!wrap) return;
    const btn = wrap.querySelector('button.space');
    const menu = wrap.querySelector('.space-menu');
    btn.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
    });
    document.addEventListener('mousedown', (e) => {
      if (!menu.hidden && !wrap.contains(e.target)) menu.hidden = true;
    });
  }

  function setupMeMenu(btn, d) {
    const logout = el('button', { class: 'menu-item', type: 'button' }, 'Гарах');
    logout.addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', redirect: 'manual' });
        await fetch('/cdn-cgi/access/logout', { credentials: 'same-origin', redirect: 'manual' });
      } catch {}
      location.href = d.teamDomain ? `https://${d.teamDomain}/cdn-cgi/access/logout` : '/';
    });
    const menu = el(
      'div',
      { class: 'me-menu', role: 'menu', hidden: true },
      el('div', { class: 'me-email' }, d.email),
      el('div', { class: 'me-role' }, d.editor ? 'Merge хийх эрхтэй' : 'Уншигч, comment бичигч'),
      logout
    );
    btn.after(menu);
    btn.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
    });
    document.addEventListener('mousedown', (e) => {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) menu.hidden = true;
    });
  }

  function setupFind() {
    const input = document.getElementById('rb-find');
    if (!input) return;
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      const tree = document.querySelector('.tree');
      tree.classList.toggle('filtering', !!q);
      tree.querySelectorAll('li').forEach((li) => {
        li.classList.remove('match', 'match-parent');
      });
      if (!q) return;
      tree.querySelectorAll('li').forEach((li) => {
        const a = li.querySelector(':scope > a, :scope > .nav-row > a');
        if (a && a.textContent.toLowerCase().includes(q)) {
          li.classList.add('match');
          let p = li.parentElement.closest('li');
          while (p) {
            p.classList.add('match-parent');
            p = p.parentElement.closest('li');
          }
        }
      });
      tree.querySelectorAll('.nav-group').forEach((g) => g.classList.toggle('no-match', !g.querySelector('li.match')));
    });
  }

  async function renderAllPage() {
    const host = document.getElementById('rb-all');
    if (!host) return;
    try {
      const { threads } = await api('/api/threads');
      if (!threads.length) {
        host.replaceChildren(el('p', { class: 'muted' }, 'Одоогоор comment алга.'));
        return;
      }
      const byPage = new Map();
      for (const t of threads) {
        if (!byPage.has(t.page)) byPage.set(t.page, []);
        byPage.get(t.page).push(t);
      }
      host.replaceChildren(
        ...[...byPage.entries()].map(([page, list]) =>
          el(
            'section',
            { class: 'all-page' },
            el('h2', {}, el('a', { href: pageUrl(page) }, page), el('span', { class: 'pill' }, String(list.filter((t) => t.status === 'open').length))),
            list.map((t) =>
              el(
                'div',
                { class: 'thread' + (t.status === 'resolved' ? ' is-resolved' : '') },
                t.kind !== 'page' ? el('div', { class: 'quote' }, t.quote) : null,
                t.comments.map((c) =>
                  el('div', { class: 'comment' }, avatar(c.author), el('div', { class: 'comment-main' }, el('div', { class: 'meta' }, el('strong', {}, shortName(c.author)), el('span', {}, ago(c.created_at))), el('div', { class: 'body' }, c.body)))
                ),
                t.status === 'resolved' ? el('div', { class: 'note ok' }, icon('check'), 'Шийдсэн') : null
              )
            )
          )
        )
      );
    } catch (e) {
      host.replaceChildren(e instanceof AuthError ? loginBox('Comment харахын тулд нэвтэрнэ үү', 'Имэйлээр ирэх кодоор нэвтэрнэ.') : el('p', { class: 'error' }, e.message));
    }
  }

  function setupSearch() {
    const trigger = document.querySelector('.search-trigger');
    let index = null;
    let modal = null;
    let active = 0;
    let results = [];

    async function ensureIndex() {
      if (!index) index = await loadIndexes();
      return index;
    }

    function snippet(text, q) {
      const i = text.toLowerCase().indexOf(q);
      if (i === -1) return text.slice(0, 120);
      const s = Math.max(0, i - 50);
      return (s ? '…' : '') + text.slice(s, i + q.length + 80) + '…';
    }

    function highlightText(text, q) {
      const frag = document.createDocumentFragment();
      const lower = text.toLowerCase();
      let pos = 0;
      let i;
      while (q && (i = lower.indexOf(q, pos)) !== -1) {
        frag.append(text.slice(pos, i), el('mark', {}, text.slice(i, i + q.length)));
        pos = i + q.length;
      }
      frag.append(text.slice(pos));
      return frag;
    }

    function render(q) {
      const box = modal.querySelector('.search-results');
      if (!q) {
        box.replaceChildren(el('div', { class: 'search-hint' }, 'Гарчиг, агуулгаас хайна. ↑↓ сонгох, Enter нээх, Esc хаах.'));
        return;
      }
      if (!results.length) {
        box.replaceChildren(el('div', { class: 'search-hint' }, 'Олдсонгүй.'));
        return;
      }
      box.replaceChildren(
        ...results.map((r, i) =>
          el(
            'a',
            { class: 'search-item' + (i === active ? ' active' : ''), href: r.url },
            el('div', { class: 'si-title' }, icon('file'), el('span', {}, highlightText(r.title, q))),
            el('div', { class: 'si-path' }, [r.space, r.group].filter(Boolean).join(' · ')),
            el('div', { class: 'si-snip' }, highlightText(r.snip, q))
          )
        )
      );
    }

    async function search(q) {
      q = q.trim().toLowerCase();
      active = 0;
      results = [];
      if (q) {
        const data = await ensureIndex();
        for (const p of data) {
          const inTitle = p.t.toLowerCase().includes(q);
          const heading = p.h.find((h) => h.toLowerCase().includes(q));
          const inText = p.x.toLowerCase().includes(q);
          if (!inTitle && !heading && !inText) continue;
          results.push({
            url: p.u,
            title: p.t,
            group: p.g,
            space: p.s,
            snip: heading && !inTitle ? heading : snippet(p.x, q),
            score: (inTitle ? 3 : 0) + (heading ? 2 : 0) + (inText ? 1 : 0),
          });
        }
        results.sort((a, b) => b.score - a.score);
        results = results.slice(0, 20);
      }
      render(q);
    }

    function open() {
      if (!modal) {
        const input = el('input', { class: 'search-input', type: 'search', placeholder: 'Хайх…', autocomplete: 'off' });
        modal = el(
          'div',
          { class: 'search-modal', onclick: (e) => e.target === modal && close() },
          el('div', { class: 'search-box' }, el('div', { class: 'search-field' }, icon('search'), input, el('kbd', {}, 'Esc')), el('div', { class: 'search-results' }))
        );
        input.addEventListener('input', () => search(input.value));
        input.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!results.length) return;
            active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
            render(input.value.trim().toLowerCase());
            modal.querySelector('.search-item.active')?.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'Enter' && results[active]) {
            location.href = results[active].url;
          } else if (e.key === 'Escape') close();
        });
        document.body.append(modal);
        render('');
      }
      modal.hidden = false;
      const input = modal.querySelector('.search-input');
      input.focus();
      input.select();
      ensureIndex();
    }

    function close() {
      if (modal) modal.hidden = true;
    }

    trigger?.addEventListener('click', open);
    document.addEventListener('keydown', (e) => {
      const typing = /input|textarea/i.test(document.activeElement?.tagName || '');
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        open();
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        open();
      }
    });
  }
})();
