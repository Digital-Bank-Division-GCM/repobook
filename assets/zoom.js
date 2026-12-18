import { el, icon } from './ui.js';

const MIN = 0.05;
const MAX = 8;

function svgUrl(svg) {
  const copy = svg.cloneNode(true);
  const vb = svg.viewBox?.baseVal;
  const w = vb && vb.width ? vb.width : svg.getBoundingClientRect().width;
  const h = vb && vb.height ? vb.height : svg.getBoundingClientRect().height;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(Math.round(w)));
  copy.setAttribute('height', String(Math.round(h)));
  copy.style.maxWidth = 'none';
  const blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' });
  return URL.createObjectURL(blob);
}

export function initZoom(article) {
  if (!article) return;
  let box = null;
  let stage = null;
  let img = null;
  let level = null;
  let caption = null;
  let link = null;
  let closeBtn = null;
  let blobUrl = null;
  let lastFocus = null;
  let s = 1;
  let x = 0;
  let y = 0;
  let fitScale = 1;
  let atFit = true;
  let drag = null;
  let pinch = null;
  const pointers = new Map();

  function natural() {
    return { w: img.naturalWidth || 1200, h: img.naturalHeight || 800 };
  }

  function apply() {
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    level.textContent = `${Math.round(s * 100)}%`;
  }

  function fit() {
    const r = stage.getBoundingClientRect();
    const { w, h } = natural();
    img.style.width = `${w}px`;
    img.style.height = `${h}px`;
    fitScale = Math.min((r.width - 48) / w, (r.height - 48) / h, 1);
    s = fitScale;
    x = (r.width - w * s) / 2;
    y = (r.height - h * s) / 2;
    atFit = true;
    apply();
  }

  function zoomAt(factor, cx, cy) {
    const next = Math.min(MAX, Math.max(MIN, s * factor));
    const k = next / s;
    x = cx - (cx - x) * k;
    y = cy - (cy - y) * k;
    s = next;
    atFit = false;
    apply();
  }

  function zoomCenter(factor) {
    const r = stage.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  }

  function actual() {
    zoomCenter(1 / s);
  }

  function build() {
    const btn = (name, title, fn) => el('button', { class: 'rb-zoom-btn', type: 'button', title, 'aria-label': title, onclick: fn }, icon(name));
    img = el('img', { class: 'rb-zoom-img', alt: '', draggable: 'false' });
    stage = el('div', { class: 'rb-zoom-stage' }, img);
    level = el('span', { class: 'rb-zoom-level' });
    caption = el('span', { class: 'rb-zoom-caption' });
    link = el('a', { class: 'rb-zoom-btn', target: '_blank', rel: 'noopener', title: 'Шинэ цонхонд нээх', 'aria-label': 'Шинэ цонхонд нээх' }, icon('external'));
    closeBtn = btn('x', 'Хаах (Esc)', close);
    const tools = el(
      'div',
      { class: 'rb-zoom-tools' },
      btn('zoomOut', 'Жижигрүүлэх (−)', () => zoomCenter(1 / 1.25)),
      level,
      btn('zoomIn', 'Томруулах (+)', () => zoomCenter(1.25)),
      btn('fit', 'Дэлгэцэнд багтаах (0)', fit),
      el('button', { class: 'rb-zoom-btn rb-zoom-one', type: 'button', title: 'Бодит хэмжээ', 'aria-label': 'Бодит хэмжээ', onclick: actual }, '1:1'),
      link,
      closeBtn
    );
    const bar = el('div', { class: 'rb-zoom-bar' }, caption, tools);
    box = el('div', { class: 'rb-zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Зургийг томоор харах', hidden: true }, bar, stage);
    document.body.append(box);
    img.addEventListener('load', fit);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('dblclick', onDouble);
    window.addEventListener('resize', () => {
      if (!box.hidden && atFit) fit();
    });
  }

  function open(src, alt, href) {
    if (!box) build();
    lastFocus = document.activeElement;
    caption.textContent = alt;
    link.href = href || src;
    link.hidden = !href && src.startsWith('blob:');
    box.hidden = false;
    document.body.classList.add('rb-zoom-open');
    img.alt = alt;
    img.src = src;
    closeBtn.focus();
  }

  function close() {
    if (!box || box.hidden) return;
    box.hidden = true;
    document.body.classList.remove('rb-zoom-open');
    img.removeAttribute('src');
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    }
    pointers.clear();
    drag = null;
    pinch = null;
    lastFocus?.focus?.();
  }

  function onWheel(e) {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const step = e.deltaMode === 1 ? 0.05 : 0.0015;
    zoomAt(Math.exp(-e.deltaY * step), e.clientX - r.left, e.clientY - r.top);
  }

  function onDown(e) {
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, ox: x, oy: y, moved: 0, target: e.target };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s };
      drag = null;
    }
    stage.classList.add('grabbing');
  }

  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const r = stage.getBoundingClientRect();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((pinch.s * d) / pinch.d / s, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
    x = drag.ox + dx;
    y = drag.oy + dy;
    if (drag.moved > 3) atFit = false;
    apply();
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && pointers.size === 0) {
      const closeIt = drag.moved < 4 && drag.target === stage;
      drag = null;
      if (closeIt) close();
    }
    if (pointers.size === 0) stage.classList.remove('grabbing');
  }

  function onDouble(e) {
    if (e.target !== img) return;
    const r = stage.getBoundingClientRect();
    if (atFit) zoomAt(Math.max(1, fitScale * 2) / s, e.clientX - r.left, e.clientY - r.top);
    else fit();
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (!box || box.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === '+' || e.key === '=') {
        zoomCenter(1.25);
      } else if (e.key === '-' || e.key === '_') {
        zoomCenter(1 / 1.25);
      } else if (e.key === '0') {
        fit();
      }
    },
    true
  );

  article.addEventListener('click', (e) => {
    if (document.body.classList.contains('mode-edit')) return;
    if (!window.getSelection()?.isCollapsed) return;
    const pic = e.target.closest('img');
    if (pic && article.contains(pic) && !pic.closest('a')) {
      e.preventDefault();
      open(pic.currentSrc || pic.src, pic.alt || '', pic.currentSrc || pic.src);
      return;
    }
    const svg = e.target.closest('.mermaid svg');
    if (svg && article.contains(svg)) {
      e.preventDefault();
      blobUrl = svgUrl(svg);
      open(blobUrl, '', '');
    }
  });
}
