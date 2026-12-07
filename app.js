/* PROD BY for iPhone — by STUDIO MIRI. Copyright © 2026 Amir Aharon.
 * Reads and writes the same library.json as PROD BY for Mac, through Dropbox.
 * Merging rule (same as the Mac): every song has updatedAt; the newer copy wins.
 * Unknown fields are kept as they are, so the Mac's data survives round trips.
 * On the iPhone: tick tasks, mark payments received and expenses paid,
 * copy credits, and copy, share or update the stems link. Everything else is edited on the Mac. */
'use strict';
{
const APP_VERSION = 'PROD BY 1.1.0 (4)';
const CONFIG = {
  appKey: 'myf5a8dyvwchhz7', // the Dropbox App key of the "PROD BY" app
  libraryPath: '/library.json',
};
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
// Opened from the home-screen icon: Dropbox opens in a separate browser whose storage
// isn't the app's, so the app signs in with a code the person pastes back instead.
const STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const nowISO = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const newID = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
})).toUpperCase();
const ms = (iso) => (iso ? Date.parse(iso) : 0);
const trim = (s) => String(s ?? '').trim();
const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.getDate() + '.' + (d.getMonth() + 1) + (d.getFullYear() !== new Date().getFullYear() ? '.' + String(d.getFullYear()).slice(2) : '');
};
const money = (v) => (v < 0 ? '-' : '') + '₪' + Math.abs(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const pct = (v) => (Math.round((v || 0) * 100) / 100) + '%';

let toastTimer = null;
function toast(text, msLen = 2600) {
  const t = $('toast'); t.textContent = text; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), msLen);
}

const ICON = {
  back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F2C14E" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  sync: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#F5F0F4" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.5-4.5M4 13a8 8 0 0 0 14.5 4.5"/><path d="M5 3v4h4M19 21v-4h-4"/></svg>',
  share: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  copy: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  paste: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 4h6v3H9z"/><path d="M15 5h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3"/></svg>',
  stems: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5AA9FF" stroke-width="2" aria-hidden="true"><path d="M4 7l8-4 8 4-8 4zM4 12l8 4 8-4M4 17l8 4 8-4"/></svg>',
  note: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FF7AB2" stroke-width="2" aria-hidden="true"><path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="16" r="2"/></svg>',
};

// ---------- model (mirrors the Mac's Models.swift) ----------
const STAGE = {
  recording: { he: 'הקלטות', fg: '#5AA9FF', bg: '#16283D' },
  editing: { he: 'עריכה', fg: '#B48CFF', bg: '#2A2140' },
  mixing: { he: 'מיקס', fg: '#FF7AB2', bg: '#3D1A2B' },
  mastering: { he: 'מאסטרינג', fg: '#F2C14E', bg: '#3A2D12' },
};
const DONE_STYLE = { fg: '#7FE0A2', bg: '#123B2A' };
const MUTED_STYLE = { fg: '#B3A9B6', bg: '#241D28' };
const EXPENSE_CAT = { writer: 'כותב/ת', musician: 'נגן', studio: 'אולפן', engineer: 'מהנדס', other: 'אחר' };
const ROLE_HE = { 'lyrics & music': 'מילים ולחן', 'lyrics and music': 'מילים ולחן', 'words & music': 'מילים ולחן', lyrics: 'מילים', music: 'לחן', producer: 'הפקה מוזיקלית', 'musical production': 'הפקה מוזיקלית' };
const roleLabel = (r) => ROLE_HE[trim(r).toLowerCase()] || trim(r);

function guessStage(title) {
  const t = String(title || '').toLowerCase();
  const has = (words) => words.some((w) => t.includes(w));
  if (has(['מאסטר', 'master', 'מסיר', 'deliver'])) return 'mastering';
  if (has(['מיקס', 'mix'])) return 'mixing';
  if (has(['עריכ', 'סידור', 'edit', 'tun', 'arrang'])) return 'editing';
  if (has(['הקלט', 'פלייבק', 'תיאום', 'record', 'playback', 'book'])) return 'recording';
  return null;
}
/** Stage of each task: its own, or guessed from the title, or the task before it. */
function taskStages(song) {
  let prev = null;
  return (song.tasks || []).map((t) => { const s = (STAGE[t.stage] ? t.stage : null) || guessStage(t.title) || prev; prev = s; return s || 'recording'; });
}
function currentStage(song) {
  const tasks = song.tasks || []; const stages = taskStages(song);
  for (let i = 0; i < tasks.length; i++) if (!tasks[i].isDone) return stages[i];
  return null;
}
function stageStyle(song) {
  if (song.status === 'delivered') return { label: 'נמסר', ...DONE_STYLE };
  if (song.status === 'archived') return { label: 'בארכיון', ...MUTED_STYLE };
  const st = currentStage(song);
  if (st) return { label: STAGE[st].he, fg: STAGE[st].fg, bg: STAGE[st].bg };
  return (song.tasks || []).length ? { label: 'כל המשימות בוצעו', ...DONE_STYLE } : { label: 'עוד אין משימות', ...MUTED_STYLE };
}
function joinNames(names) {
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  const last = names[names.length - 1];
  const hebrew = /^[֐-׿]/.test(last);
  return names.slice(0, -1).join(', ') + (hebrew ? ' ו' : ' ו-') + last;
}
const artistsOf = (s) => (Array.isArray(s.artists) && s.artists.length ? s.artists : (trim(s.artist) ? [s.artist] : [])).map(trim).filter(Boolean);
const artistLine = (s) => joinNames(artistsOf(s));
const displayTitle = (s) => trim(s.title) || 'ללא שם';
const doneCount = (s) => (s.tasks || []).filter((t) => t.isDone).length;
function stageLabel(s) {
  if (s.status === 'delivered') return 'נמסר';
  if (s.status === 'archived') return 'בארכיון';
  const next = (s.tasks || []).find((t) => !t.isDone);
  if (next) return trim(next.title) || 'משימה ללא שם';
  return (s.tasks || []).length ? 'כל המשימות בוצעו' : 'עוד אין משימות';
}
const sum = (list, f) => (list || []).reduce((m, x) => m + (Number(f(x)) || 0), 0);
function moneyOf(s) {
  const incomeTotal = sum(s.income, (p) => p.amount);
  const received = sum((s.income || []).filter((p) => p.receivedDate), (p) => p.amount);
  const expenseTotal = sum(s.expenses, (e) => e.amount);
  const paid = sum((s.expenses || []).filter((e) => e.paidDate), (e) => e.amount);
  const owed = Math.max(0, incomeTotal - received);
  const iOwe = Math.max(0, expenseTotal - paid);
  return { incomeTotal, received, expenseTotal, paid, owed, iOwe, net: incomeTotal - expenseTotal,
    open: owed > 0 || iOwe > 0 || (s.expenses || []).some((e) => !e.paidDate) };
}
function payPill(s) {
  const m = moneyOf(s);
  if (!(s.income || []).length) return ['עוד אין מחיר', MUTED_STYLE];
  if (m.owed <= 0) return ['שולם במלואו', DONE_STYLE];
  if (m.received <= 0) return ['עוד לא שולם', { fg: '#FF9C8A', bg: '#3D1A1A' }];
  return [money(m.owed) + ' פתוח', { fg: '#FFB36B', bg: '#3A2A12' }];
}

// Credits (share groups: lyrics, music, production)
function shareGroups(role) {
  const r = trim(role).toLowerCase();
  if (!r) return [];
  if (['מילים ולחן', 'lyrics & music', 'lyrics and music', 'words & music'].includes(r)) return ['lyrics', 'composition'];
  if (['מילים', 'lyrics', 'lyricist', 'words'].includes(r)) return ['lyrics'];
  if (['לחן', 'music', 'composer', 'composition'].includes(r)) return ['composition'];
  if (['הפקה מוזיקלית', 'הפקה', 'producer', 'production', 'musical production'].includes(r)) return ['production'];
  return [];
}
function uniqueNames(list) {
  const seen = new Set(); const out = [];
  for (const c of list) { const n = trim(c.name); if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(n); } }
  return out;
}
/** Same text as "Copy as Text" on the Mac. */
function creditsText(s) {
  const credits = s.credits || [];
  const inGroup = (g) => credits.filter((c) => shareGroups(c.role).includes(g) && trim(c.name));
  const lines = [artistLine(s) ? artistLine(s) + ' - ' + displayTitle(s) : displayTitle(s)];
  const lyrics = uniqueNames(inGroup('lyrics'));
  const music = uniqueNames(inGroup('composition'));
  const key = (l) => [...new Set(l.map((n) => n.toLowerCase()))].sort().join('|');
  if (lyrics.length && key(lyrics) === key(music)) lines.push('מילים ולחן: ' + joinNames(lyrics));
  else {
    if (lyrics.length) lines.push('מילים: ' + joinNames(lyrics));
    if (music.length) lines.push('לחן: ' + joinNames(music));
  }
  const production = uniqueNames(inGroup('production'));
  if (production.length) lines.push('הפקה מוזיקלית: ' + joinNames(production));
  const order = []; const byRole = new Map();
  for (const c of credits) {
    if (shareGroups(c.role).length) continue;
    const role = trim(c.role);
    if (!role || !trim(c.name)) continue;
    if (!byRole.has(role)) { order.push(role); byRole.set(role, []); }
    byRole.get(role).push(c);
  }
  for (const role of order) lines.push(role + ': ' + joinNames(uniqueNames(byRole.get(role))));
  return lines.join('\n');
}
/** One row per person: their roles and shares. */
function creditRows(s) {
  const rows = []; const byName = new Map();
  for (const c of s.credits || []) {
    const name = trim(c.name); if (!name) continue;
    let r = byName.get(name.toLowerCase());
    if (!r) { r = { name, roles: [], shares: [] }; byName.set(name.toLowerCase(), r); rows.push(r); }
    if (trim(c.role)) r.roles.push(roleLabel(c.role));
    if (shareGroups(c.role).length && c.share != null) r.shares.push(pct(c.share));
  }
  return rows;
}
const stemsLinks = (s) => (s.links || []).filter((l) => (l.category || 'stems') === 'stems' && trim(l.url)).sort((a, b) => ms(b.addedDate) - ms(a.addedDate));
const webURL = (u) => { const t = trim(u); return /^https?:/i.test(t) ? t : 'https://' + t; };
const latestVersion = (s) => [...(s.versions || [])].sort((a, b) => ms(b.dateAdded) - ms(a.dateAdded))[0];

// ---------- Dropbox ----------
let auth = (() => { try { return JSON.parse(ls.get('pb_auth') || 'null') || {}; } catch { return {}; } })();
class AuthError extends Error {}

function b64url(bytes) { let s = ''; bytes.forEach((b) => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
// The login links are prepared ahead of time: iOS (above all from the home-screen icon)
// only opens a new window straight from a tap, not after waiting for something.
let loginLinks = null;
async function prepareLogin() {
  if (loginLinks) return loginLinks;
  // Keep the same verifier until a login succeeds: coming back from Dropbox reloads the
  // app, and a new verifier would make the code Dropbox showed useless.
  let verifier = ls.get('pb_verifier');
  if (!verifier) {
    const a = new Uint8Array(48); crypto.getRandomValues(a);
    verifier = b64url(a); ls.set('pb_verifier', verifier);
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const base = { client_id: CONFIG.appKey, response_type: 'code', code_challenge: b64url(new Uint8Array(digest)), code_challenge_method: 'S256', token_access_type: 'offline' };
  const withCode = new URLSearchParams(base);
  const withRedirect = new URLSearchParams({ ...base, redirect_uri: REDIRECT });
  loginLinks = {
    code: 'https://www.dropbox.com/oauth2/authorize?' + withCode.toString(),
    redirect: 'https://www.dropbox.com/oauth2/authorize?' + withRedirect.toString(),
  };
  return loginLinks;
}
function saveTokens(j) {
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
  auth.access = j.access_token; auth.exp = Date.now() + ((j.expires_in || 14400) - 120) * 1000;
  if (j.refresh_token) auth.refresh = j.refresh_token;
  ls.set('pb_auth', JSON.stringify(auth));
}
async function exchangeCode(code, manual) {
  const body = new URLSearchParams({ code: code.trim(), grant_type: 'authorization_code', client_id: CONFIG.appKey, code_verifier: ls.get('pb_verifier') || '' });
  if (!manual) body.set('redirect_uri', REDIRECT);
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body });
  if (!r.ok) throw new Error('login ' + r.status + ' ' + (await r.text().catch(() => '')));
  saveTokens(await r.json());
  ls.del('pb_verifier');
  loginLinks = null;
}
async function token() {
  if (auth.access && Date.now() < auth.exp) return auth.access;
  if (!auth.refresh) throw new AuthError('signed out');
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: auth.refresh, client_id: CONFIG.appKey }) });
  if (r.status === 400 || r.status === 401) { signOut(); throw new AuthError('expired'); }
  if (!r.ok) throw new Error('token ' + r.status);
  saveTokens(await r.json());
  return auth.access;
}
function signOut() { auth = {}; ls.del('pb_auth'); }
// Dropbox-API-Arg must be ASCII: Hebrew file names are escaped.
const headerArg = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4));
async function dbxError(r) {
  const e = new Error('dropbox ' + r.status); e.status = r.status;
  e.body = await r.text().catch(() => ''); return e;
}
async function rpc(endpoint, args) {
  const r = await fetch('https://api.dropboxapi.com/2/' + endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (r.status === 401) { signOut(); throw new AuthError('401'); }
  if (!r.ok) throw await dbxError(r);
  return r.json();
}
async function contentRequest(endpoint, arg, body) {
  const headers = { Authorization: 'Bearer ' + await token(), 'Dropbox-API-Arg': headerArg(arg) };
  if (body !== undefined) headers['Content-Type'] = 'application/octet-stream';
  const r = await fetch('https://content.dropboxapi.com/2/' + endpoint, { method: 'POST', headers, body });
  if (r.status === 401) { signOut(); throw new AuthError('401'); }
  if (!r.ok) throw await dbxError(r);
  return r;
}
async function downloadLibrary() {
  let meta;
  try { meta = await rpc('files/get_metadata', { path: CONFIG.libraryPath }); } catch (e) {
    if (e.status === 409) return null; // not there yet
    throw e;
  }
  const r = await contentRequest('files/download', { path: CONFIG.libraryPath });
  const res = r.headers.get('Dropbox-API-Result');
  const rev = res ? (JSON.parse(res).rev || meta.rev) : meta.rev;
  return { lib: JSON.parse(await r.text()), rev };
}
async function uploadLibrary(obj, rev) {
  const r = await contentRequest('files/upload', { path: CONFIG.libraryPath, mode: rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' }, autorename: false, mute: true }, new Blob([JSON.stringify(obj, null, 2)], { type: 'application/octet-stream' }));
  return (await r.json()).rev;
}

// ---------- library state + sync ----------
let lib = null;            // whole library.json object
let rev = null;            // Dropbox revision we last saw
let dirty = false;         // local edits not uploaded yet
let syncing = false;
let lastSynced = 0;
let syncError = null;

function loadCache() {
  try { const c = JSON.parse(ls.get('pb_cache') || 'null'); if (c && c.lib) { lib = c.lib; rev = c.rev; dirty = !!c.dirty; lastSynced = c.at || 0; } } catch {}
}
function saveCache() { ls.set('pb_cache', JSON.stringify({ lib, rev, dirty, at: lastSynced })); }

const changedAt = (s) => ms(s.updatedAt || s.createdAt);
function mergeTombstones(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) if (!out[k] || ms(v) > ms(out[k])) out[k] = v;
  const cutoff = Date.now() - 90 * 86400000;
  for (const k of Object.keys(out)) if (ms(out[k]) < cutoff) delete out[k];
  return out;
}
/** Remote order wins (the Mac decides the order); the newer copy of each song wins. */
function mergeLibraries(local, remote) {
  if (!local) return remote;
  const tomb = mergeTombstones(local.deleted, remote.deleted);
  const localSongs = local.songs || []; const remoteSongs = remote.songs || [];
  const byID = new Map(localSongs.map((s) => [s.id, s]));
  const remoteIDs = new Set(remoteSongs.map((s) => s.id));
  const songs = [];
  for (const s of localSongs) if (!remoteIDs.has(s.id)) songs.push(s);
  for (const r of remoteSongs) { const l = byID.get(r.id); songs.push(l && changedAt(l) > changedAt(r) ? l : r); }
  const kept = songs.filter((s) => !(tomb[s.id] && ms(tomb[s.id]) >= changedAt(s)));
  return { ...remote, songs: kept, deleted: tomb };
}

async function sync({ quiet = false } = {}) {
  if (syncing) { sync.again = true; return; }
  syncing = true; syncError = null; renderSyncLine();
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await downloadLibrary();
      if (!remote) { syncError = 'nolib'; break; }
      if (!dirty) { lib = remote.lib; rev = remote.rev; break; }
      const merged = mergeLibraries(lib, remote.lib);
      try {
        rev = await uploadLibrary(merged, remote.rev);
        lib = merged; dirty = false; break;
      } catch (e) {
        if (e.status === 409 && attempt < 3) continue; // changed meanwhile: merge again
        throw e;
      }
    }
    lastSynced = Date.now();
    saveCache();
  } catch (e) {
    if (e instanceof AuthError) { render(); return; }
    syncError = navigator.onLine === false ? 'offline' : 'error';
    if (!quiet) toast(syncError === 'offline' ? 'אין חיבור. השינויים יישמרו כשתחזור לרשת.' : 'הסנכרון עם Dropbox נכשל. ננסה שוב בעוד רגע.');
    console.log('sync failed', e, e.body);
  } finally {
    syncing = false;
    render();
    if (sync.again) { sync.again = false; sync({ quiet: true }); }
  }
}
let saveTimer = null;
function touch(song) {
  song.updatedAt = nowISO();
  dirty = true; saveCache(); render();
  clearTimeout(saveTimer); saveTimer = setTimeout(() => sync(), 700);
}

// ---------- share a file (the iPhone's own share menu) ----------
const fileCache = new Map(); // path -> File
const shareProgress = new Map(); // versionId -> percent
const readyToShare = new Set();
const MIME = { wav: 'audio/wav', mp3: 'audio/mpeg', aif: 'audio/aiff', aiff: 'audio/aiff', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', pdf: 'application/pdf' };
const dbxPath = (v) => (v && v.syncPath ? '/' + v.syncPath.replace(/^\/+/, '') : null);

async function fetchFile(id, path) {
  const meta = await rpc('files/get_metadata', { path });
  const r = await contentRequest('files/download', { path });
  const total = meta.size || 0;
  const reader = r.body && r.body.getReader ? r.body.getReader() : null;
  let blob;
  if (reader && total) {
    const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      shareProgress.set(id, Math.min(99, Math.round((got / total) * 100))); renderShareButton(id);
    }
    blob = new Blob(parts);
  } else {
    blob = await r.blob();
  }
  const name = meta.name || path.split('/').pop();
  const ext = (name.split('.').pop() || '').toLowerCase();
  return new File([blob], name, { type: MIME[ext] || 'application/octet-stream' });
}
async function shareVersion(songId, versionId) {
  const s = findSong(songId);
  const v = s && (s.versions || []).find((x) => x.id === versionId);
  const path = dbxPath(v);
  if (!path) { toast('הקובץ של הגרסה הזאת עוד לא נמצא ב-Dropbox. פתח את PROD BY במק כדי להעתיק אותו.', 4000); return; }
  if (shareProgress.has(v.id)) return;
  let file = fileCache.get(path);
  if (!file) {
    shareProgress.set(v.id, 0); renderShareButton(v.id);
    try { file = await fetchFile(v.id, path); fileCache.set(path, file); } catch (e) {
      shareProgress.delete(v.id); renderShareButton(v.id);
      if (e instanceof AuthError) return render();
      toast(e.status === 409 ? 'הקובץ לא נמצא ב-Dropbox. פתח את PROD BY במק.' : 'ההורדה מ-Dropbox נכשלה.'); return;
    }
    shareProgress.delete(v.id); renderShareButton(v.id);
  }
  if (!navigator.canShare || !navigator.canShare({ files: [file] })) { toast('שיתוף קבצים לא נתמך כאן.'); return; }
  try {
    await navigator.share({ files: [file] });
  } catch (e) {
    if (e && e.name === 'NotAllowedError') {
      // iOS wants a fresh tap after a long download: the file is ready now.
      readyToShare.add(v.id); renderShareButton(v.id);
      toast('הקובץ מוכן. לחץ שוב על שיתוף.');
    }
    return; // AbortError = the share menu was closed
  }
  readyToShare.delete(v.id); renderShareButton(v.id);
}
function renderShareButton(id) {
  const b = document.querySelector('[data-share="' + id + '"]');
  if (!b) return;
  const p = shareProgress.get(id);
  b.classList.toggle('ready', readyToShare.has(id));
  b.style.color = readyToShare.has(id) ? '#141016' : '#F5F0F4';
  b.innerHTML = ICON.share + (p !== undefined ? '<span class="pct">' + p + '%</span>' : '');
}

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand && document.execCommand('copy'); ta.remove();
    toast(ok ? done : 'ההעתקה לא הצליחה');
  }
}

// ---------- views ----------
let filter = ls.get('pb_filter') || 'prod';
let artistFilter = null;
let tab = 'tasks';

const findSong = (id) => lib && (lib.songs || []).find((s) => String(s.id).toUpperCase() === String(id).toUpperCase());
const activeSongs = () => (lib.songs || []).filter((s) => s.status !== 'archived');
const sameArtist = (s, name) => artistsOf(s).some((a) => a.toLowerCase() === name.toLowerCase());

function filtered() {
  if (artistFilter) return (lib.songs || []).filter((s) => s.status !== 'archived' && sameArtist(s, artistFilter))
    .sort((a, b) => (a.status === 'inProduction' ? 0 : 1) - (b.status === 'inProduction' ? 0 : 1));
  const all = lib.songs || [];
  switch (filter) {
    case 'delivered': return all.filter((s) => s.status === 'delivered');
    case 'money': return all.filter((s) => s.status !== 'archived' && moneyOf(s).open);
    case 'archived': return all.filter((s) => s.status === 'archived');
    default: return all.filter((s) => (s.status || 'inProduction') === 'inProduction');
  }
}
function artistList() {
  const map = new Map();
  for (const s of activeSongs()) for (const a of artistsOf(s)) {
    const k = a.toLowerCase(); if (!map.has(k)) map.set(k, { name: a, total: 0, active: 0 });
    const e = map.get(k); e.total++; if ((s.status || 'inProduction') === 'inProduction') e.active++;
  }
  return [...map.values()].sort((a, b) => (b.active > 0) - (a.active > 0) || a.name.localeCompare(b.name, 'he'));
}

function songRow(s) {
  const st = stageStyle(s);
  const n = (s.tasks || []).length; const d = doneCount(s);
  const [pl, ps] = payPill(s);
  return '<button class="row" data-open="' + esc(s.id) + '">' +
    '<span class="stripe" style="background:' + st.fg + '"></span>' +
    '<div class="line1"><span class="t">' + esc(displayTitle(s)) + '</span><span class="pill" style="background:' + st.bg + ';color:' + st.fg + '">' + esc(st.label) + '</span></div>' +
    '<div class="meta">' + esc((artistLine(s) || 'עוד אין אמן') + ' · ' + stageLabel(s)) + '</div>' +
    '<div class="line3">' + (n ? '<div class="prog"><i style="width:' + Math.round(d / n * 100) + '%;background:' + st.fg + '"></i></div><span class="small" dir="ltr">' + d + '/' + n + '</span>' : '') +
    '<span style="flex:1"></span><span class="pill pay" style="background:' + ps.bg + ';color:' + ps.fg + '">' + esc(pl) + '</span></div>' +
    '</button>';
}

function renderList() {
  const active = activeSongs();
  const owed = sum(active, (s) => moneyOf(s).owed);
  const iOwe = sum(active, (s) => moneyOf(s).iOwe);
  const all = lib.songs || [];
  const c = {
    prod: all.filter((s) => (s.status || 'inProduction') === 'inProduction').length,
    delivered: all.filter((s) => s.status === 'delivered').length,
    money: active.filter((s) => moneyOf(s).open).length,
    archived: all.filter((s) => s.status === 'archived').length,
  };
  const chip = (id, label, extra = '') => '<button class="chip ' + extra + (!artistFilter && filter === id ? ' on' : '') + '" data-filter="' + id + '">' + label + ' ' + c[id] + '</button>';
  const rows = filtered().map(songRow).join('');
  return '<div class="top"><div class="bar"><div class="brand"><img src="icons/icon-180.png" alt=""><h1 dir="ltr">PROD BY</h1></div>' +
    '<button class="iconbtn" id="menuBtn" aria-label="סנכרון">' + (syncing ? '<span class="spin"></span>' : ICON.sync) + '</button></div>' +
    '<div class="tiles"><div class="tile"><div class="k">בהפקה</div><div class="v">' + c.prod + '</div></div>' +
    '<div class="tile"><div class="k">מגיע לי</div><div class="v" dir="ltr" style="color:var(--green);text-align:right">' + money(owed) + '</div></div>' +
    '<div class="tile"><div class="k">אני חייב</div><div class="v" dir="ltr" style="color:var(--orange);text-align:right">' + money(iOwe) + '</div></div></div>' +
    '<div class="chips">' + chip('prod', 'בהפקה') + chip('delivered', 'נמסרו') + chip('money', 'תשלומים פתוחים', 'money') +
    '<button class="chip' + (artistFilter ? ' on' : '') + '" id="artistsBtn">' + (artistFilter ? esc(artistFilter) + ' ✕' : 'אמנים') + '</button>' +
    (c.archived ? chip('archived', 'בארכיון') : '') + '</div></div>' +
    '<div class="list">' + (rows || '<div class="empty">' + (filter === 'money' ? 'אין תשלומים פתוחים.' : 'אין כאן שירים.') + '</div>') + '</div>' +
    '<div class="syncline" id="syncline"></div>';
}

function renderTasks(s) {
  const stages = taskStages(s);
  const rows = (s.tasks || []).map((t, i) => '<label class="task' + (t.isDone ? ' done' : '') + '">' +
    '<input type="checkbox" data-task="' + esc(t.id) + '"' + (t.isDone ? ' checked' : '') + '>' +
    '<span class="tt">' + esc(trim(t.title) || 'משימה ללא שם') + '</span>' +
    '<span class="small" style="color:var(--faint)">' + esc(t.isDone && t.doneDate ? fmtDate(t.doneDate) : (trim(t.assignee) || '')) + '</span>' +
    '<span class="dot" style="background:' + STAGE[stages[i]].fg + '"></span></label>').join('');
  return '<div class="box">' + (rows || '<div class="empty">אין משימות. מוסיפים משימות במק.</div>') + '</div>' +
    '<div class="note">הנקודה הצבעונית היא השלב של כל משימה. מסמנים בנגיעה, והמק מתעדכן.</div>';
}

function renderMoney(s) {
  const m = moneyOf(s);
  const tile = (k, v, cls = '', color = '') => '<div class="tile ' + cls + '"><div class="k">' + k + '</div><div class="v" dir="ltr" style="text-align:right' + (color ? ';color:' + color : '') + '">' + money(v) + '</div></div>';
  const income = (s.income || []).map((p) => '<div class="item"><div class="info"><div class="n">' + esc(trim(p.label) || 'תשלום') + '</div>' +
    '<div class="s">' + esc(p.receivedDate ? 'התקבל ' + fmtDate(p.receivedDate) : (p.dueDate ? 'פתוח · עד ' + fmtDate(p.dueDate) : 'פתוח')) + '</div></div>' +
    '<span class="amt" dir="ltr">' + money(p.amount) + '</span>' +
    '<button class="mark' + (p.receivedDate ? ' on' : '') + '" data-income="' + esc(p.id) + '">' + (p.receivedDate ? '✓ התקבל' : 'סמן כהתקבל') + '</button></div>').join('');
  const expenses = (s.expenses || []).map((e) => {
    const sub = [EXPENSE_CAT[e.category] || '', trim(e.details)].filter(Boolean).join(' · ');
    return '<div class="item"><div class="info"><div class="n">' + esc(trim(e.payee) || 'הוצאה') + '</div><div class="s">' + esc(sub + (e.paidDate ? (sub ? ' · ' : '') + 'שולם ' + fmtDate(e.paidDate) : '')) + '</div></div>' +
      '<span class="amt" dir="ltr">' + (e.amount ? money(e.amount) : '—') + '</span>' +
      '<button class="mark' + (e.paidDate ? ' on' : '') + '" data-expense="' + esc(e.id) + '">' + (e.paidDate ? '✓ שולם' : 'סמן כשולם') + '</button></div>';
  }).join('');
  return '<div class="tiles two">' + tile('סוכם עם האמן', m.incomeTotal) + tile('התקבל', m.received, '', 'var(--green)') +
    tile('הוצאות על השיר', m.expenseTotal, '', 'var(--orange)') + tile('נשאר לי נטו', m.net, 'net') + '</div>' +
    '<div class="sec">מהאמן</div><div class="box">' + (income || '<div class="empty" style="padding:22px">עוד אין תשלומים.</div>') + '</div>' +
    '<div class="sec gap">הוצאות</div><div class="box">' + (expenses || '<div class="empty" style="padding:22px">אין הוצאות.</div>') + '</div>' +
    '<div class="note">סכומים מוסיפים ומשנים במק. באייפון מסמנים מה התקבל ומה שולם.</div>';
}

function renderCredits(s) {
  const rows = creditRows(s).map((r) => '<div class="item"><div class="info"><div class="n">' + esc(r.name) + '</div><div class="s">' + esc(r.roles.join(' · ')) + '</div></div>' +
    (r.shares.length ? '<span class="small" dir="ltr">' + esc(r.shares.join(' · ')) + '</span>' : '') + '</div>').join('');
  const link = stemsLinks(s)[0];
  const stems = link
    ? '<div class="item" style="border-bottom:0;align-items:flex-start"><div class="share-ic" style="background:#16283D">' + ICON.stems + '</div>' +
      '<div class="info"><div class="n">סטמים</div><a class="url" dir="ltr" href="' + esc(webURL(link.url)) + '" target="_blank" rel="noopener">' + esc(trim(link.url)) + '</a></div></div>' +
      '<div class="stem-actions"><button id="stemCopy">' + ICON.copy + 'העתק</button><button id="stemShare">' + ICON.share + 'שתף</button><button id="stemUpdate">' + ICON.paste + 'עדכן קישור</button></div>'
    : '<div class="item" style="border-bottom:0"><div class="share-ic" style="background:#16283D">' + ICON.stems + '</div>' +
      '<div class="info"><div class="n">סטמים</div><div class="s">עוד אין קישור. העתק את הקישור מ-Dropbox ולחץ ״הדבק קישור״.</div></div></div>' +
      '<div class="stem-actions" style="grid-template-columns:1fr"><button class="gold" id="stemUpdate">' + ICON.paste + 'הדבק קישור</button></div>';
  const v = latestVersion(s);
  const version = v
    ? '<div class="item" style="border-top:1px solid var(--line)"><div class="share-ic" style="background:#3D1A2B">' + ICON.note + '</div>' +
      '<div class="info"><div class="n">' + esc(trim(v.label) || 'גרסה') + '</div><div class="s">הגרסה האחרונה · ' + fmtDate(v.dateAdded) + (v.syncPath ? '' : ' · הקובץ עוד לא ב-Dropbox') + '</div></div>' +
      '<button class="round" data-share="' + esc(v.id) + '" data-s="' + esc(s.id) + '" aria-label="שתף את ' + esc(v.label || 'הגרסה') + '" style="color:#F5F0F4">' + ICON.share + '</button></div>'
    : '';
  return '<div class="box">' + (rows || '<div class="empty" style="padding:22px">עוד אין קרדיטים.</div>') + '</div>' +
    (rows ? '<button class="copybtn" id="copyCredits">' + ICON.copy + 'העתק קרדיטים כטקסט</button>' : '<div style="height:18px"></div>') +
    '<div class="sec">שיתוף</div><div class="box">' + stems + version + '</div>' +
    '<div class="note">כפתורי השיתוף פותחים את תפריט השיתוף של האייפון (וואטסאפ, מייל…). קישור שמעדכנים כאן מגיע גם למק.</div>';
}

function renderSong(s) {
  const st = stageStyle(s);
  const n = (s.tasks || []).length; const d = doneCount(s);
  const seg = (id, label) => '<button data-tab="' + id + '" class="' + (tab === id ? 'on' : '') + '">' + label + '</button>';
  const body = tab === 'money' ? renderMoney(s) : tab === 'credits' ? renderCredits(s) : renderTasks(s);
  return '<div class="top" style="padding-bottom:0"><div class="bar"><button class="back" id="backBtn">' + ICON.back + 'שירים</button>' +
    '<span class="pill" style="font-size:12px;padding:3px 10px;background:' + st.bg + ';color:' + st.fg + '">' + esc(st.label) + '</span></div></div>' +
    '<div class="head"><h1>' + esc(displayTitle(s)) + '</h1><div class="sub">' + esc(artistLine(s) || 'עוד אין אמן') + '</div>' +
    (tab === 'tasks' && n ? '<div class="progline"><div class="prog wide"><i style="width:' + Math.round(d / n * 100) + '%;background:' + st.fg + '"></i></div><span class="small">' + d + ' מתוך ' + n + '</span></div>' : '') + '</div>' +
    '<div class="seg">' + seg('tasks', 'משימות') + seg('money', 'תשלומים') + seg('credits', 'קרדיטים') + '</div>' +
    body + '<div class="syncline" id="syncline"></div>';
}

function renderLogin(manual) {
  if (STANDALONE) manual = true;
  $('app').innerHTML = '<div class="login"><img src="icons/icon-512.png" alt=""><h1 dir="ltr">PROD BY</h1>' +
    '<p>השירים בהפקה מהמק, באייפון. מתחברים פעם אחת ל-Dropbox.</p>' +
    (STANDALONE ? '<p style="text-align:right;line-height:1.7">1. לחץ ״התחבר ל-Dropbox״ ואשר.<br>2. Dropbox יציג קוד: העתק אותו.<br>3. סגור את החלון של Dropbox והדבק את הקוד כאן.</p>' : '') +
    // From the home-screen icon the link opens in the same window: iOS shows Dropbox in a
    // sheet over the app, with "Done" to come back. In Safari it opens a new tab.
    '<a class="btn primary" id="loginBtn" style="text-decoration:none" href="#" ' + (manual && !STANDALONE ? 'target="_blank" rel="noopener"' : '') + '>התחבר ל-Dropbox</a>' +
    (manual ? (STANDALONE ? '' : '<p style="margin-top:8px">אשר ב-Dropbox, העתק את הקוד שמופיע שם והדבק כאן:</p>') + '<input class="field" id="codeIn" type="text" placeholder="הקוד מ-Dropbox" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="btn plain" id="codeBtn" style="margin-top:0;max-width:320px">המשך</button>'
      : '<a class="link" id="manualBtn" href="#" target="_blank" rel="noopener">ההתחברות לא חוזרת לאפליקציה? התחברות עם קוד</a>') +
    (manual ? '<button class="link" id="copyLoginBtn">הכפתור לא נפתח? העתק את קישור ההתחברות והדבק ב-Safari</button>' : '') +
    '<p style="font-size:11px;color:var(--faint)">' + APP_VERSION + (STANDALONE ? ' · מסך הבית' : ' · Safari') + '</p>' +
    '</div>';
  if (!CONFIG.appKey) { toast('חסר מפתח Dropbox בקובץ app.js'); return; }
  prepareLogin().then((links) => {
    if ($('loginBtn')) $('loginBtn').href = manual ? links.code : links.redirect;
    if ($('manualBtn')) $('manualBtn').href = links.code;
  });
  $('loginBtn').onclick = (e) => { if ($('loginBtn').getAttribute('href') === '#') { e.preventDefault(); toast('רגע, מכין את ההתחברות…'); } };
  if ($('copyLoginBtn')) $('copyLoginBtn').onclick = async () => {
    const links = await prepareLogin();
    copyText(links.code, 'הקישור הועתק. הדבק אותו ב-Safari, אשר, והעתק לכאן את הקוד.');
  };
  if ($('manualBtn')) $('manualBtn').onclick = (e) => {
    if ($('manualBtn').getAttribute('href') === '#') { e.preventDefault(); return; }
    setTimeout(() => renderLogin(true), 300); // show the code field while Dropbox opens
  };
  if ($('codeBtn')) $('codeBtn').onclick = async () => {
    if (!$('codeIn').value.trim()) { $('codeIn').focus(); toast('הדבק את הקוד מ-Dropbox'); return; }
    if (!ls.get('pb_verifier')) { toast('לחץ קודם על ״התחבר ל-Dropbox״'); return; }
    try { await exchangeCode($('codeIn').value, true); history.replaceState(null, '', REDIRECT); boot(); } catch (e) { toast('הקוד לא התקבל. נסה שוב.'); console.log(e); }
  };
}

const NOLIB = 'עוד אין ספרייה ב-Dropbox. ב-PROD BY במק: הגדרות › אייפון (Dropbox).';
function renderSyncLine() {
  const el = $('syncline'); if (!el) return;
  if (syncing) { el.innerHTML = '<span style="display:inline-flex;gap:8px;align-items:center"><span class="spin"></span>מסנכרן…</span>'; return; }
  if (syncError === 'nolib') { el.textContent = NOLIB; return; }
  if (dirty) { el.textContent = 'יש שינויים שעוד לא נשמרו ב-Dropbox'; return; }
  el.textContent = lastSynced ? 'מסונכרן · ' + new Date(lastSynced).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '';
}

function route() { const m = location.hash.match(/^#s-([0-9A-Fa-f-]+)$/); return m ? m[1].toUpperCase() : null; }

function render() {
  if (!auth.refresh) { renderLogin(false); return; }
  if (!lib) {
    $('app').innerHTML = '<div class="login"><img src="icons/icon-512.png" alt=""><div class="spin"></div><p id="syncline"></p></div>';
    renderSyncLine();
    if (syncError === 'nolib') $('syncline').textContent = NOLIB;
    return;
  }
  if (!Array.isArray(lib.songs)) lib.songs = [];
  const scrollY = window.scrollY;
  const id = route();
  const s = id && findSong(id);
  const view = s ? s.id + ':' + tab : 'list';
  $('app').innerHTML = s ? renderSong(s) : renderList();
  renderSyncLine();
  if (s) { const v = latestVersion(s); if (v) renderShareButton(v.id); }
  window.scrollTo(0, render.lastView === view ? scrollY : 0);
  render.lastView = view;
}

// ---------- actions ----------
function toggleTask(songId, taskId) {
  const s = findSong(songId); const t = s && (s.tasks || []).find((x) => x.id === taskId);
  if (!t) return;
  t.isDone = !t.isDone;
  if (t.isDone) t.doneDate = nowISO(); else delete t.doneDate;
  touch(s);
}
function toggleIncome(songId, id) {
  const s = findSong(songId); const p = s && (s.income || []).find((x) => x.id === id);
  if (!p) return;
  if (p.receivedDate) delete p.receivedDate; else p.receivedDate = nowISO();
  touch(s);
}
function toggleExpense(songId, id) {
  const s = findSong(songId); const e = s && (s.expenses || []).find((x) => x.id === id);
  if (!e) return;
  if (e.paidDate) delete e.paidDate; else e.paidDate = nowISO();
  touch(s);
}
function looksLikeLink(text) { return /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(trim(text)); }
function setStemsLink(s, url) {
  url = trim(url);
  if (!looksLikeLink(url)) { toast('זה לא נראה כמו קישור'); return false; }
  s.links = s.links || [];
  const current = stemsLinks(s)[0];
  if (current) { current.url = url; current.addedDate = nowISO(); }
  else s.links.push({ id: newID(), title: '', url, category: 'stems', addedDate: nowISO() });
  touch(s); toast('הקישור עודכן. המק יתעדכן בסנכרון.');
  return true;
}
async function updateStemsLink(s) {
  // Paste straight from the clipboard; iOS asks once ("Paste"). If it can't, show a field.
  if (navigator.clipboard && navigator.clipboard.readText) {
    try {
      const text = await navigator.clipboard.readText();
      if (looksLikeLink(text)) { setStemsLink(s, text); return; }
    } catch {}
  }
  openSheet('<h3>קישור לסטמים</h3><p class="p">הדבק כאן את הקישור מ-Dropbox.</p>' +
    '<input class="field" id="linkIn" type="url" placeholder="https://www.dropbox.com/…" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc((stemsLinks(s)[0] || {}).url || '') + '">' +
    '<button class="btn primary" id="linkSave">שמור קישור</button><button class="btn plain" id="linkCancel">ביטול</button>',
  (host) => {
    const input = host.querySelector('#linkIn');
    host.querySelector('#linkSave').onclick = () => { if (setStemsLink(s, input.value)) closeSheet(); };
    host.querySelector('#linkCancel').onclick = closeSheet;
    setTimeout(() => { input.focus(); input.select(); }, 250);
  });
}
async function shareStems(s) {
  const link = stemsLinks(s)[0]; if (!link) return;
  const url = webURL(link.url);
  if (navigator.share) {
    try { await navigator.share({ title: 'סטמים · ' + displayTitle(s), url }); } catch {}
  } else copyText(url, 'הקישור הועתק');
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  const id = route(); const s = id && findSong(id);
  if (t.dataset.filter) { filter = t.dataset.filter; artistFilter = null; ls.set('pb_filter', filter); render(); return; }
  if (t.dataset.open) { tab = 'tasks'; location.hash = 's-' + t.dataset.open; return; }
  if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
  if (t.dataset.income && s) { toggleIncome(s.id, t.dataset.income); return; }
  if (t.dataset.expense && s) { toggleExpense(s.id, t.dataset.expense); return; }
  if (t.dataset.share) { shareVersion(t.dataset.s, t.dataset.share); return; }
  if (t.id === 'backBtn') { if (render.cameFromList && history.length > 1) history.back(); else location.hash = ''; return; }
  if (t.id === 'menuBtn') { openMenu(); return; }
  if (t.id === 'artistsBtn') { if (artistFilter) { artistFilter = null; render(); } else openArtists(); return; }
  if (t.id === 'copyCredits' && s) { copyText(creditsText(s), 'הקרדיטים הועתקו'); return; }
  if (t.id === 'stemCopy' && s) { const l = stemsLinks(s)[0]; if (l) copyText(trim(l.url), 'הקישור הועתק'); return; }
  if (t.id === 'stemShare' && s) { shareStems(s); return; }
  if (t.id === 'stemUpdate' && s) { updateStemsLink(s); return; }
});
document.addEventListener('change', (e) => {
  const id = route();
  if (e.target.dataset && e.target.dataset.task && id) toggleTask(id, e.target.dataset.task);
});
window.addEventListener('hashchange', () => { render.cameFromList = !!route(); render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && auth.refresh) sync({ quiet: true }); });
window.addEventListener('online', () => { if (auth.refresh) sync({ quiet: true }); });
setInterval(() => { if (document.visibilityState === 'visible' && auth.refresh && !syncing && !$('sheetHost').innerHTML) sync({ quiet: true }); }, 30000);

// ---------- sheets ----------
function openSheet(html, bind) {
  const host = $('sheetHost');
  host.innerHTML = '<div class="scrim" id="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + html + '</div></div>';
  $('scrim').addEventListener('click', (e) => { if (e.target.id === 'scrim') closeSheet(); });
  bind(host);
}
function closeSheet() { $('sheetHost').innerHTML = ''; }

function openArtists() {
  const list = artistList();
  openSheet('<h3>אמנים</h3><p class="p">בחר אמן כדי לראות את השירים שלו.</p><div class="alist">' +
    (list.map((a) => '<button data-artist="' + esc(a.name) + '"><span>' + esc(a.name) + '</span><span class="c">' + (a.active ? a.active + ' בהפקה' : 'אין בהפקה') + ' · ' + a.total + ' שירים</span></button>').join('') || '<div class="empty">עוד אין אמנים.</div>') +
    '</div>', (host) => {
    host.querySelectorAll('[data-artist]').forEach((b) => b.onclick = () => { artistFilter = b.dataset.artist; closeSheet(); render(); });
  });
}

function openMenu() {
  openSheet(
    '<h3 dir="ltr" style="text-align:right">PROD BY</h3><p class="p">' + (lastSynced ? 'סונכרן לאחרונה ב-' + new Date(lastSynced).toLocaleString('he-IL', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' }) : 'עוד לא סונכרן') + '</p>' +
    '<button class="btn primary" id="mSync">סנכרן עכשיו</button><button class="btn plain" id="mOut">התנתק מ-Dropbox</button>' +
    '<p class="p" style="text-align:center;margin-top:18px">by STUDIO MIRI · © 2026 Amir Aharon</p>',
    (host) => {
      host.querySelector('#mSync').onclick = () => { closeSheet(); sync(); };
      const out = host.querySelector('#mOut');
      out.onclick = () => {
        if (!out.dataset.armed) { out.dataset.armed = '1'; out.textContent = 'לחץ שוב כדי להתנתק'; return; }
        signOut(); ls.del('pb_cache'); lib = null; rev = null; dirty = false; closeSheet(); render();
      };
    });
}

// ---------- start ----------
async function boot() {
  const params = new URLSearchParams(location.search);
  if (params.get('code')) {
    try { await exchangeCode(params.get('code'), false); } catch (e) { console.log(e); toast('ההתחברות ל-Dropbox נכשלה. נסה שוב.'); }
    history.replaceState(null, '', REDIRECT + location.hash);
  } else if (params.get('error')) {
    history.replaceState(null, '', REDIRECT);
  }
  loadCache();
  render();
  if (auth.refresh) sync({ quiet: !!lib });
}
boot();
}
