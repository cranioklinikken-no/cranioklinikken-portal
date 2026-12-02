import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_KEY, CLINIC } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/* ---------- state ---------- */
const state = {
  session: null,
  me: null,          // row from cranio_members
  checked: false,    // membership checked
  data: { info: [], links: [], meetings: [], posts: [], members: [], settings: {}, reads: [], howto: [], contacts: [] },
  rooms: { status: 'idle', items: [], date: null },
  revealed: new Set(),
  justRead: new Set(),
  installPrompt: null,
  editing: null,     // id of row being edited
  open: new Set(),   // open "add" forms
  login: { step: 'email', email: '', busy: false },
};

/* ---------- tiny DOM helpers (all user text goes in as text nodes) ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style') el.style.cssText = v; // CSSOM, so the strict CSP (no inline style attributes) allows it
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  doc: '<path d="M7 3.5h7l4.5 4.5v12.5h-11.5z"/><path d="M14 3.5V8h4.5M9.5 13h6M9.5 16.5h6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16.5 6.5l2.5 2.5M14.5 8.5l2 2"/>',
  board: '<path d="M4 5.5h16v10.5H9l-5 4z"/>',
  people: '<circle cx="9" cy="9" r="3.5"/><path d="M2.5 20c.7-3.6 3.3-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><circle cx="17" cy="8" r="2.6"/><path d="M17 13c2.4 0 4.1 1.6 4.6 4.3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  room: '<path d="M4 20.5V4.5h11v16M15 8.5h5v12M2.5 20.5h19"/><circle cx="12" cy="13" r=".6"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 5.5V14A1.5 1.5 0 0 0 6 15.5h2.5"/>',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}
function logo(size = 32) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('viewBox', '0 0 32 32'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<circle cx="16" cy="16" r="14" fill="none" stroke="#C9A063" stroke-width="1.5"/><circle cx="16" cy="16" r="6.5" fill="none" stroke="#C9A063" stroke-width="1.5"/>';
  return s;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

const safeHref = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };
const firstName = (n) => (n || '').trim().split(/\s+/)[0] || '';
const initials = (n) => (n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const TZ = 'Europe/Oslo';
const fmt = (opts) => new Intl.DateTimeFormat('nb-NO', { timeZone: TZ, ...opts });
const fDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fMon = fmt({ month: 'short' });
const fDate = fmt({ day: 'numeric' });
const fTime = fmt({ hour: '2-digit', minute: '2-digit' });
const fShort = fmt({ day: 'numeric', month: 'short' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function greeting() {
  const hr = Number(fmt({ hour: '2-digit', hour12: false }).format(new Date()));
  return hr < 10 ? 'God morgen' : hr < 17 ? 'God dag' : 'God kveld';
}
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- data ---------- */
async function loadAll() {
  const since = new Date(Date.now() - 45 * 864e5).toISOString();
  const [info, links, meetings, posts, members, settings, reads, howto, contacts] = await Promise.all([
    sb.from('cranio_info').select('*').order('sort').order('label'),
    sb.from('cranio_links').select('*').order('sort').order('title'),
    sb.from('cranio_meetings').select('*').gte('starts_at', since).order('starts_at'),
    sb.from('cranio_posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(60),
    sb.from('cranio_members').select('*').order('name'),
    sb.from('cranio_settings').select('*'),
    sb.from('cranio_post_reads').select('post_id,email'),
    sb.from('cranio_howto').select('*').order('urgent', { ascending: false }).order('sort'),
    sb.from('cranio_contacts').select('*').order('emergency', { ascending: false }).order('sort'),
  ]);
  for (const r of [info, links, meetings, posts, members, settings, reads, howto, contacts]) if (r.error) throw r.error;
  state.data = {
    info: info.data, links: links.data, meetings: meetings.data, posts: posts.data,
    members: members.data, reads: reads.data, howto: howto.data, contacts: contacts.data,
    settings: Object.fromEntries(settings.data.map((s) => [s.key, s.value])),
  };
}

async function checkMembership() {
  const email = state.session?.user?.email?.toLowerCase();
  const { data, error } = await sb.from('cranio_members').select('*').eq('email', email).eq('active', true).maybeSingle();
  if (error && error.code !== 'PGRST116') console.warn(error);
  state.me = data || null;
  state.checked = true;
  if (state.me) { await loadAll(); loadRooms(); }
}

async function loadRooms() {
  state.rooms = { ...state.rooms, status: 'loading' };
  try {
    const { data } = await sb.auth.getSession();
    const res = await fetch('/api/rom-i-dag', { headers: { Authorization: 'Bearer ' + data.session.access_token } });
    const body = await res.json();
    state.rooms = res.ok ? { status: 'ok', items: body.items, date: body.date } : { status: 'error', items: [], message: body.error };
  } catch { state.rooms = { status: 'error', items: [] }; }
  render();
}

const isRead = (p) => state.data.reads.some((r) => r.post_id === p.id && r.email === state.me.email);
const unreadPosts = () => state.data.posts.filter((p) => !isRead(p) && p.author_email !== state.me.email);
async function markPostsRead() {
  const rows = unreadPosts().map((p) => ({ post_id: p.id, email: state.me.email }));
  if (!rows.length) return;
  const { error } = await sb.from('cranio_post_reads').upsert(rows, { onConflict: 'post_id,email', ignoreDuplicates: true });
  if (!error) state.data.reads.push(...rows);
}

async function mutate(promise, okMsg) {
  const { error } = await promise;
  if (error) { toast('Noe gikk galt: ' + (error.message || 'ukjent feil')); return false; }
  await loadAll();
  state.editing = null;
  if (okMsg) toast(okMsg);
  render();
  return true;
}

/* ---------- routing ---------- */
const ROUTES = [
  { path: '/', label: 'Oversikt', icon: 'home', view: viewOverview },
  { path: '/kalender', label: 'Møter', icon: 'calendar', view: viewMeetings },
  { path: '/dokumenter', label: 'Dokumenter', icon: 'doc', view: viewDocs },
  { path: '/info', label: 'Praktisk info', icon: 'key', view: viewInfo },
  { path: '/oppslag', label: 'Oppslag', icon: 'board', view: viewPosts },
  { path: '/team', label: 'Terapeuter', icon: 'people', view: viewTeam },
  { path: '/admin', label: 'Innstillinger', icon: 'settings', view: viewAdmin, admin: true },
];
const MOBILE = ['/', '/kalender', '/info', '/oppslag', '/dokumenter'];
const currentPath = () => (location.hash.replace(/^#/, '') || '/');
window.addEventListener('hashchange', () => { state.editing = null; state.justRead.clear(); render(); window.scrollTo(0, 0); });

/* ---------- render ---------- */
function render() {
  const app = document.getElementById('app');
  let view;
  if (!state.session) view = viewLogin();
  else if (!state.checked) view = h('div', { class: 'splash' }, h('div', { class: 'mark', 'aria-hidden': 'true' }));
  else if (!state.me) view = viewNoAccess();
  else view = viewShell();
  app.replaceChildren(view);
}

function viewShell() {
  const path = currentPath();
  const admin = !!state.me.is_admin;
  const routes = ROUTES.filter((r) => !r.admin || admin);
  const route = routes.find((r) => r.path === path) || routes[0];
  document.title = `${route.label} · ${CLINIC.name}`;
  const unread = route.path === '/oppslag' ? 0 : unreadPosts().length;
  const badge = (r) => r.path === '/oppslag' && unread ? h('span', { class: 'badge', 'aria-label': unread + ' uleste' }, String(unread)) : null;
  const navLink = (r) => h('a', { href: '#' + r.path, 'aria-current': r === route ? 'page' : null }, icon(r.icon), r.label, badge(r));

  return h('div', { class: 'shell' },
    h('aside', { class: 'side' },
      h('div', { class: 'brand' }, logo(34), h('div', null, h('div', { class: 'brand-name' }, CLINIC.name), h('div', { class: 'brand-sub' }, 'Terapeutportal'))),
      h('nav', { class: 'nav', 'aria-label': 'Hovedmeny' }, routes.map(navLink)),
      h('div', { class: 'side-foot' }, 'Innlogget som', h('br'), h('strong', null, state.me.name), ' · ',
        h('button', { class: 'linkish', type: 'button', onClick: signOut }, 'Logg ut')),
    ),
    h('main', { class: 'main', id: 'main' },
      h('div', { class: 'mobile-head' },
        h('div', { class: 'brand' }, logo(28), h('span', { class: 'brand-name' }, CLINIC.name)),
        h('div', null,
          admin ? h('a', { href: '#/admin', class: 'btn quiet small', 'aria-label': 'Innstillinger' }, icon('settings')) : null,
          h('button', { class: 'btn quiet small', type: 'button', onClick: signOut }, 'Logg ut'))),
      route.view(),
    ),
    h('nav', { class: 'tabbar', 'aria-label': 'Meny' },
      routes.filter((r) => MOBILE.includes(r.path)).map((r) =>
        h('a', { href: '#' + r.path, 'aria-current': r === route ? 'page' : null }, h('span', { class: 'tab-ico' }, icon(r.icon), badge(r)), r.path === '/info' ? 'Info' : r.label))),
  );
}

function pageHead(title, lede, extra) {
  return h('header', { class: 'page-head' },
    h('div', null, h('h1', null, title), lede ? h('p', { class: 'lede' }, lede) : null), extra || null);
}

/* ---------- shared pieces ---------- */
function confirmDelete(onConfirm, label = 'Slett') {
  const b = h('button', { type: 'button', class: 'btn danger small' }, label);
  let armed = false, t;
  b.addEventListener('click', () => {
    if (!armed) { armed = true; b.classList.add('armed'); b.textContent = 'Sikker?'; t = setTimeout(() => { armed = false; b.classList.remove('armed'); b.textContent = label; }, 3500); return; }
    clearTimeout(t); onConfirm();
  });
  return b;
}

function buildForm(fields, values, onSubmit, onCancel, submitLabel = 'Lagre') {
  const form = h('form', { class: 'form' });
  for (const f of fields) {
    const id = 'f-' + f.name + '-' + Math.random().toString(36).slice(2, 7);
    const v = values?.[f.name];
    if (f.type === 'checkbox') {
      form.append(h('label', { class: 'check' + (f.full ? ' full' : '') }, h('input', { type: 'checkbox', name: f.name, checked: !!v }), f.label));
      continue;
    }
    let control;
    if (f.type === 'textarea') control = h('textarea', { class: 'input', id, name: f.name, required: f.required, placeholder: f.placeholder }, v ?? '');
    else if (f.type === 'select') control = h('select', { class: 'input', id, name: f.name }, f.options.map((o) => h('option', { value: o, selected: o === v ? true : null }, o)));
    else control = h('input', { class: 'input', id, name: f.name, type: f.type || 'text', required: f.required, placeholder: f.placeholder, value: v ?? '', inputmode: f.inputmode });
    form.append(h('div', { class: 'field' + (f.full ? ' full' : '') }, h('label', { for: id }, f.label), control));
  }
  form.append(h('div', { class: 'buttons' },
    onCancel ? h('button', { type: 'button', class: 'btn quiet', onClick: onCancel }, 'Avbryt') : null,
    h('button', { type: 'submit', class: 'btn' }, submitLabel)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      out[f.name] = f.type === 'checkbox' ? el.checked : el.value.trim();
    }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    const ok = await onSubmit(out);
    if (ok === false) btn.disabled = false;
  });
  return form;
}

function addToggle(key, label) {
  return h('button', { type: 'button', class: 'btn ghost small', 'aria-expanded': state.open.has(key) ? 'true' : 'false',
    onClick: () => { state.open.has(key) ? state.open.delete(key) : state.open.add(key); render(); } }, state.open.has(key) ? 'Lukk' : label);
}

async function copy(text, what = 'Kopiert') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Kunne ikke kopiere'); }
}

function secretBlock(item, big = true) {
  const shown = !item.is_secret || state.revealed.has(item.id);
  const masked = '• '.repeat(Math.min(Math.max(item.value.length, 4), 6)).trim();
  return h('div', { class: 'secret' },
    h('div', { style: 'min-width:0' },
      h('div', { class: 'k' }, item.label, item.note ? ' · ' + item.note : '', item.is_secret && item.updated_at ? ' · endret ' + fShort.format(new Date(item.updated_at)) : ''),
      h('div', { class: 'v' + (big && item.value.length <= 10 ? '' : ' small') }, shown ? item.value : masked)),
    h('div', { class: 'actions' },
      item.is_secret ? h('button', { type: 'button', class: 'btn ghost small', onClick: () => { state.revealed.has(item.id) ? state.revealed.delete(item.id) : state.revealed.add(item.id); render(); } }, shown ? 'Skjul' : 'Vis') : null,
      h('button', { type: 'button', class: 'btn quiet small', 'aria-label': 'Kopier ' + item.label, onClick: () => copy(item.value, item.label + ' kopiert') }, icon('copy'))));
}

function meetingRow(m, isNext) {
  const d = new Date(m.starts_at);
  const end = m.ends_at ? '–' + fTime.format(new Date(m.ends_at)) : '';
  const agenda = safeHref(m.agenda_url);
  return h('div', { class: 'meeting' },
    h('div', { class: 'date-chip' + (isNext ? ' next' : '') }, h('div', { class: 'm' }, fMon.format(d).replace('.', '')), h('div', { class: 'd' }, fDate.format(d))),
    h('div', { style: 'min-width:0;flex:1' },
      h('div', { class: 't' }, m.title),
      h('div', { class: 's' }, cap(fmt({ weekday: 'long' }).format(d)), ' kl. ', fTime.format(d), end, m.location ? ' · ' + m.location : '',
        agenda ? [' · ', h('a', { href: agenda, target: '_blank', rel: 'noopener' }, 'Agenda')] : null,
        ' · ', h('a', { href: gcalLink(m), target: '_blank', rel: 'noopener' }, 'Legg i kalender'))));
}

function gcalLink(m) {
  const z = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = m.starts_at, end = m.ends_at || new Date(new Date(m.starts_at).getTime() + 3600e3).toISOString();
  const p = new URLSearchParams({ action: 'TEMPLATE', text: m.title, dates: `${z(start)}/${z(end)}`, location: m.location || CLINIC.address, details: m.notes || '' });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

function linkRow(l, admin) {
  const href = safeHref(l.url);
  const main = h('a', { class: 'row', href: href || '#', target: '_blank', rel: 'noopener', style: 'flex:1;border:0' },
    h('span', { class: 'row-title' }, l.title), h('span', { class: 'row-meta' }, l.kind));
  if (!admin) return h('div', { class: 'row', style: 'padding:0' }, main);
  return h('div', { class: 'row', style: 'padding:0' }, main, h('div', { class: 'end' },
    confirmDelete(() => mutate(sb.from('cranio_links').delete().eq('id', l.id), 'Lenken er fjernet'))));
}

function postCard(p) {
  const mine = p.author_email === state.me.email;
  const canDelete = mine || state.me.is_admin;
  const isNew = !mine && (!isRead(p) || state.justRead.has(p.id));
  let readInfo = null;
  if (mine || state.me.is_admin) {
    const team = state.data.members.filter((m) => m.active && m.email !== p.author_email);
    const readers = team.filter((m) => state.data.reads.some((r) => r.post_id === p.id && r.email === m.email));
    readInfo = h('span', { class: 'read-info', title: readers.length ? 'Lest av: ' + readers.map((m) => m.name).join(', ') : 'Ingen har lest ennå' },
      `Lest av ${readers.length} av ${team.length}`);
  }
  return h('article', { class: 'post' + (p.pinned ? ' pinned' : '') },
    h('div', { class: 't' }, p.title,
      isNew ? h('span', { class: 'pill new' }, 'Ny') : null,
      p.pinned ? h('span', { class: 'pill' }, 'Festet') : null),
    p.body ? h('div', { class: 'b' }, p.body) : null,
    h('div', { class: 'by' }, h('span', null, (p.author_name || p.author_email) + ' · ' + fShort.format(new Date(p.created_at)), readInfo ? ' · ' : null, readInfo),
      canDelete ? confirmDelete(() => mutate(sb.from('cranio_posts').delete().eq('id', p.id), 'Oppslaget er slettet')) : null));
}

const hhmm = (local) => String(local || '').slice(11, 16);
function roomTodayCard() {
  const room = romkalender();
  const roomHref = room && safeHref(room.url);
  const R = state.rooms;
  const nowLocal = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'medium' }).format(new Date()).replace(' ', 'T');
  const entry = (it) => {
    const now = it.start <= nowLocal && nowLocal < it.end;
    return h('li', { class: 'slot' + (now ? ' now' : '') },
      h('span', { class: 'slot-time' }, hhmm(it.start) + '–' + hhmm(it.end)),
      h('span', { class: 'slot-name' }, it.name), now ? h('span', { class: 'pill now' }, 'Nå') : null);
  };
  const column = (key, label) => {
    const list = R.items.filter((it) => it.room === key);
    return h('div', { class: 'room-col' }, h('h3', null, label),
      list.length ? h('ul', null, list.map(entry)) : h('p', { class: 'free' }, 'Ledig hele dagen'));
  };
  const unplaced = R.items.filter((it) => !it.room);
  let body;
  if (R.status === 'loading' || R.status === 'idle') body = h('p', { class: 'muted' }, 'Henter dagens rom …');
  else if (R.status === 'error') body = h('p', { class: 'muted' }, R.message || 'Romoversikten er ikke tilgjengelig akkurat nå.', ' ',
    h('button', { type: 'button', class: 'linkish', onClick: loadRooms }, 'Prøv igjen'));
  else body = [h('div', { class: 'room-cols' }, column('maxilla', 'Maxilla'), column('mandibula', 'Mandibula')),
    unplaced.length ? h('p', { class: 'muted', style: 'margin:0' }, 'Uten rom: ', unplaced.map((it) => `${it.name} ${hhmm(it.start)}–${hhmm(it.end)}`).join(' · ')) : null];
  return h('section', { class: 'card room-card', 'aria-labelledby': 'c-room' },
    h('div', { class: 'card-head' }, h('h2', { id: 'c-room' }, 'Rom i dag'), icon('room')),
    body,
    roomHref ? h('a', { class: 'btn ghost', href: roomHref, target: '_blank', rel: 'noopener' }, 'Book eller endre i romkalenderen') : null);
}

function helpCard() {
  const urgent = state.data.contacts.filter((c) => c.emergency);
  const howto = state.data.howto.slice(0, 5);
  return h('section', { class: 'card', 'aria-labelledby': 'c-help' },
    h('div', { class: 'card-head' }, h('h2', { id: 'c-help' }, 'Hva gjør jeg hvis …'), h('a', { href: '#/info' }, 'Alt →')),
    urgent.length ? h('div', { class: 'sos' }, urgent.map((c) =>
      h('a', { class: 'sos-btn', href: 'tel:' + (c.phone || '').replace(/\s/g, '') }, h('strong', null, c.phone), h('span', null, c.name)))) : null,
    howto.length ? h('div', { class: 'rows' }, howto.map((x) =>
      h('a', { class: 'row', href: '#/info' }, h('span', { class: 'row-title' }, x.title), x.urgent ? h('span', { class: 'pill urgent' }, 'Akutt') : h('span', { class: 'row-meta' }, '→')))) : null);
}

function installCard() {
  let dismissed = false;
  try { dismissed = localStorage.getItem('cranio-install-dismissed') === '1'; } catch {}
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (dismissed || standalone || !matchMedia('(max-width: 900px)').matches) return null;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const close = () => { try { localStorage.setItem('cranio-install-dismissed', '1'); } catch {} render(); };
  return h('section', { class: 'card install-card' },
    h('div', { class: 'card-head' }, h('h2', null, 'Legg portalen på hjemskjermen'),
      h('button', { type: 'button', class: 'btn quiet small', 'aria-label': 'Skjul', onClick: close }, '✕')),
    state.installPrompt
      ? h('button', { type: 'button', class: 'btn', onClick: async () => { state.installPrompt.prompt(); await state.installPrompt.userChoice; state.installPrompt = null; close(); } }, 'Installer som app')
      : h('p', { style: 'margin:0' }, ios
        ? 'Trykk på Del-ikonet nederst i Safari, og velg «Legg til på Hjem-skjerm». Da åpner portalen seg som en app, og dørkoden er to trykk unna.'
        : 'Åpne nettleserens meny (⋮) og velg «Installer app» eller «Legg til på startskjermen».'));
}

function personCard(m) {
  return h('div', { class: 'person' },
    h('div', { class: 'avatar', 'aria-hidden': 'true' }, initials(m.name)),
    h('div', { style: 'min-width:0' },
      h('div', { class: 'n' }, m.name),
      h('div', { class: 'r' }, m.role),
      h('div', null,
        m.phone ? h('a', { href: 'tel:' + m.phone.replace(/\s/g, '') }, m.phone) : null,
        m.phone ? ' · ' : null,
        h('a', { href: 'mailto:' + m.email }, 'E-post'))));
}

const upcoming = () => state.data.meetings.filter((m) => new Date(m.ends_at || m.starts_at) >= new Date(Date.now() - 3600e3));
const romkalender = () => state.data.links.find((l) => l.section === 'Rom');

/* ---------- views ---------- */
function viewOverview() {
  const { info, links, posts, members } = state.data;
  const secrets = info.filter((i) => i.is_secret);
  const primary = secrets[0] || info[0];
  const rest = info.filter((i) => i !== primary).slice(0, 4);
  const next = upcoming().slice(0, 3);
  const docs = links.filter((l) => l.section !== 'Rom').slice(0, 5);
  return h('div', { style: 'display:contents' },
    h('header', { class: 'page-head' },
      h('div', null, h('div', { class: 'eyebrow' }, cap(fDay.format(new Date()))), h('h1', null, `${greeting()}, ${firstName(state.me.name)}`))),
    installCard(),
    h('div', { class: 'grid' },
      h('section', { class: 'card', 'aria-labelledby': 'c-info' },
        h('div', { class: 'card-head' }, h('h2', { id: 'c-info' }, 'Praktisk info'), h('span', { class: 'pill' }, 'Kun for teamet')),
        primary ? secretBlock(primary) : h('div', { class: 'empty' }, 'Ingen info lagt inn ennå'),
        rest.length ? h('div', { class: 'facts' }, rest.map((i) => {
          const shown = !i.is_secret || state.revealed.has(i.id);
          return h('div', { class: 'fact' }, h('div', { class: 'k' }, i.label),
            h('div', { class: 'v' }, shown ? i.value : '••••'),
            i.is_secret ? h('button', { type: 'button', class: 'linkish', style: 'font-size:12.5px', onClick: () => { shown ? state.revealed.delete(i.id) : state.revealed.add(i.id); render(); } }, shown ? 'Skjul' : 'Vis') : null);
        })) : null,
        h('a', { href: '#/info', style: 'font-size:13.5px' }, 'All praktisk info →')),

      roomTodayCard(),

      helpCard(),

      h('section', { class: 'card', 'aria-labelledby': 'c-meet' },
        h('div', { class: 'card-head' }, h('h2', { id: 'c-meet' }, 'Kommende møter'), h('a', { href: '#/kalender' }, 'Alle møter →')),
        next.length ? next.map((m, i) => meetingRow(m, i === 0)) : h('div', { class: 'empty' }, 'Ingen møter i kalenderen')),

      h('section', { class: 'card', 'aria-labelledby': 'c-docs' },
        h('div', { class: 'card-head' }, h('h2', { id: 'c-docs' }, 'Dokumenter'), h('a', { href: '#/dokumenter' }, 'Alle →')),
        docs.length ? h('div', { class: 'rows' }, docs.map((l) => linkRow(l, false))) : h('div', { class: 'empty' }, 'Ingen lenker ennå')),

      h('section', { class: 'card', 'aria-labelledby': 'c-posts' },
        h('div', { class: 'card-head' }, h('h2', { id: 'c-posts' }, 'Oppslagstavle'), h('a', { href: '#/oppslag' }, '+ Nytt oppslag')),
        posts.length ? posts.slice(0, 3).map(postCard) : h('div', { class: 'empty' }, 'Ingen oppslag ennå')),

      h('section', { class: 'card', 'aria-labelledby': 'c-team' },
        h('div', { class: 'card-head' }, h('h2', { id: 'c-team' }, 'Terapeuter'), h('a', { href: '#/team' }, 'Kontaktinfo →')),
        h('div', { class: 'people', style: 'grid-template-columns:repeat(auto-fill,minmax(150px,1fr))' },
          members.filter((m) => m.active).slice(0, 8).map((m) =>
            h('div', { class: 'person' }, h('div', { class: 'avatar', 'aria-hidden': 'true' }, initials(m.name)),
              h('div', { style: 'min-width:0' }, h('div', { class: 'n' }, m.name), h('div', { class: 'r' }, m.role)))))),
    ));
}

function viewInfo() {
  const admin = state.me.is_admin;
  const fields = [
    { name: 'label', label: 'Hva er det?', required: true, placeholder: 'F.eks. Dørkode bakdør' },
    { name: 'value', label: 'Verdi', required: true },
    { name: 'note', label: 'Merknad (valgfritt)' },
    { name: 'sort', label: 'Rekkefølge', type: 'number', inputmode: 'numeric' },
    { name: 'is_secret', label: 'Skjult til man trykker «Vis»', type: 'checkbox', full: true },
  ];
  const clean = (v) => ({ ...v, note: v.note || null, sort: Number(v.sort) || 100, updated_at: new Date().toISOString() });

  return h('div', { style: 'display:contents' },
    pageHead('Praktisk info', 'Koder, rutiner og hva du gjør når noe uventet skjer. Synlig bare for innloggede i teamet.',
      admin ? addToggle('info', '+ Legg til') : null),
    admin && state.open.has('info') ? buildForm(fields, { is_secret: true, sort: 100 },
      (v) => mutate(sb.from('cranio_info').insert(clean(v)), 'Lagt til').then((ok) => { if (ok) { state.open.delete('info'); render(); } return ok; }),
      () => { state.open.delete('info'); render(); }) : null,
    h('section', { class: 'card' },
      state.data.info.length ? state.data.info.map((i) => state.editing === i.id
        ? buildForm(fields, i, (v) => mutate(sb.from('cranio_info').update(clean(v)).eq('id', i.id), 'Oppdatert'), () => { state.editing = null; render(); })
        : h('div', { style: 'display:flex;flex-direction:column;gap:6px' }, secretBlock(i),
          admin ? h('div', { style: 'display:flex;justify-content:flex-end;gap:4px' },
            h('button', { type: 'button', class: 'btn quiet small', onClick: () => { state.editing = i.id; render(); } }, 'Endre'),
            confirmDelete(() => mutate(sb.from('cranio_info').delete().eq('id', i.id), 'Slettet'))) : null))
        : h('div', { class: 'empty' }, 'Ingen info lagt inn ennå')),
    howtoSection(admin),
    contactsSection(admin));
}

function adminRowTools(key, onDelete) {
  return h('div', { class: 'row-tools' },
    h('button', { type: 'button', class: 'btn quiet small', onClick: () => { state.editing = key; render(); } }, 'Endre'),
    confirmDelete(onDelete));
}

function howtoSection(admin) {
  const fields = [
    { name: 'title', label: 'Hva skjer?', required: true, placeholder: 'En klient blir uvel', full: true },
    { name: 'body', label: 'Hva gjør du? (én linje per steg)', type: 'textarea', full: true },
    { name: 'sort', label: 'Rekkefølge', type: 'number', inputmode: 'numeric' },
    { name: 'urgent', label: 'Akutt (vises øverst, i rødt)', type: 'checkbox' },
  ];
  const clean = (v) => ({ ...v, sort: Number(v.sort) || 100, updated_at: new Date().toISOString() });
  return h('section', { class: 'card', 'aria-labelledby': 'c-howto' },
    h('div', { class: 'card-head' }, h('h2', { id: 'c-howto' }, 'Hva gjør jeg hvis …'), admin ? addToggle('howto', '+ Legg til') : null),
    admin && state.open.has('howto') ? buildForm(fields, { sort: 100 },
      (v) => mutate(sb.from('cranio_howto').insert(clean(v)), 'Lagt til').then((ok) => { if (ok) { state.open.delete('howto'); render(); } return ok; }),
      () => { state.open.delete('howto'); render(); }) : null,
    state.data.howto.length ? state.data.howto.map((x) => state.editing === 'howto-' + x.id
      ? buildForm(fields, x, (v) => mutate(sb.from('cranio_howto').update(clean(v)).eq('id', x.id), 'Oppdatert'), () => { state.editing = null; render(); })
      : h('details', { class: 'howto' + (x.urgent ? ' urgent' : '') },
          h('summary', null, h('span', null, x.title), x.urgent ? h('span', { class: 'pill urgent' }, 'Akutt') : null),
          h('div', { class: 'howto-body' }, x.body),
          admin ? adminRowTools('howto-' + x.id, () => mutate(sb.from('cranio_howto').delete().eq('id', x.id), 'Slettet')) : null))
      : h('div', { class: 'empty' }, 'Ingen rutiner lagt inn ennå'));
}

function contactsSection(admin) {
  const fields = [
    { name: 'name', label: 'Navn', required: true },
    { name: 'role', label: 'Hva de hjelper med' },
    { name: 'phone', label: 'Telefon', type: 'tel' },
    { name: 'email', label: 'E-post', type: 'email' },
    { name: 'sort', label: 'Rekkefølge', type: 'number', inputmode: 'numeric' },
    { name: 'emergency', label: 'Nødnummer (vises på oversikten)', type: 'checkbox' },
  ];
  const clean = (v) => ({ ...v, role: v.role || null, phone: v.phone || null, email: v.email || null, sort: Number(v.sort) || 100 });
  return h('section', { class: 'card', 'aria-labelledby': 'c-contacts' },
    h('div', { class: 'card-head' }, h('h2', { id: 'c-contacts' }, 'Viktige telefonnumre'), admin ? addToggle('contact', '+ Legg til') : null),
    admin && state.open.has('contact') ? buildForm(fields, { sort: 100 },
      (v) => mutate(sb.from('cranio_contacts').insert(clean(v)), 'Lagt til').then((ok) => { if (ok) { state.open.delete('contact'); render(); } return ok; }),
      () => { state.open.delete('contact'); render(); }) : null,
    h('div', { class: 'rows' }, state.data.contacts.map((c) => state.editing === 'contact-' + c.id
      ? buildForm(fields, c, (v) => mutate(sb.from('cranio_contacts').update(clean(v)).eq('id', c.id), 'Oppdatert'), () => { state.editing = null; render(); })
      : h('div', { class: 'row' },
          h('div', { style: 'min-width:0' }, h('div', { class: 'row-title' }, c.name), c.role ? h('div', { class: 'row-meta', style: 'white-space:normal' }, c.role) : null),
          h('div', { class: 'end' },
            c.phone ? h('a', { class: 'btn ghost small' + (c.emergency ? ' sos-small' : ''), href: 'tel:' + c.phone.replace(/\s/g, '') }, c.phone) : null,
            c.email ? h('a', { class: 'btn quiet small', href: 'mailto:' + c.email }, 'E-post') : null,
            admin ? adminRowTools('contact-' + c.id, () => mutate(sb.from('cranio_contacts').delete().eq('id', c.id), 'Slettet')) : null)))));
}

function viewMeetings() {
  const admin = state.me.is_admin;
  const next = upcoming();
  const past = state.data.meetings.filter((m) => !next.includes(m)).reverse();
  const embed = safeHref(state.data.settings.calendar_embed_url || '');
  const embedOk = embed && embed.startsWith('https://calendar.google.com/');
  const fields = [
    { name: 'title', label: 'Tittel', required: true, placeholder: 'Fagmøte', full: true },
    { name: 'starts_at', label: 'Start', type: 'datetime-local', required: true },
    { name: 'ends_at', label: 'Slutt (valgfritt)', type: 'datetime-local' },
    { name: 'location', label: 'Sted', placeholder: 'Rom Maxilla / Teams' },
    { name: 'agenda_url', label: 'Lenke til agenda (https://…)', type: 'url' },
    { name: 'notes', label: 'Notat', type: 'textarea', full: true },
  ];
  const clean = (v) => ({
    title: v.title, location: v.location || null, notes: v.notes || null,
    agenda_url: v.agenda_url || null,
    starts_at: new Date(v.starts_at).toISOString(),
    ends_at: v.ends_at ? new Date(v.ends_at).toISOString() : null,
  });

  return h('div', { style: 'display:contents' },
    pageHead('Møter', 'Felles møter for terapeutene. Trykk «Legg i kalender» for å få dem inn i din egen kalender.',
      admin ? addToggle('meet', '+ Nytt møte') : null),
    admin && state.open.has('meet') ? buildForm(fields, {},
      (v) => mutate(sb.from('cranio_meetings').insert(clean(v)), 'Møtet er lagt inn').then((ok) => { if (ok) { state.open.delete('meet'); render(); } return ok; }),
      () => { state.open.delete('meet'); render(); }) : null,
    h('section', { class: 'card' },
      h('h2', null, 'Kommende'),
      next.length ? next.map((m, i) => state.editing === m.id
        ? buildForm(fields, { ...m, starts_at: toLocalInput(m.starts_at), ends_at: toLocalInput(m.ends_at) },
            (v) => mutate(sb.from('cranio_meetings').update(clean(v)).eq('id', m.id), 'Oppdatert'), () => { state.editing = null; render(); })
        : h('div', { style: 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:space-between' }, meetingRow(m, i === 0),
          admin ? h('div', null, h('button', { type: 'button', class: 'btn quiet small', onClick: () => { state.editing = m.id; render(); } }, 'Endre'),
            confirmDelete(() => mutate(sb.from('cranio_meetings').delete().eq('id', m.id), 'Møtet er slettet'))) : null))
        : h('div', { class: 'empty' }, admin ? 'Ingen møter ennå. Legg inn det første med «+ Nytt møte».' : 'Ingen møter i kalenderen')),
    past.length ? h('details', { class: 'card' }, h('summary', null, h('strong', null, `Tidligere møter (${past.length})`)),
      h('div', { style: 'display:flex;flex-direction:column;gap:12px;margin-top:12px' }, past.map((m) => meetingRow(m, false)))) : null,
    embedOk ? h('section', { class: 'card' }, h('h2', null, 'Klinikkens kalender'),
      h('iframe', { class: 'calendar-frame', src: embed, title: 'Google-kalender for klinikken', loading: 'lazy' })) : null);
}

function viewDocs() {
  const admin = state.me.is_admin;
  const groups = new Map();
  for (const l of state.data.links) { if (!groups.has(l.section)) groups.set(l.section, []); groups.get(l.section).push(l); }
  const fields = [
    { name: 'title', label: 'Navn', required: true, placeholder: 'Rutiner & HMS' },
    { name: 'url', label: 'Lenke (https://…)', type: 'url', required: true },
    { name: 'kind', label: 'Type', type: 'select', options: ['Google Docs', 'Google Sheets', 'Drive-mappe', 'PDF', 'Nettside', 'Romkalender', 'Lenke'] },
    { name: 'section', label: 'Gruppe', placeholder: 'Dokumenter' },
  ];
  return h('div', { style: 'display:contents' },
    pageHead('Dokumenter', 'Snarveier til delte Google-dokumenter, mapper og nettsider. Dokumentene ligger fortsatt i Drive.',
      admin ? addToggle('link', '+ Ny lenke') : null),
    admin && state.open.has('link') ? buildForm(fields, { kind: 'Google Docs', section: 'Dokumenter' },
      (v) => mutate(sb.from('cranio_links').insert({ ...v, section: v.section || 'Dokumenter' }), 'Lenken er lagt til').then((ok) => { if (ok) { state.open.delete('link'); render(); } return ok; }),
      () => { state.open.delete('link'); render(); }) : null,
    groups.size ? [...groups].map(([section, items]) =>
      h('section', { class: 'card' }, h('h2', null, section), h('div', { class: 'rows' }, items.map((l) => linkRow(l, admin)))))
      : h('div', { class: 'empty' }, 'Ingen lenker ennå'));
}

function viewPosts() {
  const fields = [
    { name: 'title', label: 'Overskrift', required: true, full: true },
    { name: 'body', label: 'Tekst', type: 'textarea', full: true },
    ...(state.me.is_admin ? [{ name: 'pinned', label: 'Fest øverst', type: 'checkbox', full: true }] : []),
  ];
  const fresh = unreadPosts();
  if (fresh.length) { fresh.forEach((p) => state.justRead.add(p.id)); markPostsRead(); }
  return h('div', { style: 'display:contents' },
    pageHead('Oppslagstavle', 'Beskjeder til alle på klinikken: nye rutiner, ferie, ting som er ødelagt eller tomt. Ikke skriv klientopplysninger her.', addToggle('post', '+ Nytt oppslag')),
    state.open.has('post') ? buildForm(fields, {},
      (v) => mutate(sb.from('cranio_posts').insert({ title: v.title, body: v.body, pinned: !!v.pinned, author_email: state.me.email, author_name: state.me.name }), 'Oppslaget er publisert')
        .then((ok) => { if (ok) { state.open.delete('post'); render(); } return ok; }),
      () => { state.open.delete('post'); render(); }, 'Publiser') : null,
    h('div', { style: 'display:flex;flex-direction:column;gap:12px;max-width:760px' },
      state.data.posts.length ? state.data.posts.map(postCard) : h('div', { class: 'empty' }, 'Ingen oppslag ennå')));
}

function viewTeam() {
  return h('div', { style: 'display:contents' },
    pageHead('Terapeuter', 'Alle som har tilgang til portalen.'),
    h('section', { class: 'card' }, h('div', { class: 'people' }, state.data.members.filter((m) => m.active).map(personCard))));
}

function viewAdmin() {
  const fields = [
    { name: 'name', label: 'Navn', required: true },
    { name: 'email', label: 'E-post', type: 'email', required: true },
    { name: 'role', label: 'Rolle', placeholder: 'Kraniosakralterapeut' },
    { name: 'phone', label: 'Telefon', type: 'tel' },
    { name: 'is_admin', label: 'Administrator (kan endre info, møter og lenker)', type: 'checkbox', full: true },
  ];
  const settingsForm = buildForm(
    [{ name: 'calendar_embed_url', label: 'Google-kalender, innebyggingslenke (valgfritt)', full: true, placeholder: 'https://calendar.google.com/calendar/embed?src=…' }],
    { calendar_embed_url: state.data.settings.calendar_embed_url || '' },
    (v) => {
      if (v.calendar_embed_url && !v.calendar_embed_url.startsWith('https://calendar.google.com/')) { toast('Lenken må starte med https://calendar.google.com/'); return false; }
      return mutate(sb.from('cranio_settings').upsert({ key: 'calendar_embed_url', value: v.calendar_embed_url }), 'Lagret');
    }, null);

  return h('div', { style: 'display:contents' },
    pageHead('Innstillinger', 'Hvem som har tilgang, og kobling til kalender.', addToggle('member', '+ Ny terapeut')),
    state.open.has('member') ? buildForm(fields, { role: 'Kraniosakralterapeut' },
      (v) => mutate(sb.from('cranio_members').insert({ ...v, email: v.email.toLowerCase(), role: v.role || 'Terapeut', phone: v.phone || null }),
        `${v.name} har fått tilgang`).then((ok) => { if (ok) { state.open.delete('member'); render(); } return ok; }),
      () => { state.open.delete('member'); render(); }, 'Gi tilgang') : null,
    h('section', { class: 'card' },
      h('h2', null, 'Tilgang'),
      h('p', { class: 'lede', style: 'margin:0' }, 'De som står her kan logge inn med e-postadressen sin. Fjern noen, så mister de tilgangen med en gang.'),
      h('div', { class: 'rows' }, state.data.members.map((m) => state.editing === m.email
        ? buildForm(fields.filter((f) => f.name !== 'email'), m,
            (v) => mutate(sb.from('cranio_members').update({ ...v, phone: v.phone || null }).eq('email', m.email), 'Oppdatert'), () => { state.editing = null; render(); })
        : h('div', { class: 'row' }, personCard(m),
          h('div', { class: 'end' },
            m.is_admin ? h('span', { class: 'pill' }, 'Admin') : null,
            !m.active ? h('span', { class: 'pill' }, 'Deaktivert') : null,
            h('button', { type: 'button', class: 'btn quiet small', onClick: () => { state.editing = m.email; render(); } }, 'Endre'),
            m.email === state.me.email ? null : confirmDelete(() => mutate(sb.from('cranio_members').delete().eq('email', m.email), 'Tilgangen er fjernet'), 'Fjern')))))),
    h('section', { class: 'card' }, h('h2', null, 'Kalender'),
      h('p', { class: 'lede', style: 'margin:0' }, 'Valgfritt: lim inn innebyggingslenken til en delt Google-kalender (Innstillinger for kalenderen → «Integrer kalender»). Den vises da nederst på møtesiden.'),
      settingsForm));
}

/* ---------- login ---------- */
function viewLogin() {
  const L = state.login;
  document.title = `Logg inn · ${CLINIC.name}`;
  let form;
  if (L.step === 'finish') {
    form = h('form', { onSubmit: finishLogin },
      h('h1', null, 'Velkommen inn'),
      h('p', null, 'Trykk på knappen for å fullføre innloggingen.'),
      h('button', { class: 'btn', type: 'submit', disabled: L.busy, autofocus: true }, L.busy ? 'Logger inn …' : 'Fullfør innlogging'));
  } else if (L.step === 'email') {
    form = h('form', { onSubmit: sendLink },
      h('h1', null, 'Logg inn'),
      h('p', null, 'Skriv inn e-postadressen din, så sender vi deg en innloggingslenke. Ingen passord å huske.'),
      h('div', { class: 'field' }, h('label', { for: 'email' }, 'E-post'),
        h('input', { class: 'input', id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: true, value: L.email, autofocus: true })),
      h('button', { class: 'btn', type: 'submit', disabled: L.busy }, L.busy ? 'Sender …' : 'Send innloggingslenke'));
  } else {
    form = h('form', { onSubmit: verifyCode },
      h('h1', null, 'Sjekk e-posten'),
      h('p', null, 'Vi har sendt en lenke til ', h('strong', null, L.email), '. Åpne den og trykk «Fullfør innlogging».'),
      h('p', null, matchMedia('(display-mode: standalone)').matches || navigator.standalone
        ? 'Bruker du appen? Skriv inn koden fra e-posten her i stedet for å trykke på lenken, så blir appen logget inn:'
        : 'Eller skriv inn koden fra e-posten her:'),
      h('div', { class: 'field' }, h('label', { for: 'code' }, 'Kode fra e-posten'),
        h('input', { class: 'input', id: 'code', name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6,8}', placeholder: '123456' })),
      h('button', { class: 'btn', type: 'submit', disabled: L.busy }, 'Logg inn med kode'),
      h('button', { class: 'linkish', type: 'button', onClick: () => { L.step = 'email'; render(); } }, 'Bruk en annen e-post'));
  }
  return h('div', { class: 'login' },
    h('div', { class: 'login-art' },
      h('div', { class: 'brand' }, logo(36), h('div', null, h('div', { class: 'brand-name' }, CLINIC.name), h('div', { class: 'brand-sub' }, 'Terapeutportal'))),
      h('blockquote', null, 'Alt vi deler på klinikken, samlet på ett rolig sted.'),
      h('div', { class: 'rings', 'aria-hidden': 'true' })),
    h('div', { class: 'login-form' }, form));
}

async function sendLink(e) {
  e.preventDefault();
  const email = e.target.elements.email.value.trim().toLowerCase();
  state.login = { ...state.login, email, busy: true }; render();
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + '/' } });
  state.login.busy = false;
  if (error) { toast(error.status === 429 ? 'Vent litt før du ber om en ny lenke' : 'Kunne ikke sende: ' + error.message); render(); return; }
  state.login.step = 'sent'; render();
}

async function verifyCode(e) {
  e.preventDefault();
  const token = e.target.elements.code.value.trim();
  if (!token) { toast('Skriv inn koden, eller åpne lenken i e-posten'); return; }
  state.login.busy = true; render();
  const { error } = await sb.auth.verifyOtp({ email: state.login.email, token, type: 'email' });
  state.login.busy = false;
  if (error) { toast('Koden stemmer ikke eller er utløpt'); render(); }
}

// The shared Supabase email template links to <portal>/#token_hash=…&type=email.
// We only use the token when the person clicks, so e-mail link scanners can't spend it.
async function finishLogin(e) {
  e.preventDefault();
  state.login.busy = true; render();
  const { error } = await sb.auth.verifyOtp({ token_hash: state.login.tokenHash, type: state.login.tokenType || 'email' });
  state.login = { step: 'email', email: '', busy: false };
  history.replaceState(null, '', location.pathname + '#/');
  if (error) { toast('Lenken er brukt eller utløpt. Be om en ny.'); render(); }
}

function viewNoAccess() {
  document.title = `Ingen tilgang · ${CLINIC.name}`;
  return h('div', { class: 'splash' },
    h('div', { class: 'card', style: 'max-width:440px;margin:24px' },
      h('h1', null, 'Nesten inne'),
      h('p', { style: 'margin:0' }, 'Du er logget inn som ', h('strong', null, state.session.user.email),
        ', men denne adressen er ikke lagt til i portalen ennå. Be ', CLINIC.contactName, ' om å gi deg tilgang.'),
      h('button', { class: 'btn ghost', type: 'button', onClick: signOut }, 'Logg ut')));
}

async function signOut() {
  await sb.auth.signOut();
  state.me = null; state.checked = false; state.revealed.clear(); state.login = { step: 'email', email: '', busy: false };
  location.hash = '#/';
  render();
}

/* ---------- boot ---------- */
let lastUser = null;
sb.auth.onAuthStateChange((_event, session) => {
  state.session = session;
  const uid = session?.user?.id || null;
  if (uid && uid !== lastUser) {
    lastUser = uid; state.checked = false; render();
    // Defer DB calls out of the auth callback, as Supabase recommends.
    setTimeout(() => checkMembership().then(render).catch((err) => { console.error(err); toast('Kunne ikke laste data'); state.checked = true; render(); }), 0);
  } else if (!uid) { lastUser = null; render(); }
});

// Magic-link arrival: keep the token until the person clicks "Fullfør innlogging".
{
  const params = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  const tokenHash = params.get('token_hash');
  if (tokenHash) {
    state.login = { step: 'finish', email: '', busy: false, tokenHash, tokenType: params.get('type') || 'email' };
  } else if (location.hash.includes('access_token') || location.search.includes('code=')) {
    setTimeout(() => history.replaceState(null, '', location.pathname + '#/'), 500);
  }
}
render();

/* ---------- app on the home screen ---------- */
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installPrompt = e; if (state.me) render(); });
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
