export const ICONS = {
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  messagePlus: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  reopen: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  enter: '<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
  filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  draft: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M18 6V5"/><path d="M18 11v-1"/><path d="M6 9v12"/>',
  review: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M6 9v12"/>',
  merged: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  archived: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  zoomIn: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6"/><path d="M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  left: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
};

export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', 'ico');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name];
  return s;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : String(c));
  }
  return node;
}

export function ago(iso) {
  const d = new Date(iso);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'саяхан';
  if (s < 3600) return `${Math.floor(s / 60)} мин өмнө`;
  if (s < 86400) return `${Math.floor(s / 3600)} цагийн өмнө`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} өдрийн өмнө`;
  return (iso || '').slice(0, 10);
}

export const pageUrl = (file) => '/' + file.replace(/(^|\/)README\.md$/i, '$1').replace(/\.md$/i, '');

export const srcUrl = (key) => {
  const i = key.indexOf('/');
  return `/${key.slice(0, i)}/src-md/${key.slice(i + 1)}`;
};

export const isSpecialPage = (page) => !page || page.startsWith('__');

let indexPromise = null;
export function loadIndexes() {
  if (!indexPromise) {
    const ids = (document.body.dataset.spaces || '').split(',').filter(Boolean);
    indexPromise = Promise.all(
      ids.map((id) =>
        fetch(`/${id}/search.json`, { credentials: 'same-origin', redirect: 'manual' })
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => [])
      )
    ).then((lists) => lists.flat());
  }
  return indexPromise;
}
export const initials = (email) => (email || '?').slice(0, 1).toUpperCase();
export const shortName = (email) => (email || '').split('@')[0];
export const avatar = (email) => el('span', { class: 'avatar', title: email }, initials(email));

export const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

export class AuthError extends Error {}

export async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, ...opts });
  if (res.type === 'opaqueredirect' || res.status === 0 || res.status === 401) throw new AuthError('Нэвтрэх шаардлагатай.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export function login() {
  location.href = '/api/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash);
}

export function loginBox(title, text) {
  const box = emptyState(title, text);
  box.append(el('button', { class: 'btn primary login-cta', type: 'button', onclick: login }, 'Нэвтрэх'));
  return box;
}

let mePromise = null;
export function me() {
  if (!mePromise) mePromise = api('/api/me').catch(() => ({ email: '', editor: false }));
  return mePromise;
}

export function textBox({ placeholder, onSend, label = 'Илгээх', rows = 2 }) {
  const box = el('textarea', { rows, placeholder, maxlength: 4000 });
  const submit = el('button', { class: 'btn submit', type: 'button', disabled: true }, label, el('span', { class: 'enter' }, icon('enter')));
  box.addEventListener('input', () => {
    submit.disabled = !box.value.trim();
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight, 220)}px`;
  });
  const send = async () => {
    const body = box.value.trim();
    if (!body) return box.focus();
    submit.disabled = true;
    try {
      await onSend(body);
      box.value = '';
    } catch (e) {
      alert(e.message);
      submit.disabled = false;
    }
  };
  submit.addEventListener('click', send);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
  });
  return { box, submit };
}

export function emptyState(title, text) {
  return el(
    'div',
    { class: 'empty' },
    el('div', { class: 'empty-art' }, el('span', { class: 'l1' }), el('span', { class: 'l2' }), el('span', { class: 'card' })),
    el('div', { class: 'empty-title' }, title),
    el('p', {}, text)
  );
}
