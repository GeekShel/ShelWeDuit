/* ShelWeDuit — everything runs on this phone. Data is encrypted with a key made from your PIN. */
(() => {
  'use strict';
  const P = window.Parsers;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fmt = (n) => 'MYR ' + (n || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt0 = (n) => 'MYR ' + Math.round(n || 0).toLocaleString('en-MY');
  const pad = (n) => String(n).padStart(2, '0');
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const niceDate = (iso, withYear = true) => { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }); };
  const uid = () => crypto.getRandomValues(new Uint32Array(2)).join('-') + '-' + Date.now().toString(36);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  const ITER = 310000;

  /* ================= IndexedDB ================= */
  const DB = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((res, rej) => {
        const r = indexedDB.open('spending-tracker', 1);
        r.onupgradeneeded = () => { const d = r.result; ['meta', 'state', 'files'].forEach((n) => d.createObjectStore(n)); };
        r.onsuccess = () => { this.db = r.result; res(this.db); };
        r.onerror = () => rej(r.error);
      });
    },
    async tx(store, mode, fn) {
      const d = await this.open();
      return new Promise((res, rej) => {
        const t = d.transaction(store, mode); const s = t.objectStore(store); let out;
        Promise.resolve(fn(s)).then((v) => { out = v; });
        t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
      });
    },
    get(store, key) { return this.tx(store, 'readonly', (s) => new Promise((r) => { const q = s.get(key); q.onsuccess = () => r(q.result); })); },
    put(store, key, val) { return this.tx(store, 'readwrite', (s) => { s.put(val, key); }); },
    del(store, key) { return this.tx(store, 'readwrite', (s) => { s.delete(key); }); },
    keys(store) { return this.tx(store, 'readonly', (s) => new Promise((r) => { const q = s.getAllKeys(); q.onsuccess = () => r(q.result); })); },
    clear(store) { return this.tx(store, 'readwrite', (s) => { s.clear(); }); },
  };

  /* ================= Crypto ================= */
  const enc = new TextEncoder(); const dec = new TextDecoder();
  async function deriveKey(pin, salt, iter = ITER) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(key, data) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    return { iv, data: ct };
  }
  const decrypt = (key, rec) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, key, rec.data);
  const encryptJSON = (key, obj) => encrypt(key, enc.encode(JSON.stringify(obj)));
  const decryptJSON = async (key, rec) => JSON.parse(dec.decode(await decrypt(key, rec)));
  const pack = (rec) => { const out = new Uint8Array(12 + rec.data.byteLength); out.set(rec.iv, 0); out.set(new Uint8Array(rec.data), 12); return out; };
  const unpack = (u8) => ({ iv: u8.slice(0, 12), data: u8.slice(12).buffer });
  const b64 = (u8) => btoa(String.fromCharCode(...u8));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  /* ================= Colour themes ================= */
  const Theme = (() => {
    const THEMES = {
      duit: { name: 'ShelWeDuit', a: '#12233F', a2: '#0B7A6E', da: '#0E1B31', da2: '#2CC4B3' },
      navy: { name: 'Navy', a: '#1b3a6b', a2: '#2a5299', da: '#1e3a66', da2: '#6b9cf0' },
      ocean: { name: 'Ocean', a: '#075985', a2: '#0284c7', da: '#0c4a6e', da2: '#38bdf8' },
      teal: { name: 'Teal', a: '#0f5f55', a2: '#0d9488', da: '#134e48', da2: '#2dd4bf' },
      forest: { name: 'Forest', a: '#1f5130', a2: '#2f7d47', da: '#1d4a2c', da2: '#5fd18a' },
      plum: { name: 'Plum', a: '#4c1d95', a2: '#7c3aed', da: '#3b1677', da2: '#a78bfa' },
      rose: { name: 'Rose', a: '#9f1239', a2: '#e11d48', da: '#7f1d3a', da2: '#fb7193' },
      sunset: { name: 'Sunset', a: '#9a3412', a2: '#ea580c', da: '#7c2d12', da2: '#fb923c' },
      graphite: { name: 'Graphite', a: '#27303f', a2: '#4b5563', da: '#262b36', da2: '#9ca3af' },
    };
    // Five fonts to choose from: one for amounts, one for everything else.
    const FONTS = {
      nunito: { name: 'Nunito', family: "'Nunito'", q: 'Nunito:wght@500;600;700;800' },
      fredoka: { name: 'Fredoka', family: "'Fredoka'", q: 'Fredoka:wght@500;600;700' },
      inter: { name: 'Inter', family: "'Inter'", q: 'Inter:wght@500;600;700;800' },
      poppins: { name: 'Poppins', family: "'Poppins'", q: 'Poppins:wght@500;600;700' },
      mono: { name: 'Roboto Mono', family: "'Roboto Mono'", q: 'Roboto+Mono:wght@500;600;700' },
    };
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const get = () => { try { return { theme: localStorage.getItem('theme') || 'duit', mode: localStorage.getItem('mode') || 'auto', font: localStorage.getItem('font') || 'nunito', numFont: localStorage.getItem('numFont') || 'fredoka' }; } catch { return { theme: 'duit', mode: 'auto', font: 'nunito', numFont: 'fredoka' }; } };
    function loadFont(id) {
      if (id === 'nunito' || id === 'fredoka' || document.getElementById('font-' + id)) return; // these two are already loaded
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.id = 'font-' + id;
      l.href = `https://fonts.googleapis.com/css2?family=${FONTS[id].q}&display=swap`; document.head.appendChild(l);
    }
    function applyFonts(font, numFont) {
      const f = FONTS[font] ? font : 'nunito', n = FONTS[numFont] ? numFont : 'fredoka'; loadFont(f); loadFont(n);
      const r = document.documentElement.style, base = ", system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      r.setProperty('--font-text', FONTS[f].family + base);
      // the original look keeps Fredoka for headings when Nunito is chosen
      r.setProperty('--font-head', (f === 'nunito' ? "'Fredoka', 'Nunito'" : FONTS[f].family) + base);
      r.setProperty('--font-num', FONTS[n].family + base);
    }
    function apply() {
      const { theme, mode } = get(); const t = THEMES[theme] || THEMES.duit;
      const dark = mode === 'dark' || (mode === 'auto' && mq.matches);
      const r = document.documentElement;
      r.dataset.mode = dark ? 'dark' : 'light';
      r.style.setProperty('--navy', dark ? t.da : t.a);
      r.style.setProperty('--navy-2', dark ? t.da2 : t.a2);
      r.style.setProperty('--on-accent', dark ? '#0C182D' : '#FFFFFF');
      const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? t.da : t.a;
      const g = get(); applyFonts(g.font, g.numFont);
    }
    function set(patch) { try { for (const k of ['theme', 'mode', 'font', 'numFont']) if (patch[k]) localStorage.setItem(k, patch[k]); } catch { /* ignore */ } apply(); }
    mq.addEventListener && mq.addEventListener('change', apply);
    apply();
    return { THEMES, FONTS, get, set, apply };
  })();

  /* The coin mascot: happy when things look good, worried below a limit, cheering after a save. */
  function coinSVG(mood, size = 46) {
    const face = mood === 'worried'
      ? '<circle cx="38" cy="47" r="5" fill="#12233F"/><circle cx="62" cy="47" r="5" fill="#12233F"/><path d="M30 37 L44 40 M70 37 L56 40" stroke="#12233F" stroke-width="3.5" stroke-linecap="round"/><path d="M38 68 Q50 60 62 68" fill="none" stroke="#12233F" stroke-width="4" stroke-linecap="round"/><path d="M82 30 Q88 40 82 44 Q76 40 82 30 Z" fill="#5BC0EB"/>'
      : mood === 'cheer'
        ? '<path d="M33 46 Q38 40 43 46" fill="none" stroke="#12233F" stroke-width="4" stroke-linecap="round"/><path d="M57 46 Q62 40 67 46" fill="none" stroke="#12233F" stroke-width="4" stroke-linecap="round"/><path d="M34 60 Q50 78 66 60 Z" fill="#12233F"/>'
        : '<path d="M32 46 Q37 40 42 46" fill="none" stroke="#12233F" stroke-width="5" stroke-linecap="round"/><path d="M58 46 Q63 40 68 46" fill="none" stroke="#12233F" stroke-width="5" stroke-linecap="round"/><path d="M34 60 Q50 76 66 60" fill="none" stroke="#12233F" stroke-width="5" stroke-linecap="round"/>';
    return `<svg class="coin" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="52" r="40" fill="#FFC83D" stroke="#E7A21A" stroke-width="5"/>${face}</svg>`;
  }

  /* ================= State ================= */
  let KEY = null;      // AES key, only in memory while unlocked
  let S = null;        // decrypted state
  let META = null;
  const ui = { tab: 'home', anchor: null, txFilter: { month: '', from: '', to: '', cat: '', dir: '', acct: '', q: '' }, shotsPath: [], review: null };

  function freshState() {
    return {
      version: 1,
      settings: { warnLimit: 0, critLimit: 0, periodMode: 'month', payDay: 0, autoLockMin: 2, backupDays: 7, lastBackup: 0, lastAccount: 'main', createdAt: Date.now() },
      accounts: [{ id: 'main', name: 'Main account', bank: '', start: null }],
      layouts: {},
      categories: P.DEFAULT_CATEGORIES.map((c) => ({ ...c, counts: c.id !== 'income' && c.id !== 'interbank' })),
      rules: {},
      txns: [],
      files: [],
    };
  }
  async function saveState() { await DB.put('state', 'main', await encryptJSON(KEY, S)); }
  const catById = (id) => S.categories.find((c) => c.id === id) || { id: 'other', name: 'Other', color: '#9aa3ad', counts: true };

  /* ================= Lock screen ================= */
  let pinBuf = '';
  let lockMode = 'unlock'; // 'unlock' | 'create' | 'confirm' | 'change-new' | 'change-confirm' | 'restore'
  let firstPin = '';
  let lockResolver = null;

  function buildKeypad() {
    const kp = $('#keypad');
    kp.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok']
      .map((k) => `<button data-k="${k}" class="${k.length > 1 ? 'txt' : ''}" aria-label="${k === 'del' ? 'Delete' : k === 'ok' ? 'Enter' : k}">${k === 'del' ? '⌫' : k === 'ok' ? 'Enter' : k}</button>`).join('');
    kp.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      const k = b.dataset.k;
      if (k === 'del') pinBuf = pinBuf.slice(0, -1);
      else if (k === 'ok') return submitPin();
      else if (pinBuf.length < 12) pinBuf += k;
      renderDots();
      if (lockMode === 'unlock' && META && pinBuf.length === META.pinLen) submitPin();
    });
    document.addEventListener('keydown', (e) => {
      if ($('#lock').classList.contains('hidden')) return;
      if (/^\d$/.test(e.key) && pinBuf.length < 12) { pinBuf += e.key; renderDots(); if (lockMode === 'unlock' && META && pinBuf.length === META.pinLen) submitPin(); }
      else if (e.key === 'Backspace') { pinBuf = pinBuf.slice(0, -1); renderDots(); }
      else if (e.key === 'Enter') submitPin();
    });
  }
  function renderDots() {
    const n = Math.max(6, pinBuf.length);
    $('#dots').innerHTML = Array.from({ length: n }, (_, i) => `<span class="${i < pinBuf.length ? 'on' : ''}"></span>`).join('');
    $('#keypad [data-k=ok]').disabled = pinBuf.length < 6;
  }
  function lockMsg(t) { $('#lockMsg').textContent = t || ''; }
  function shakeDots() { const d = $('#dots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); if (navigator.vibrate) navigator.vibrate(120); }
  function showLock(mode, title, sub) {
    lockMode = mode; pinBuf = ''; renderDots(); lockMsg('');
    $('#lockTitle').textContent = title; $('#lockSub').textContent = sub;
    $('#restoreLink').classList.toggle('hidden', mode !== 'create');
    $('#lock').classList.remove('hidden');
    Updater.show();
  }

  function throttleState() { try { return JSON.parse(localStorage.getItem('pinThrottle') || '{"n":0,"until":0}'); } catch { return { n: 0, until: 0 }; } }
  function setThrottle(t) { try { localStorage.setItem('pinThrottle', JSON.stringify(t)); } catch { /* ignore */ } }

  async function submitPin() {
    const pin = pinBuf;
    if (pin.length < 6) return;
    if (lockMode === 'create' || lockMode === 'change-new') {
      firstPin = pin; pinBuf = ''; renderDots();
      lockMode = lockMode === 'create' ? 'confirm' : 'change-confirm';
      $('#lockSub').textContent = 'Type the same PIN again to confirm';
      return;
    }
    if (lockMode === 'confirm' || lockMode === 'change-confirm') {
      if (pin !== firstPin) {
        shakeDots(); lockMsg("Those didn't match. Let's start again.");
        lockMode = lockMode === 'confirm' ? 'create' : 'change-new'; pinBuf = ''; firstPin = ''; renderDots();
        $('#lockSub').textContent = 'Choose a PIN of at least 6 digits';
        return;
      }
      if (lockMode === 'confirm') return createVault(pin);
      const r = lockResolver; lockResolver = null; $('#lock').classList.add('hidden'); r && r(pin); return;
    }
    if (lockMode === 'restore') { const r = lockResolver; lockResolver = null; r && r(pin); return; }
    // unlock
    const t = throttleState();
    if (Date.now() < t.until) { lockMsg(`Too many tries. Wait ${Math.ceil((t.until - Date.now()) / 1000)} s.`); pinBuf = ''; renderDots(); return; }
    lockMsg('Unlocking…');
    try {
      const key = await deriveKey(pin, META.salt, META.iter);
      await decrypt(key, META.verifier);
      setThrottle({ n: 0, until: 0 });
      KEY = key;
      S = await decryptJSON(KEY, await DB.get('state', 'main'));
      migrate();
      onUnlocked();
    } catch (e) {
      const n = t.n + 1;
      setThrottle({ n, until: n >= 5 ? Date.now() + Math.min(300, 30 * 2 ** (n - 5)) * 1000 : 0 });
      shakeDots(); pinBuf = ''; renderDots();
      lockMsg(n >= 5 ? 'Wrong PIN. Please wait a moment before trying again.' : 'Wrong PIN, try again.');
    }
  }

  async function createVault(pin) {
    lockMsg('Setting up…');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    KEY = await deriveKey(pin, salt);
    META = { salt, iter: ITER, pinLen: pin.length, verifier: await encrypt(KEY, enc.encode('ok')), created: Date.now() };
    await DB.put('meta', 'main', META);
    S = freshState();
    await saveState();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    onUnlocked();
    toast('All set! Your data is locked with your PIN and stays on this phone.', true);
  }

  function migrate() {
    S.settings = { ...freshState().settings, ...S.settings };
    if (!S.accounts || !S.accounts.length) {
      S.accounts = [{ id: 'main', name: 'Main account', start: S.settings.startBalance || null }];
      delete S.settings.startBalance;
    }
    for (const t of S.txns) if (!t.accountId) t.accountId = S.accounts[0].id;
    if (!S.layouts) S.layouts = {};
    XS();
    for (const c of P.DEFAULT_CATEGORIES) {
      const have = S.categories.find((x) => x.id === c.id);
      if (!have) S.categories.splice(Math.max(0, S.categories.length - 1), 0, { ...c, counts: c.id !== 'income' && c.id !== 'interbank' });
      else if (P.OLD_COLOURS[c.id] && have.color.toLowerCase() === P.OLD_COLOURS[c.id]) have.color = c.color; // brighter colours, unless you changed them
    }
    applyTransfers();
    ui.txFilter.acct = focusAcct();
  }

  function lock() {
    closeSettings(); $$('.trainer').forEach((e) => e.remove()); Nav.reset();
    KEY = null; S = null; ui.review = null;
    $$('.view').forEach((v) => { v.innerHTML = ''; });
    closeSheet();
    $('#app').classList.add('hidden');
    showLock('unlock', 'ShelWeDuit', 'Enter your PIN to open ShelWeDuit');
  }

  /* Auto-lock after inactivity, or when the app has been in the background too long. */
  let lastActive = Date.now(); let hiddenAt = 0;
  ['pointerdown', 'keydown', 'scroll'].forEach((ev) => addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (KEY && hiddenAt && Date.now() - hiddenAt > S.settings.autoLockMin * 60000) lock();
  });
  setInterval(() => { if (KEY && !busy && Date.now() - lastActive > S.settings.autoLockMin * 60000) lock(); }, 10000);
  let busy = false; // don't lock in the middle of reading files

  /* ================= App shell ================= */
  function onUnlocked() {
    $('#lock').classList.add('hidden'); $('#updCard').classList.add('hidden');
    $('#app').classList.remove('hidden');
    lastActive = Date.now();
    ui.anchor = null;
    Nav.guard();
    render();
    loadRelief();
    setTimeout(() => { if (KEY && S) maybeRecap(); }, 1200);
    setTimeout(warmUpOcr, 2500);
  }

  /* ---------- Back button and swipe-back ----------
     The phone's back gesture closes whatever is on top (a prompt, a sheet, the layout trainer, Settings),
     then goes back through the tabs you visited. On Home, it asks for a second press before leaving the app. */
  const Nav = (() => {
    let guarded = false, exitArmed = 0; const tabs = [];
    const guard = () => { if (!guarded && KEY) { history.pushState({ swd: 1 }, ''); guarded = true; } };
    const closeTop = () => {
      const sheets = $$('.sheet');
      const prompt = sheets.filter((s) => +s.style.zIndex > 41).pop();
      if (prompt) { const b = prompt.querySelector('[data-a="0"]'); if (b) b.click(); else { prompt.previousElementSibling && prompt.previousElementSibling.classList.contains('scrim') && prompt.previousElementSibling.remove(); prompt.remove(); } return true; }
      const tr = $('.trainer'); if (tr) { const c = tr.querySelector('#trClose'); if (c) c.click(); else tr.remove(); return true; }
      if (sheets.length) { closeSheet(); return true; }
      if ($('#setPage')) { closeSettings(); return true; }
      return false;
    };
    window.addEventListener('popstate', () => {
      guarded = false;
      if (!KEY) return; // locked: let the phone handle it
      if (closeTop()) return guard();
      if (tabs.length) { go(tabs.pop(), true); return guard(); }
      if (ui.tab !== 'home') { go('home', true); return guard(); }
      if (Date.now() - exitArmed < 2500) { history.back(); return; } // second press: leave the app
      exitArmed = Date.now(); toast('Press back again to close ShelWeDuit.'); guard();
    });
    return { guard, tabs, reset: () => { tabs.length = 0; } };
  })();

  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
  function go(tab, fromBack) {
    if (!fromBack && tab !== ui.tab) { Nav.tabs.push(ui.tab); if (Nav.tabs.length > 30) Nav.tabs.shift(); Nav.guard(); }
    ui.tab = tab;
    $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
    render();
    scrollTo({ top: 0 });
  }
  function render() {
    renderBalance();
    if (ui.tab === 'home') renderHome();
    if (ui.tab === 'upload') renderUpload();
    if (ui.tab === 'tx') renderTx();
    if (ui.tab === 'shots') renderShots();
  }
  $('#lockBtn').addEventListener('click', lock);
  $('#gearBtn').addEventListener('click', openSettings);

  /* ================= Accounts & balance ================= */
  const order = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0));
  const order2 = order;
  const effect = (t) => (t.dir === 'in' ? t.amount : -t.amount);
  const acctOf = (id) => S.accounts.find((a) => a.id === id) || S.accounts[0];
  // Which bank the app is showing: '' for all banks, or one account's id.
  const focusAcct = () => (S.settings.focus && S.accounts.some((a) => a.id === S.settings.focus) ? S.settings.focus : '');
  const inFocus = (t) => { const f = focusAcct(); return !f || (t.accountId || S.accounts[0].id) === f; };
  const ACCT_COLOURS = ['#0B7A6E', '#D97706', '#6366F1', '#E4572E', '#0EA5E9', '#A855F7', '#DB2777', '#65A30D'];
  const acctColour = (id) => ACCT_COLOURS[Math.max(0, S.accounts.findIndex((a) => a.id === id)) % ACCT_COLOURS.length];
  const acctShort = (a) => a.bank || a.name;
  const acctChip = (id) => `<span class="acct-chip" style="--c:${acctColour(id)}">${esc(acctShort(acctOf(id)))}</span>`;
  function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); const dt = new Date(y, m - 1, d + n); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`; }
  const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const shortDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)}`; };

  function accountBalance(acc) {
    const tx = S.txns.filter((t) => (t.accountId || S.accounts[0].id) === acc.id).sort(order);
    const anchored = tx.filter((t) => t.balance != null);
    const sb = acc.start;
    let base, baseDate, source;
    const a = anchored[anchored.length - 1];
    if (a && (!sb || a.date >= sb.date)) { base = a.balance; baseDate = a.date; source = 'bank'; }
    else if (sb) { base = sb.amount; baseDate = sb.date; source = 'start'; }
    else return null;
    const after = tx.filter((t) => t.date > baseDate || (t.mirror && t.date === baseDate));
    // A long gap with no entries after the known balance would make adding newer spending guesswork.
    if (after.length && dayGap(baseDate, after[0].date) > 7) {
      return { acc, value: P.round2(base), asOf: baseDate, estimated: false, source, stale: true };
    }
    const value = after.reduce((s, t) => s + effect(t), base);
    const asOf = after.length ? after[after.length - 1].date : baseDate;
    return { acc, value: P.round2(value), asOf, estimated: after.length > 0 || source === 'start', source };
  }
  function computeBalance() {
    const parts = S.accounts.map(accountBalance).filter(Boolean);
    if (!parts.length) return null;
    if (parts.length === 1 && S.accounts.length === 1) return parts[0];
    return { value: P.round2(parts.reduce((s, p) => s + p.value, 0)), asOf: parts.map((p) => p.asOf).sort()[0], parts,
      estimated: parts.some((p) => p.estimated), stale: parts.some((p) => p.stale), multi: true };
  }
  function alertLevel(v) {
    const { warnLimit: w, critLimit: c } = S.settings;
    if (c && v < c) return 'crit';
    if (w && v < w) return 'warn';
    return null;
  }

  // End-of-day balance for every day, per account, then added together.
  function balanceSeries(from, to, onlyAcct) {
    const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const total = days.map(() => null);
    for (const acc of S.accounts) {
      if (onlyAcct && acc.id !== onlyAcct) continue;
      const tx = S.txns.filter((t) => (t.accountId || S.accounts[0].id) === acc.id).sort(order);
      if (!tx.length) continue;
      const after = new Array(tx.length).fill(null);
      let k = tx.findIndex((t) => t.balance != null);
      if (k >= 0) {
        after[k] = tx[k].balance;
        for (let i = k + 1; i < tx.length; i++) after[i] = tx[i].balance != null ? tx[i].balance : after[i - 1] + effect(tx[i]);
        for (let i = k - 1; i >= 0; i--) after[i] = tx[i].balance != null ? tx[i].balance : after[i + 1] - effect(tx[i + 1]);
      } else if (acc.start) {
        let j = -1; tx.forEach((t, i) => { if (t.date <= acc.start.date) j = i; });
        if (j >= 0) { after[j] = acc.start.amount; for (let i = j - 1; i >= 0; i--) after[i] = after[i + 1] - effect(tx[i + 1]); }
        let run = acc.start.amount;
        for (let i = j + 1; i < tx.length; i++) { run += effect(tx[i]); after[i] = run; }
      } else continue;
      const eod = new Map(); tx.forEach((t, i) => eod.set(t.date, after[i]));
      let cur = null; let started = false;
      // carry the balance from before the window
      for (let i = tx.length - 1; i >= 0; i--) if (tx[i].date < from) { cur = after[i]; started = true; break; }
      days.forEach((d, i) => {
        if (eod.has(d)) { cur = eod.get(d); started = true; }
        if (started && cur != null && d <= todayISO()) total[i] = (total[i] || 0) + cur;
      });
    }
    return days.map((d, i) => ({ d, v: total[i] == null ? null : P.round2(total[i]) }));
  }

  let shownBal = null;
  function shownBalance() {
    const f = focusAcct();
    if (!f) return computeBalance();
    const b = accountBalance(acctOf(f));
    return b ? { ...b, focus: true } : null;
  }
  function renderBalance() {
    const b = shownBalance();
    const el = $('#balVal'); const badge = $('#balBadge');
    if (!b && focusAcct()) {
      el.textContent = '—'; badge.className = 'bal-badge hidden'; $('#balCoin').innerHTML = coinSVG('happy', 46);
      $('#balSub').textContent = `${acctOf(focusAcct()).name}: no balance yet · tap to switch`; return;
    }
    if (!b) {
      el.textContent = '—'; badge.className = 'bal-badge hidden'; $('#balCoin').innerHTML = coinSVG('happy', 46);
      $('#balSub').textContent = S.txns.length ? 'Set a starting balance in Settings' : 'Upload a screenshot or statement to begin'; return;
    }
    animateNumber(el, shownBal ?? b.value, b.value, fmt); shownBal = b.value;
    const tot = b.focus ? computeBalance() : b;
    const lvl = tot && alertLevel(tot.value);
    $('#balCoin').innerHTML = coinSVG(lvl ? 'worried' : 'happy', 46);
    badge.className = 'bal-badge ' + (lvl || 'hidden');
    badge.textContent = (b.focus ? 'Total ' : '') + (lvl === 'crit' ? 'below critical limit' : lvl === 'warn' ? 'below warning limit' : '');
    if (!b.focus) badge.textContent = badge.textContent.replace(/^b/, 'B');
    $('#balSub').textContent = b.focus
      ? `${acctOf(focusAcct()).name} · as of ${niceDate(b.asOf)} · tap to switch`
      : b.multi
      ? `All banks (${b.parts.length}) · tap for details or to switch`
      : b.stale ? `As of ${niceDate(b.asOf)}. Add a website screenshot or a starting balance to bring it up to date.`
        : `As of ${niceDate(b.asOf)}` + (b.estimated ? ' · worked out from your entries' : b.source === 'start' ? ' · your starting balance' : ' · from your bank');
  }
  $('#balTap').addEventListener('click', () => {
    if (!S) return;
    const f = focusAcct(); const tot = computeBalance();
    const parts = S.accounts.map((a) => accountBalance(a) || { acc: a });
    const row = (id, title, sub, val, colour) => `<button class="set-row focus-row ${f === id ? 'on' : ''}" data-focus="${id}">
      ${colour ? `<span class="acct-dot" style="background:${colour}"></span>` : '<span class="acct-dot all">≡</span>'}
      <div class="grow" style="text-align:left"><b>${esc(title)}</b><div class="tiny">${sub}</div></div>
      <div class="num"><b>${val}</b></div><span class="tick">${f === id ? '✓' : ''}</span></button>`;
    openSheet(`<h3>Balances</h3><p class="tiny" style="margin:-4px 0 10px">Tap one to show just that bank across the app, or All banks to see everything together.</p>
      <div class="set">${S.accounts.length > 1 ? row('', 'All banks', `${parts.filter((p) => p.value != null).length} of ${S.accounts.length} with a balance`, tot ? fmt(tot.value) : '—', null) : ''}
      ${parts.map((p) => row(p.acc.id, p.acc.name + (p.acc.bank && p.acc.bank !== p.acc.name ? ` · ${p.acc.bank}` : ''),
        p.value == null ? 'No balance yet. Add a website screenshot or a starting balance.' : `As of ${niceDate(p.asOf)}${p.stale ? ' · out of date' : p.estimated ? ' · worked out from your entries' : ''}`,
        p.value == null ? '—' : fmt(p.value), acctColour(p.acc.id))).join('')}</div>
      ${S.settings.warnLimit || S.settings.critLimit ? `<p class="tiny" style="margin-top:12px">Alerts (on the total of all banks): warning below ${fmt(S.settings.warnLimit || 0)}, critical below ${fmt(S.settings.critLimit || 0)}.</p>` : ''}`);
    $$('.focus-row').forEach((b) => b.onclick = async () => {
      S.settings.focus = b.dataset.focus; ui.txFilter.acct = b.dataset.focus; ui.anchor = null;
      await saveState(); closeSheet(); render();
      toast(b.dataset.focus ? `Showing ${acctOf(b.dataset.focus).name} only.` : 'Showing all banks.');
    });
  });
  function animateNumber(el, from, to, f) {
    if (reduceMotion || from === to) { el.textContent = f(to); return; }
    const t0 = performance.now(), dur = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - k, 3); el.textContent = f(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  /* ================= Periods: calendar month or pay cycle ================= */
  // A move between your own accounts is money out of one and money in to the other, so it's left out of combined totals.
  const counts = (t) => t.dir === 'out' && !t.internal && catById(t.category).counts !== false;
  const isIn = (t) => t.dir === 'in' && (!t.internal || !!focusAcct());
  // Both sides of a transfer between your own accounts go in the Inter-bank transfers category; the old one is kept to put back.
  function markTransfer(t, pairId, mode) {
    if (t.category !== 'interbank') t.prevCategory = t.category;
    t.category = 'interbank'; t.internal = true; t.internalMode = mode;
    if (pairId) t.pair = pairId; else delete t.pair;
  }
  function unmarkTransfer(t) {
    if (t.category === 'interbank') t.category = t.prevCategory && t.prevCategory !== 'interbank' ? t.prevCategory : (t.dir === 'in' ? 'income' : 'transfers');
    delete t.prevCategory; delete t.internal; delete t.pair;
  }
  // An entry added to the other bank to match a transfer you marked, until that bank's own entry is uploaded.
  function makeMirror(t, accId) {
    const m = { id: uid(), date: t.date, desc: t.desc, detail: 'Added to match the transfer', amount: t.amount, dir: t.dir === 'out' ? 'in' : 'out',
      balance: null, category: 'interbank', accountId: accId, serial: '', seq: 1e6, fileId: null, source: 'match', addedAt: Date.now(),
      mirror: true, internal: true, internalMode: 'manual', pair: t.id };
    S.txns.push(m); return m;
  }
  // Link a saved entry to the other side of the transfer in account `target` ('?' = one of my accounts, not set).
  function linkTransfer(t, target) {
    const old = t.pair && S.txns.find((x) => x.id === t.pair);
    if (old && (target === '?' || old.accountId === target)) { markTransfer(t, old.id, 'manual'); markTransfer(old, t.id, 'manual'); return old; }
    if (old) { if (old.mirror) S.txns = S.txns.filter((x) => x.id !== old.id); else { unmarkTransfer(old); old.internalMode = 'off'; } }
    markTransfer(t, null, 'manual');
    const pool = S.txns.filter((x) => x.id === t.id || (!x.mirror && !(x.internal && x.pair) && x.accountId !== t.accountId && (target === '?' || x.accountId === target)));
    const pair = P.pairTransfers(pool).find(([o, i]) => o === t.id || i === t.id);
    const other = pair && S.txns.find((x) => x.id === (pair[0] === t.id ? pair[1] : pair[0]));
    if (other) { markTransfer(other, t.id, 'manual'); t.pair = other.id; return other; }
    if (target !== '?') { const m = makeMirror(t, target); t.pair = m.id; return m; }
    return null;
  }
  // While reviewing: spot new entries that match one already saved in another of your accounts.
  function suggestTransfers(R) {
    if (S.accounts.length < 2) return;
    const items = R.items.filter((it) => !it.dup);
    const pool = [...items.map((it) => ({ id: 'rv:' + it.key, accountId: R.account, dir: it.dir, amount: it.amount, date: it.date, desc: it.desc, detail: it.detail })),
      ...S.txns.filter((x) => !x.mirror && !(x.internal && x.pair) && x.accountId !== R.account)];
    for (const [o, i] of P.pairTransfers(pool)) {
      const [mine, theirs] = String(o).startsWith('rv:') ? [o, i] : [i, o];
      if (!String(mine).startsWith('rv:') || String(theirs).startsWith('rv:')) continue;
      const it = R.items.find((x) => 'rv:' + x.key === mine);
      if (it.ownOff || it.catSet) continue;
      it.prevGuess = it.category; it.category = 'interbank'; it.ownAcct = S.txns.find((x) => x.id === theirs).accountId; it.ownFound = true;
    }
  }
  function applyTransfers() {
    if (!S) return;
    // tidy matching entries: drop ones whose transfer is gone, and swap in the bank's real entry once it's uploaded
    S.txns = S.txns.filter((m) => !m.mirror || S.txns.some((x) => x.id === m.pair && x.pair === m.id));
    for (const m of S.txns.filter((x) => x.mirror)) {
      const real = S.txns.find((x) => !x.mirror && x.id !== m.pair && x.accountId === m.accountId && x.dir === m.dir
        && Math.abs(x.amount - m.amount) < 0.005 && dayGap(x.date < m.date ? x.date : m.date, x.date < m.date ? m.date : x.date) <= 3 && !(x.internal && x.pair));
      if (!real) continue;
      const partner = S.txns.find((x) => x.id === m.pair);
      S.txns = S.txns.filter((x) => x.id !== m.id);
      markTransfer(real, partner.id, 'manual'); partner.pair = real.id;
    }
    for (const t of S.txns) if (!t.mirror && t.internalMode !== 'manual' && t.internalMode !== 'off') { unmarkTransfer(t); delete t.internalMode; }
    if (S.accounts.length >= 2) {
      // a transfer you marked yourself whose other side wasn't saved yet can still be matched
      const free = S.txns.filter((t) => !t.mirror && (!t.internalMode || (t.internalMode === 'manual' && !t.pair)));
      for (const [o, i] of P.pairTransfers(free)) {
        const a = S.txns.find((t) => t.id === o), b = S.txns.find((t) => t.id === i);
        const mode = a.internalMode === 'manual' || b.internalMode === 'manual' ? 'manual' : 'auto';
        markTransfer(a, b.id, mode); markTransfer(b, a.id, mode);
      }
    }
    for (const t of S.txns) if (t.internal && t.category !== 'interbank') markTransfer(t, t.pair, t.internalMode);
    // a manual pair whose partner was deleted stays marked on its own
  }
  const isSalary = (t) => (t.salary === true) || (t.salary !== false && t.dir === 'in' && /PAYROLL|SALARY|GAJI/i.test(`${t.desc} ${t.detail}`));
  function salaryDates() { return [...new Set(S.txns.filter(isSalary).map((t) => t.date))].sort(); }
  function payDay() {
    if (S.settings.payDay) return S.settings.payDay;
    const sd = salaryDates(); return sd.length ? +sd[sd.length - 1].slice(8) : 25;
  }
  function clampDay(y, m, d) { const dim = new Date(y, m, 0).getDate(); return `${y}-${pad(m)}-${pad(Math.min(d, dim))}`; }
  function fixedStart(date) {
    let [y, m] = date.split('-').map(Number);
    let s = clampDay(y, m, payDay());
    if (s > date) { m--; if (m < 1) { m = 12; y--; } s = clampDay(y, m, payDay()); }
    return s;
  }
  function nextMonthSameDay(iso) { let [y, m, d] = iso.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return clampDay(y, m, d); }
  function periodFor(date) {
    if (S.settings.periodMode !== 'cycle') {
      const [y, m] = date.split('-').map(Number); const dim = new Date(y, m, 0).getDate();
      return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(dim)}`, label: `${MONTHS[m - 1]} ${y}`, short: MONTHS[m - 1].slice(0, 3) };
    }
    const sd = salaryDates();
    const prev = [...sd].reverse().find((d) => d <= date);
    const next = sd.find((d) => d > date);
    let start = prev || fixedStart(date);
    let end = next ? addDays(next, -1) : addDays(nextMonthSameDay(start), -1);
    let projected = !next;
    if (end < date) { start = fixedStart(date); end = addDays(nextMonthSameDay(start), -1); projected = true; }
    if (dayGap(start, end) > 40) end = addDays(nextMonthSameDay(start), -1);
    return { start, end, projected, label: `${shortDate(start)} – ${shortDate(end)} ${end.slice(0, 4)}`, short: shortDate(start), cycle: true };
  }
  const prevPeriod = (p) => periodFor(addDays(p.start, -1));
  const nextPeriod = (p) => periodFor(addDays(p.end, 1));
  const inPeriod = (p) => S.txns.filter((t) => t.date >= p.start && t.date <= p.end && inFocus(t));
  function defaultAnchor() {
    const today = todayISO();
    if (!S.txns.length) return today;
    const p = periodFor(today);
    if (inPeriod(p).length) return today;
    return S.txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  }

  /* ================= Extras (version 2.1) =================
     Budgets, bill reminders, recap with missions and badges, savings goals, export and the tax helper.
     Each can be switched off in Settings → Features. Everything is worked out on the phone from your own entries. */
  const XS = () => {
    if (!S.extras) S.extras = {};
    const x = S.extras;
    for (const [k, v] of Object.entries({ budgets: {}, budgetOff: {}, nudged: {}, billsIgnore: {}, billsForce: {}, billsEdit: {}, goals: [], missions: {}, results: {}, badges: {}, recapSeen: {} })) if (x[k] === undefined) x[k] = v;
    return x;
  };
  const roundUp10 = (n) => Math.max(10, Math.ceil(n / 10) * 10);
  const inRange = (p) => S.txns.filter((t) => t.date >= p.start && t.date <= p.end);
  const spentIn = (p, cat) => inRange(p).filter((t) => counts(t) && (!cat || t.category === cat)).reduce((s, t) => s + t.amount, 0);
  const moneyIn = (p) => inRange(p).filter((t) => t.dir === 'in' && !t.internal).reduce((s, t) => s + t.amount, 0);
  const curPeriod = () => periodFor(todayISO());
  const firstDate = () => S.txns.reduce((m, t) => (!m || t.date < m ? t.date : m), '');
  // up to 3 complete periods before p that have any entries
  function pastPeriods(p, n = 3) {
    const out = []; let q = prevPeriod(p); const first = firstDate();
    while (out.length < n && first && q.end >= first) { if (q.start >= first || inRange(q).length) out.push(q); q = prevPeriod(q); }
    return out;
  }
  const spendCats = () => S.categories.filter((c) => c.counts !== false && !['income', 'interbank'].includes(c.id));
  function bar(pct, cls = '') { return `<div class="xbar ${cls}"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></div>`; }

  /* ----- Category budgets ----- */
  function suggestBudget(cat) {
    const past = pastPeriods(curPeriod());
    if (!past.length) return null;
    const avg = past.reduce((s, q) => s + spentIn(q, cat), 0) / past.length;
    return avg > 0 ? roundUp10(avg) : null;
  }
  // Budgets you're tracking (paused ones are left out of nudges, recaps and badges).
  function budgetRows(p, withPaused) {
    const B = XS().budgets, off = XS().budgetOff;
    return Object.entries(B).filter(([c, v]) => v > 0 && (withPaused || !off[c])).map(([cat, lim]) => { const sp = spentIn(p, cat); return { cat, lim, sp, pct: (sp / lim) * 100 }; })
      .sort((a, b) => b.pct - a.pct);
  }
  function budgetsCard(p) {
    const all = budgetRows(p, true);
    if (!all.length) return `<div class="card xcard"><h2>Budgets</h2><div class="small muted">Set a monthly limit for each category. I'll suggest amounts from your usual spending, so it only takes a minute.</div><button class="btn primary block" id="xBudSet" style="margin-top:10px">Set budgets</button></div>`;
    const off = XS().budgetOff; const nm = (r) => capWords(catById(r.cat).name);
    // A to Z, with paused budgets moved to the bottom
    const rows = all.sort((x, y) => (!!off[x.cat] - !!off[y.cat]) || nm(x).localeCompare(nm(y), 'en', { sensitivity: 'base' }));
    const over = rows.filter((r) => !off[r.cat] && r.pct > 100).length;
    return `<div class="card xcard"><div class="row between"><h2>Budgets</h2><button class="link" id="xBudSet">Edit</button></div>
      ${over ? `<div class="tiny" style="color:var(--spend);margin:-4px 0 8px">${over} over budget</div>` : ''}
      ${rows.map((r) => { const c = catById(r.cat); const paused = !!off[r.cat];
        return `<div class="xrow xbud ${paused ? 'paused' : ''}"><div class="row between small"><span><span class="sw" style="background:${c.color}"></span>${esc(nm(r))}</span><span class="num">${fmt0(r.sp)} <span class="muted">of ${fmt0(r.lim)}</span></span></div>
          ${paused ? '' : `<div class="xline"><div class="xthin"><i style="width:${Math.max(1.5, Math.min(100, r.pct))}%;background:${c.color}"></i></div><span class="pc ${r.pct > 100 ? 'xover' : ''}">${Math.round(r.pct)}%</span></div>`}
          <div class="row between tiny"><label class="xtick"><input type="checkbox" data-budon="${r.cat}" ${paused ? '' : 'checked'}> ${paused ? 'Paused' : 'Tracking'}</label>
          ${paused ? '' : `<span class="${r.pct > 100 ? 'xover' : 'muted'}">${r.pct > 100 ? `${fmt0(r.sp - r.lim)} over` : `${fmt0(r.lim - r.sp)} left`}</span>`}</div></div>`; }).join('')}</div>`;
  }
  function openBudgets() {
    const B = XS().budgets;
    const cats = spendCats();
    const sug = Object.fromEntries(cats.map((c) => [c.id, suggestBudget(c.id)]));
    const anySug = Object.values(sug).some(Boolean);
    openSheet(`<h3>Budgets</h3><p class="tiny" style="margin:-6px 0 10px">A limit for each ${S.settings.periodMode === 'cycle' ? 'pay cycle' : 'month'}. Leave a box empty for no budget.${anySug ? ' Suggestions come from your last few months.' : ''}</p>
      ${anySug ? '<button class="btn block" id="xSugAll" style="margin-bottom:10px">✨ Use all suggestions</button>' : ''}
      <div class="set">${cats.sort((a, b) => (FIXED.includes(a.id) - FIXED.includes(b.id)) || (sug[b.id] || 0) - (sug[a.id] || 0)).map((c) => `<div class="set-row"><span class="sw" style="background:${c.color}"></span><div class="grow"><b>${esc(capWords(c.name))}</b>${sug[c.id] ? `<div class="tiny">Usually about ${fmt0(sug[c.id])}${FIXED.includes(c.id) ? ' · fixed cost, optional' : ''}</div>` : ''}</div>
        <input type="number" inputmode="decimal" min="0" step="10" data-bud="${c.id}" placeholder="${sug[c.id] ? sug[c.id] : 'None'}" value="${B[c.id] || ''}" style="max-width:110px"></div>`).join('')}</div>
      <button class="btn primary block" id="xBudSave" style="margin-top:12px">Save budgets</button>`);
    // fixed costs like loans and school fees don't need a budget, so "Use all suggestions" skips them
    $('#xSugAll') && ($('#xSugAll').onclick = () => $$('[data-bud]').forEach((i) => { if (sug[i.dataset.bud] && !FIXED.includes(i.dataset.bud)) i.value = sug[i.dataset.bud]; }));
    $('#xBudSave').onclick = async () => {
      const nb = {}; $$('[data-bud]').forEach((i) => { const v = parseFloat(i.value); if (v > 0) nb[i.dataset.bud] = Math.round(v * 100) / 100; });
      XS().budgets = nb; await saveState(); closeSheet(); render(); toast(Object.keys(nb).length ? 'Budgets saved. Steady lah!' : 'Budgets cleared.', true);
    };
  }
  // A friendly nudge when a budget reaches 80% or goes over in the current period (once each).
  function budgetNudges() {
    if (!featureOn('budgets')) return false;
    const p = curPeriod(); const N = XS().nudged; const seen = N[p.start] || (N[p.start] = {});
    let msg = null, changed = false;
    for (const r of budgetRows(p)) {
      const lvl = r.pct > 100 ? 100 : r.pct >= 80 ? 80 : 0;
      if (lvl && (seen[r.cat] || 0) < lvl) {
        seen[r.cat] = lvl; changed = true;
        const n = capWords(catById(r.cat).name);
        msg = lvl === 100 ? `Alamak! ${n} is ${fmt0(r.sp - r.lim)} over its ${fmt0(r.lim)} budget.` : `Steady lah! ${n} is at ${Math.round(r.pct)}% of its ${fmt0(r.lim)} budget.`;
      }
    }
    for (const k of Object.keys(N)) if (k < addDays(p.start, -120)) delete N[k];
    if (msg) setTimeout(() => toast(msg), 900);
    return changed;
  }

  /* ----- Bill reminders ----- */
  const BILL_CATS = ['loans', 'utilities', 'phone', 'education', 'cards', 'giving'];
  const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
  function addMonths(iso, n, day) {
    const [y, m] = iso.split('-').map(Number); const dt = new Date(y, m - 1 + n, 1);
    const dim = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(Math.min(day, dim))}`;
  }
  function detectBills() {
    const groups = new Map();
    for (const t of S.txns) {
      if (t.dir !== 'out' || t.internal || t.mirror) continue;
      const k = P.normKey(t.desc); if (!k) continue;
      if (['food', 'groceries', 'shopping', 'transport', 'cash'].includes(t.category) && !XS().billsForce[k]) continue;
      if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t);
    }
    const today = todayISO(); const ignore = XS().billsIgnore, force = XS().billsForce, edits = XS().billsEdit; const bills = [];
    for (const [key, ts] of groups) {
      if (ignore[key]) continue;
      if (force[key]) { const b = forcedBill(key, ts, today); if (b) bills.push(b); continue; }
      // one entry per month (the biggest), oldest first
      const byMonth = new Map(); for (const t of ts) { const m = t.date.slice(0, 7); if (!byMonth.has(m) || byMonth.get(m).amount < t.amount) byMonth.set(m, t); }
      const occ = [...byMonth.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
      if (occ.length < 2) continue;
      const gaps = occ.slice(1).map((t, i) => monthsBetween(occ[i].date, t.date));
      const every = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      if (![1, 3].includes(every) || gaps.filter((g) => g === every).length < gaps.length * 0.6) continue;
      const billish = BILL_CATS.includes(occ[occ.length - 1].category);
      if (occ.length < (billish ? 2 : 3)) continue;
      const amts = occ.map((t) => t.amount).sort((a, b) => a - b); const med = amts[Math.floor(amts.length / 2)];
      if (occ.slice(-3).some((t) => Math.abs(t.amount - med) > med * 0.25)) continue;
      const days = occ.map((t) => +t.date.slice(8)).sort((a, b) => a - b); const day = days[Math.floor(days.length / 2)];
      if (days[days.length - 1] - days[0] > 10 && occ.length < 4) continue;
      const last = occ[occ.length - 1];
      if (monthsBetween(last.date, today) > every + 1) continue; // stopped
      const next = addMonths(last.date, every, day);
      bills.push(withEdits({ key, name: last.desc, amount: last.amount, every, day, cat: last.category, last: last.date, next, inDays: dayGap(today, next), accountId: last.accountId }, today));
    }
    return bills.sort((a, b) => (a.next < b.next ? -1 : 1));
  }
  // A payment you ticked as a bill: repeats monthly unless the dates say every 3 months.
  function forcedBill(key, ts, today) {
    const occ = [...ts].sort((x, y) => (x.date < y.date ? -1 : 1)); const last = occ[occ.length - 1];
    const gaps = occ.slice(1).map((t, i) => monthsBetween(occ[i].date, t.date)).filter((g) => g > 0);
    const every = gaps.length && gaps.every((g) => g === 3) ? 3 : 1; const day = +last.date.slice(8);
    const next = addMonths(last.date, every, day);
    return withEdits({ key, name: last.desc, amount: last.amount, every, day, cat: last.category, last: last.date, next, inDays: dayGap(today, next), accountId: last.accountId, ticked: true }, today);
  }
  // Your corrections: a new name, how often it repeats, the usual day, or the next due date (until that one is paid).
  function withEdits(b, today) {
    const e = XS().billsEdit[b.key]; if (!e) return b;
    if (e.name) b.name = e.name;
    if (e.every) b.every = e.every;
    if (e.day) b.day = e.day;
    if (e.every || e.day) b.next = addMonths(b.last, b.every, b.day);
    if (e.next && b.last < addDays(e.next, -10)) b.next = e.next; // a paid bill moves on to its usual date
    b.custom = true; b.inDays = dayGap(today, b.next);
    return b;
  }
  const isBillKey = (key, bills) => bills.some((b) => b.key === key);
  const dueLabel = (b) => (b.inDays < 0 ? `${-b.inDays} day${b.inDays === -1 ? '' : 's'} late?` : b.inDays === 0 ? 'Due today' : b.inDays === 1 ? 'Due tomorrow' : `In ${b.inDays} days`);
  // One bill at a time, switching every 5 seconds. Tap it to rename it or correct its due date.
  let billTimer = null;
  function billsCard() {
    const all = detectBills();
    let show = all.filter((b) => b.inDays <= 10 && b.inDays >= -7);
    const soon = show.length > 0; if (!soon) show = all.slice(0, 3);
    if (!all.length) return `<div class="card xcard"><h2>Upcoming bills</h2><div class="small muted">No regular bills found yet. They appear once a payment repeats, or tick "Bill" on a payment in Transactions.</div></div>`;
    return `<div class="card xcard"><div class="row between"><h2>Upcoming bills</h2><button class="link" id="xBills">All ${all.length}</button></div>
      ${soon ? '' : '<div class="tiny muted" style="margin:-4px 0 6px">Nothing due in the next 10 days. Coming up:</div>'}
      <div class="xslides" id="xSlides">${show.map((b, i) => `<div class="xbill xslide ${i ? '' : 'on'} ${b.inDays <= 3 ? 'hot' : ''}" data-bill="${esc(b.key)}"><span class="sw" style="background:${catById(b.cat).color}"></span><div class="grow"><b>${esc(b.name)}</b><div class="tiny">${niceDate(b.next, false)}${S.accounts.length > 1 ? ' · ' + esc(acctShort(acctOf(b.accountId))) : ''}${b.custom ? ' · edited' : ''}</div></div><div style="text-align:right"><div class="num"><b>${fmt(b.amount)}</b></div><div class="tiny xdue">${dueLabel(b)}</div></div></div>`).join('')}</div>
      ${show.length > 1 ? `<div class="xdots">${show.map((_, i) => `<i class="${i ? '' : 'on'}" data-dot="${i}"></i>`).join('')}</div>` : ''}</div>`;
  }
  function startBillSlides() {
    clearInterval(billTimer);
    const box = $('#xSlides'); if (!box) return;
    const slides = $$('.xslide', box), dots = $$('.xdots i'); let i = 0;
    const goTo = (n) => { i = (n + slides.length) % slides.length; slides.forEach((s, k) => s.classList.toggle('on', k === i)); dots.forEach((d, k) => d.classList.toggle('on', k === i)); };
    dots.forEach((d) => d.onclick = (e) => { e.stopPropagation(); goTo(+d.dataset.dot); });
    slides.forEach((s) => s.onclick = () => openBillEdit(s.dataset.bill));
    if (slides.length > 1) billTimer = setInterval(() => { if (!document.body.contains(box)) return clearInterval(billTimer); if (!document.hidden) goTo(i + 1); }, 5000);
  }
  function openBillEdit(key) {
    const b = detectBills().find((x) => x.key === key); if (!b) return;
    const X = XS(); const e = X.billsEdit[key] || {};
    openSheet(`<h3>Edit bill</h3><p class="tiny" style="margin:-6px 0 10px">Last paid ${niceDate(b.last, false)} · ${fmt(b.amount)}</p>
      <label class="field"><span>Name</span><input type="text" id="bName" value="${esc(e.name || '')}" placeholder="${esc(b.name)}"></label>
      <label class="field"><span>Next due date</span><input type="date" id="bNext" value="${b.next}"></label>
      <label class="row small" style="margin:-4px 0 12px"><input type="checkbox" id="bKeepDay" ${e.day ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--navy)"> Use this day for every future due date</label>
      <label class="field"><span>Repeats</span><select id="bEvery"><option value="1" ${b.every === 1 ? 'selected' : ''}>Every month</option><option value="3" ${b.every === 3 ? 'selected' : ''}>Every 3 months</option></select></label>
      <div class="row" style="gap:8px"><button class="btn" id="bNot">Not a bill</button>${X.billsEdit[key] ? '<button class="btn" id="bReset">Undo my changes</button>' : ''}<span class="spacer"></span><button class="btn primary" id="bSave">Save</button></div>`);
    $('#bSave').onclick = async () => {
      const name = $('#bName').value.trim(), next = $('#bNext').value, every = +$('#bEvery').value;
      const ne = {}; if (name) ne.name = name; if (every !== b.every || e.every) ne.every = every;
      if (next && next !== b.next) { ne.next = next; if ($('#bKeepDay').checked) ne.day = +next.slice(8); }
      else if ($('#bKeepDay').checked) ne.day = e.day || +b.next.slice(8);
      if (Object.keys(ne).length) X.billsEdit[key] = ne; else delete X.billsEdit[key];
      await saveState(); closeSheet(); render(); toast('Bill updated.', true);
    };
    $('#bNot').onclick = async () => { X.billsIgnore[key] = 1; delete X.billsForce[key]; await saveState(); closeSheet(); render(); toast('Hidden. You can bring it back from All bills.'); };
    $('#bReset') && ($('#bReset').onclick = async () => { delete X.billsEdit[key]; await saveState(); closeSheet(); render(); });
  }
  function openBills() {
    const all = detectBills(); const ign = XS().billsIgnore;
    openSheet(`<h3>Your regular bills</h3><p class="tiny" style="margin:-6px 0 10px">Found from payments that repeat every month or every 3 months, plus any you ticked as a bill. Tap one to rename it or correct its due date.</p>
      <div class="set">${all.map((b) => `<div class="set-row"><div class="grow" data-bedit="${esc(b.key)}" style="cursor:pointer"><b>${esc(b.name)}</b><div class="tiny">${fmt(b.amount)} · ${b.every === 1 ? 'monthly' : 'every 3 months'} · next ${niceDate(b.next, false)}${b.custom ? ' · edited' : ''}</div></div><button class="btn" data-ign="${esc(b.key)}" style="padding:6px 10px">Not a bill</button></div>`).join('') || '<div class="set-row tiny">No regular bills found yet. They show up once a payment repeats.</div>'}</div>
      ${Object.keys(ign).length ? `<button class="btn block" id="xBillsReset" style="margin-top:10px">Show ${Object.keys(ign).length} hidden again</button>` : ''}`);
    $$('[data-ign]').forEach((b) => b.onclick = async () => { ign[b.dataset.ign] = 1; delete XS().billsForce[b.dataset.ign]; await saveState(); openBills(); render(); });
    $$('[data-bedit]').forEach((r) => r.onclick = () => openBillEdit(r.dataset.bedit));
    $('#xBillsReset') && ($('#xBillsReset').onclick = async () => { XS().billsIgnore = {}; await saveState(); openBills(); render(); });
  }

  /* ----- Missions, recap, badges and streaks ----- */
  const FIXED = ['loans', 'cards', 'education', 'interbank', 'income', 'transfers'];
  function makeMissions(p) {
    const past = pastPeriods(p);
    if (!past.length) return [];
    const avgCat = new Map();
    for (const q of past) for (const t of inRange(q).filter(counts)) if (!FIXED.includes(t.category)) avgCat.set(t.category, (avgCat.get(t.category) || 0) + t.amount / past.length);
    const top = [...avgCat.entries()].sort((a, b) => b[1] - a[1]);
    const avgTotal = past.reduce((s, q) => s + spentIn(q), 0) / past.length;
    const ms = [];
    if (top[0] && top[0][1] >= 30) ms.push({ id: 'cat1', type: 'cat', cat: top[0][0], target: roundUp10(top[0][1] * 0.9) });
    if (top[1] && top[1][1] >= 30) ms.push({ id: 'cat2', type: 'cat', cat: top[1][0], target: roundUp10(top[1][1] * 0.9) });
    if (avgTotal > 0) ms.push({ id: 'total', type: 'total', target: roundUp10(avgTotal * 0.95) });
    ms.push({ id: 'upload', type: 'upload' });
    return ms.slice(0, 3);
  }
  function missionsFor(p) {
    const M = XS().missions;
    if (!M[p.start]) { const ms = makeMissions(p); if (!ms.length) return []; M[p.start] = ms; }
    return M[p.start];
  }
  const weeksOf = (p) => { const w = []; for (let d = p.start; d <= p.end; d = addDays(d, 7)) w.push([d, addDays(d, 6) > p.end ? p.end : addDays(d, 6)]); return w; };
  const isoOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  function missionState(m, p, final) {
    if (m.type === 'upload') {
      const ups = new Set(S.txns.filter((t) => t.addedAt).map((t) => isoOf(t.addedAt)));
      const wk = weeksOf(p).filter(([a]) => final || a <= todayISO());
      const hit = wk.filter(([a, b]) => [...ups].some((u) => u >= a && u <= b)).length;
      return { title: 'Upload at least once every week', val: hit, of: weeksOf(p).length, pct: (hit / weeksOf(p).length) * 100, done: final ? hit >= weeksOf(p).length : hit >= wk.length, label: `${hit} of ${weeksOf(p).length} weeks` };
    }
    const sp = m.type === 'cat' ? spentIn(p, m.cat) : spentIn(p);
    const name = m.type === 'cat' ? capWords(catById(m.cat).name) : 'everything';
    return { title: m.type === 'cat' ? `Keep ${name} under ${fmt0(m.target)}` : `Spend less than ${fmt0(m.target)} in total`, val: sp, of: m.target, pct: (sp / m.target) * 100,
      done: sp <= m.target, label: sp <= m.target ? `${fmt0(m.target - sp)} to spare` : `${fmt0(sp - m.target)} over` };
  }
  function streak() {
    const R = XS().results; let n = 0; let q = prevPeriod(curPeriod());
    while (R[q.start] && R[q.start].total > 0 && R[q.start].done >= Math.min(2, R[q.start].total)) { n++; q = prevPeriod(q); }
    return n;
  }
  const BADGES = [
    { id: 'first', icon: '📸', name: 'First upload', how: 'Save your first transactions' },
    { id: 'planner', icon: '🧮', name: 'Budget planner', how: 'Set your budgets' },
    { id: 'boss', icon: '🏆', name: 'Budget boss', how: 'Keep every budget in a month or pay cycle' },
    { id: 'green', icon: '🌱', name: 'In the green', how: 'Get more money in than you spend in a month or pay cycle' },
    { id: 'mission', icon: '🎯', name: 'Mission complete', how: 'Finish every mission in a month or pay cycle' },
    { id: 'streak3', icon: '🔥', name: 'On a roll', how: 'Finish missions 3 times in a row' },
    { id: 'dream', icon: '💭', name: 'Dream big', how: 'Create a savings goal' },
    { id: 'goal', icon: '🎉', name: 'Goal getter', how: 'Reach a savings goal' },
    { id: 'banks', icon: '🏦', name: 'Bank juggler', how: 'Track two or more banks' },
    { id: 'safe', icon: '💾', name: 'Safe keeper', how: 'Make a backup' },
  ];
  function checkBadges() {
    const X = XS(); const got = X.badges; const fresh = [];
    const give = (id, ok) => { if (ok && !got[id]) { got[id] = todayISO(); fresh.push(id); } };
    give('first', S.txns.length > 0);
    give('planner', Object.keys(X.budgets).length > 0);
    give('dream', X.goals.length > 0);
    give('goal', X.goals.some((g) => goalProgress(g).saved >= g.target));
    give('banks', new Set(S.txns.map((t) => t.accountId)).size >= 2);
    give('safe', !!S.settings.lastBackup);
    for (const r of Object.values(X.results)) { give('boss', r.budgetsKept); give('green', r.net > 0); give('mission', r.total > 0 && r.done === r.total); }
    give('streak3', streak() >= 3);
    return fresh;
  }
  function missionsCard(p) {
    const cur = curPeriod();
    if (p.start !== cur.start) return '';
    const ms = missionsFor(p); const st = streak(); const nb = Object.keys(XS().badges).length;
    const head = `<div class="row between"><h2>Missions</h2><span class="small">${st ? `<span class="xstreak">🔥 ${st} in a row</span> ` : ''}<button class="link" id="xBadges">🏅 ${nb}/${BADGES.length}</button></span></div>`;
    if (!ms.length) return `<div class="card xcard">${head}<div class="small muted">Missions start after your first full ${S.settings.periodMode === 'cycle' ? 'pay cycle' : 'month'} of entries, so they're based on your own spending.</div></div>`;
    return `<div class="card xcard">${head}${ms.map((m) => { const s = missionState(m, p, false);
      return `<div class="xrow"><div class="row between small"><span>${s.done ? '✅' : '🎯'} ${esc(s.title)}</span></div>${bar(s.pct, m.type === 'upload' ? 'ok' : s.pct > 100 ? 'over' : s.pct >= 85 ? 'warn' : 'ok')}<div class="tiny muted">${s.label}</div></div>`; }).join('')}
      ${XS().recapSeen[prevPeriod(p).start] ? '<button class="link" id="xRecapAgain" style="margin-top:6px">See last recap</button>' : ''}</div>`;
  }
  function openBadges() {
    const got = XS().badges;
    openSheet(`<h3>Badges</h3><p class="tiny" style="margin:-6px 0 10px">${Object.keys(got).length} of ${BADGES.length} collected.</p>
      <div class="xbadges">${BADGES.map((b) => `<div class="xbadge ${got[b.id] ? 'got' : ''}"><div class="ic">${got[b.id] ? b.icon : '🔒'}</div><b>${esc(b.name)}</b><div class="tiny">${got[b.id] ? 'Earned ' + niceDate(got[b.id], false) : esc(b.how)}</div></div>`).join('')}</div>`);
  }
  // Work out how the last month or pay cycle went, save the result, and show the recap.
  function recapFor(p) {
    const X = XS();
    const spent = spentIn(p), inn = moneyIn(p), before = prevPeriod(p), spentBefore = spentIn(before);
    // biggest everyday category (fixed costs like loans are left out, since they rarely change)
    const byCat = new Map(); for (const t of inRange(p).filter(counts)) if (!FIXED.includes(t.category)) byCat.set(t.category, (byCat.get(t.category) || 0) + t.amount);
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];
    const topBefore = top ? spentIn(before, top[0]) : 0;
    // missions for that period, worked out now if the app wasn't opened during it
    const ms = X.missions[p.start] || (X.missions[p.start] = makeMissions(p));
    const res = ms.map((m) => ({ m, s: missionState(m, p, true) }));
    const rows = budgetRows(p);
    X.results[p.start] = { done: res.filter((r) => r.s.done).length, total: res.length, net: inn - spent, budgetsKept: rows.length >= 3 && rows.every((r) => r.pct <= 100) };
    return { p, spent, inn, spentBefore, top, topBefore, res, rows };
  }
  function showRecap(R) {
    const good = R.inn >= R.spent || (R.spentBefore && R.spent < R.spentBefore);
    const ch = R.spentBefore ? Math.round(((R.spent - R.spentBefore) / R.spentBefore) * 100) : null;
    const tch = R.top && R.topBefore ? Math.round(((R.top[1] - R.topBefore) / R.topBefore) * 100) : null;
    const diff = (c) => (c === 0 ? 'about the same as before' : c < 0 ? `${Math.abs(c)}% less than before` : `${c}% more than before`);
    const fresh = checkBadges();
    openSheet(`<div class="xrecap ${good ? 'good' : ''}">${good ? '<div class="confetti">' + Array.from('🪙✨🎉🪙✨').map((c, i) => `<span style="left:${8 + i * 19}%;animation-delay:${i * 0.15}s">${c}</span>`).join('') + '</div>' : ''}
      <div class="xr-coin">${coinSVG(good ? 'cheer' : 'worried', 84)}</div>
      <h3>${esc(R.p.label)} recap</h3>
      <p class="small">${good ? 'Nice one! ' : 'Steady lah, next one can be better. '}${ch == null ? '' : `You spent ${diff(ch)}.`}</p>
      <div class="xr-grid"><div><span class="tiny">Spent</span><b class="num">${fmt0(R.spent)}</b></div><div><span class="tiny">Money in</span><b class="num">${fmt0(R.inn)}</b></div><div><span class="tiny">Net</span><b class="num ${R.inn - R.spent >= 0 ? 'in' : 'out'}">${R.inn - R.spent >= 0 ? '+' : '−'}${fmt0(Math.abs(R.inn - R.spent))}</b></div></div>
      ${R.top ? `<p class="small">Biggest category: <b>${esc(capWords(catById(R.top[0]).name))}</b>, ${fmt0(R.top[1])}${tch == null ? '' : ` (${diff(tch)})`}.</p>` : ''}
      ${R.rows.length ? `<p class="small">Budgets kept: <b>${R.rows.filter((r) => r.pct <= 100).length} of ${R.rows.length}</b>.</p>` : ''}
      ${R.res.length ? `<div class="xr-ms">${R.res.map((r) => `<div>${r.s.done ? '✅' : '❌'} ${esc(r.s.title)}</div>`).join('')}</div>` : ''}
      ${fresh.length ? `<div class="xr-new">${fresh.map((id) => { const b = BADGES.find((x) => x.id === id); return `<span>${b.icon} ${esc(b.name)}</span>`; }).join('')}</div>` : ''}
      ${streak() ? `<p class="small">🔥 Mission streak: <b>${streak()}</b></p>` : ''}
      <button class="btn primary block" id="xRecapOk" style="margin-top:12px">${good ? 'Shiok! Next one' : 'OK, next one'}</button></div>`);
    $('#xRecapOk').onclick = closeSheet;
  }
  async function maybeRecap() {
    if (!featureOn('recap') || !S.txns.length) return;
    const X = XS(); const last = prevPeriod(curPeriod());
    if (X.recapSeen[last.start] || !inRange(last).length) return;
    const R = recapFor(last); X.recapSeen[last.start] = todayISO();
    await saveState(); showRecap(R);
  }

  /* ----- Savings goals ----- */
  const GOAL_ICONS = ['🎯', '✈️', '🏖️', '🚗', '🏠', '🎓', '💍', '📱', '🕌', '🎁', '🛟', '💰'];
  function goalProgress(g) {
    const acc = S.accounts.find((a) => a.id === g.accountId);
    const sharing = XS().goals.filter((x) => x.accountId === g.accountId).length || 1;
    let growth = 0;
    const b = acc && accountBalance(acc);
    if (b && b.value != null && g.startBal != null) growth = b.value - g.startBal;
    else growth = S.txns.filter((t) => t.accountId === g.accountId && t.date > g.startDate).reduce((s, t) => s + (t.dir === 'in' ? t.amount : -t.amount), 0);
    const saved = Math.max(0, (g.saved0 || 0) + growth / sharing);
    return { saved, pct: g.target ? (saved / g.target) * 100 : 0, left: Math.max(0, g.target - saved) };
  }
  function goalsCard() {
    const G = XS().goals;
    return `<div class="card xcard"><div class="row between"><h2>Savings goals</h2><button class="link" id="xGoalNew">＋ New</button></div>
      ${G.length ? G.map((g) => { const r = goalProgress(g); const done = r.saved >= g.target;
        return `<div class="xgoal" data-goal="${g.id}"><div class="row between"><b>${g.icon || '🎯'} ${esc(g.name)}</b><span class="tiny">${S.accounts.length > 1 ? esc(acctShort(acctOf(g.accountId))) : ''}</span></div>
          ${bar(r.pct, done ? 'done' : 'goal')}<div class="row between tiny"><span class="num">${fmt0(r.saved)} of ${fmt0(g.target)}</span><span>${done ? '🎉 Reached!' : `${fmt0(r.left)} to go · ${Math.floor(r.pct)}%`}</span></div></div>`; }).join('')
        : '<div class="small muted">Saving for something, like a Raya trip or a new phone? Add a goal and link it to the account you save in.</div>'}</div>`;
  }
  function openGoal(id) {
    const X = XS(); const g = X.goals.find((x) => x.id === id) || { name: '', target: '', accountId: (S.accounts[1] || S.accounts[0]).id, saved0: 0, icon: '🎯' };
    let icon = g.icon || '🎯';
    openSheet(`<h3>${id ? 'Edit goal' : 'New savings goal'}</h3>
      <div class="xicons">${GOAL_ICONS.map((i) => `<button class="${i === icon ? 'on' : ''}" data-ic="${i}">${i}</button>`).join('')}</div>
      <label class="field"><span>What are you saving for?</span><input type="text" id="gName" value="${esc(g.name)}" placeholder="For example Raya trip"></label>
      <label class="field"><span>Target amount (MYR)</span><input type="number" inputmode="decimal" id="gTarget" value="${g.target}" placeholder="2000"></label>
      <label class="field"><span>Saved in which account?</span><select id="gAcct">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === g.accountId ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}</select></label>
      <label class="field"><span>Already saved for it (MYR)</span><input type="number" inputmode="decimal" id="gSaved" value="${g.saved0 || ''}" placeholder="0"></label>
      <p class="tiny" style="margin:-4px 0 12px">Progress grows as that account's balance grows from today. If two goals use the same account, the growth is shared between them.</p>
      <div class="row">${id ? '<button class="btn danger" id="gDel">Delete</button>' : ''}<span class="spacer"></span><button class="btn primary" id="gSave">Save goal</button></div>`);
    $$('[data-ic]').forEach((b) => b.onclick = () => { icon = b.dataset.ic; $$('[data-ic]').forEach((x) => x.classList.toggle('on', x === b)); });
    $('#gSave').onclick = async () => {
      const name = $('#gName').value.trim(), target = parseFloat($('#gTarget').value);
      if (!name || !(target > 0)) { toast('Add a name and a target amount.'); return; }
      const accountId = $('#gAcct').value, saved0 = parseFloat($('#gSaved').value) || 0;
      if (id) {
        if (accountId !== g.accountId) { const b = accountBalance(acctOf(accountId)); Object.assign(g, { startBal: b && b.value != null ? b.value : null, startDate: todayISO() }); }
        Object.assign(g, { name, target, accountId, saved0, icon });
      } else {
        const b = accountBalance(acctOf(accountId));
        X.goals.push({ id: 'g' + uid().slice(0, 8), name, target, accountId, saved0, icon, startDate: todayISO(), startBal: b && b.value != null ? b.value : null });
      }
      const fresh = checkBadges(); await saveState(); closeSheet(); render();
      toast(fresh.includes('dream') ? '🏅 New badge: Dream big!' : 'Goal saved.', true);
    };
    $('#gDel') && ($('#gDel').onclick = async () => { if (!(await confirmBox('Delete this goal?', 'Your transactions stay as they are.', 'Delete'))) return; X.goals = X.goals.filter((x) => x.id !== id); await saveState(); closeSheet(); render(); });
  }

  /* ----- Export ----- */
  function exportRows(f) {
    return S.txns.filter((t) => !t.mirror && (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) && (!f.acct || t.accountId === f.acct) && (!f.cat || t.category === f.cat))
      .sort(order).map((t) => ({ Date: t.date, Bank: acctLabel(acctOf(t.accountId)), Description: t.desc, Notes: t.detail || '', Category: capWords(catById(t.category).name),
        'Money in': t.dir === 'in' ? t.amount : '', 'Money out': t.dir === 'out' ? t.amount : '', 'Bank balance': t.balance ?? '',
        'Between my banks': t.internal ? 'Yes' : '', 'Tax relief': (reliefOf(t).item || {}).name || '' }));
  }
  const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const toCSV = (rows) => { if (!rows.length) return ''; const h = Object.keys(rows[0]); return '﻿' + [h.join(','), ...rows.map((r) => h.map((k) => csvCell(r[k])).join(','))].join('\r\n'); };
  // A small real Excel file, built with JSZip (already in the app). Text stays text, amounts stay numbers.
  async function toXLSX(rows, sheetName) {
    const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const h = rows.length ? Object.keys(rows[0]) : ['No transactions'];
    const col = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    const cell = (v, r, c, st) => (typeof v === 'number' ? `<c r="${col(c)}${r}" s="${st || 2}"><v>${v}</v></c>` : v === '' || v == null ? '' : `<c r="${col(c)}${r}" t="inlineStr"${st ? ` s="${st}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
    const body = [`<row r="1">${h.map((k, c) => cell(k, 1, c, 1)).join('')}</row>`, ...rows.map((r, i) => `<row r="${i + 2}">${h.map((k, c) => cell(r[k], i + 2, c)).join('')}</row>`)].join('');
    const widths = h.map((k) => Math.min(48, Math.max(k.length, ...rows.slice(0, 300).map((r) => String(r[k] ?? '').length)) + 2));
    const z = new JSZip();
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    z.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xml(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
    z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    z.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData></worksheet>`);
    return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function openExport() {
    const y = +todayISO().slice(0, 4); const p = periodFor(ui.anchor || todayISO());
    const ranges = [['period', `${p.label}`, p.start, p.end], ['year', `${y} so far`, `${y}-01-01`, `${y}-12-31`], ['lastyear', `${y - 1}`, `${y - 1}-01-01`, `${y - 1}-12-31`], ['all', 'Everything', '', '']];
    openSheet(`<h3>Export transactions</h3><p class="tiny" style="margin:-6px 0 10px">Makes a file on this phone that opens in Excel or Google Sheets. Nothing is sent anywhere.</p>
      <label class="field"><span>Dates</span><select id="exR">${ranges.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
      ${S.accounts.length > 1 ? `<label class="field"><span>Bank</span><select id="exA"><option value="">All banks</option>${S.accounts.map((a) => `<option value="${a.id}">${esc(acctLabel(a))}</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>Category</span><select id="exC"><option value="">All Categories</option>${catOptions('')}</select></label>
      <div class="tiny" id="exN" style="margin:-4px 0 12px"></div>
      <div class="row"><button class="btn" id="exCsv">CSV file</button><span class="spacer"></span><button class="btn primary" id="exXlsx">Excel file</button></div>`);
    const pick = () => { const r = ranges.find((x) => x[0] === $('#exR').value); return { from: r[2], to: r[3], acct: $('#exA') ? $('#exA').value : '', cat: $('#exC').value, label: r[1] }; };
    const count = () => { $('#exN').textContent = `${exportRows(pick()).length} transactions`; };
    ['#exR', '#exA', '#exC'].forEach((s) => $(s) && ($(s).onchange = count)); count();
    const name = (ext) => { const f = pick(); return `shelweduit-${f.label.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}.${ext}`; };
    $('#exCsv').onclick = () => { download(new Blob([toCSV(exportRows(pick()))], { type: 'text/csv' }), name('csv')); toast('CSV file saved.', true); };
    $('#exXlsx').onclick = async () => { download(await toXLSX(exportRows(pick()), 'Transactions'), name('xlsx')); toast('Excel file saved.', true); };
  }

  /* ----- Tax relief helper -----
     The list of reliefs lives in relief.json, so it can be updated each year when LHDN publishes changes.
     It only adds up what you've tagged or what looks likely, so you know which receipts to keep. Not tax advice. */
  let RELIEF = null;
  async function loadRelief() { if (!RELIEF) { try { RELIEF = await (await fetch('relief.json')).json(); } catch { RELIEF = { years: [] }; } } return RELIEF; }
  function reliefList(year) { const ys = (RELIEF && RELIEF.years) || []; return ys.find((y) => y.year === year) || ys[0] || { year, items: [] }; }
  // Which relief a transaction counts towards: your own choice first, then a likely match from its category or name.
  function reliefOf(t, year) {
    const L = reliefList(year || +t.date.slice(0, 4));
    if (t.relief === 'none') return {};
    if (t.relief) return { item: L.items.find((i) => i.id === t.relief), sure: true };
    if (t.dir !== 'out' || t.internal) return {};
    const text = `${t.desc} ${t.detail || ''}`;
    const item = L.items.find((i) => (i.keywords && new RegExp(i.keywords, 'i').test(text)) || (i.categories || []).includes(t.category));
    return item ? { item, sure: false } : {};
  }
  async function openTax(year) {
    await loadRelief();
    const years = [...new Set(S.txns.map((t) => +t.date.slice(0, 4)))].sort((a, b) => b - a);
    year = year || years[0] || +todayISO().slice(0, 4);
    const L = reliefList(year);
    const ts = S.txns.filter((t) => t.date.startsWith(String(year)) && !t.mirror);
    const by = new Map(L.items.map((i) => [i.id, { item: i, sure: 0, maybe: 0, list: [] }]));
    for (const t of ts) { const r = reliefOf(t, year); if (!r.item) continue; const b = by.get(r.item.id); if (!b) continue; b[r.sure ? 'sure' : 'maybe'] += t.amount; b.list.push({ t, sure: r.sure }); }
    const used = [...by.values()].filter((b) => b.list.length);
    const capTotal = used.reduce((s, b) => s + Math.min(b.sure, b.item.limit), 0);
    openSheet(`<h3>Tax relief helper</h3>
      <div class="row" style="gap:8px;margin:-4px 0 8px"><select id="txYear" style="width:auto">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select><span class="tiny">${L.year === year ? `LHDN list for YA ${L.year}` : `Using the YA ${L.year} list (the ${year} list isn't in the app yet)`}</span></div>
      <p class="tiny" style="margin:0 0 10px">Tick the ones that really count and keep their receipts. This is a helper, not tax advice: check the rules on the LHDN website before you file.</p>
      ${used.length ? used.map((b) => `<div class="xtax"><div class="row between"><b>${esc(b.item.name)}</b><span class="tiny">limit ${fmt0(b.item.limit)}</span></div>
        <div class="tiny muted">${esc(b.item.covers)}</div>
        ${bar((b.sure / b.item.limit) * 100, 'goal')}
        <div class="row between tiny"><span>Counted: <b class="num">${fmt(Math.min(b.sure, b.item.limit))}</b>${b.sure > b.item.limit ? ` (of ${fmt0(b.sure)})` : ''}</span><span>${b.maybe ? `Maybe: ${fmt0(b.maybe)}` : ''}</span></div>
        <details><summary class="tiny">${b.list.length} transaction${b.list.length === 1 ? '' : 's'}</summary>${b.list.map(({ t, sure }) => `<div class="xtax-t"><span class="grow">${niceDate(t.date, false)} · ${esc(t.desc)}</span><span class="num">${fmt(t.amount)}</span>
          <button class="${sure ? 'on' : ''}" data-rel="${t.id}" data-to="${sure ? 'none' : b.item.id}" title="${sure ? 'Counted' : 'Count it'}">${sure ? '✓' : '＋'}</button></div>`).join('')}</details></div>`).join('')
        : '<div class="small muted">Nothing found for this year yet. You can tag a transaction from its edit screen under "Tax relief".</div>'}
      ${used.length ? `<div class="row between" style="margin-top:10px"><span class="small">Total counted, within limits</span><b class="num">${fmt(capTotal)}</b></div>` : ''}
      <button class="btn block" id="txCsv" style="margin-top:12px">Download this summary (Excel)</button>`);
    $('#txYear').onchange = () => openTax(+$('#txYear').value);
    $$('[data-rel]').forEach((b) => b.onclick = async () => { const t = S.txns.find((x) => x.id === b.dataset.rel); t.relief = b.dataset.to; await saveState(); openTax(year); });
    $('#txCsv').onclick = async () => {
      const rows = used.flatMap((b) => b.list.map(({ t, sure }) => ({ Relief: b.item.name, 'Relief limit': b.item.limit, Date: t.date, Description: t.desc, Bank: acctLabel(acctOf(t.accountId)), Amount: t.amount, Counted: sure ? 'Yes' : 'Maybe' })));
      download(await toXLSX(rows, `Tax relief ${year}`), `shelweduit-tax-relief-${year}.xlsx`); toast('Summary saved.', true);
    };
  }
  function reliefSelect(t) {
    if (!RELIEF) return '';
    const L = reliefList(+t.date.slice(0, 4)); const r = reliefOf(t);
    return `<label class="field"><span>Tax relief</span><select id="eRel"><option value="">${r.item && !r.sure ? `Maybe: ${esc(r.item.name)} (not confirmed)` : 'Not set'}</option><option value="none" ${t.relief === 'none' ? 'selected' : ''}>Not for tax relief</option>${L.items.map((i) => `<option value="${i.id}" ${t.relief === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>`;
  }
  function reportsCard() {
    return `<div class="card xcard"><h2>Reports</h2><div class="row" style="gap:8px"><button class="btn grow" id="xExport">⬇ Export</button><button class="btn grow" id="xTax">🧾 Tax relief helper</button></div></div>`;
  }

  /* ----- Wire the extras into Home ----- */
  // Bills and budgets sit near the top (they need attention); missions, goals and reports go further down.
  // The extras sit at the bottom of Home in the order of Settings → Features; switched-off ones follow, greyed out.
  function extrasHome(p) {
    const card = { budgets: () => budgetsCard(p), bills: () => billsCard(), recap: () => missionsCard(p), goals: () => goalsCard(), export: () => reportsCard() };
    const on = FEATURES.filter((f) => featureOn(f.id)), off = FEATURES.filter((f) => !featureOn(f.id));
    return on.map((f) => card[f.id]()).join('') + off.map((f) => `<div class="card xcard xoff"><div class="row between"><h2>${esc(f.name)}</h2><button class="btn" data-feaon="${f.id}" style="padding:6px 12px">Turn on</button></div><div class="tiny">${esc(f.desc)}</div></div>`).join('');
  }
  function bindExtras() {
    $('#xBudSet') && ($('#xBudSet').onclick = openBudgets);
    startBillSlides();
    $$('[data-budon]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = async () => {
      const off = XS().budgetOff; if (c.checked) delete off[c.dataset.budon]; else off[c.dataset.budon] = 1;
      await saveState(); renderHome(); toast(`${capWords(catById(c.dataset.budon).name)} budget ${c.checked ? 'tracking again' : 'paused'}.`);
    }; });
    $$('[data-feaon]').forEach((b) => b.onclick = async () => {
      S.settings.features = { ...(S.settings.features || {}), [b.dataset.feaon]: true }; await saveState(); renderHome();
      toast(`${FEATURES.find((f) => f.id === b.dataset.feaon).name} is on.`, true);
    });
    $('#xBills') && ($('#xBills').onclick = openBills);
    $('#xBadges') && ($('#xBadges').onclick = openBadges);
    $('#xRecapAgain') && ($('#xRecapAgain').onclick = () => showRecap(recapFor(prevPeriod(curPeriod()))));
    $('#xGoalNew') && ($('#xGoalNew').onclick = () => openGoal(null));
    $$('[data-goal]').forEach((e) => e.onclick = () => openGoal(e.dataset.goal));
    $('#xExport') && ($('#xExport').onclick = openExport);
    $('#xTax') && ($('#xTax').onclick = () => openTax());
    let changed = budgetNudges();
    if (featureOn('recap')) { const fresh = checkBadges(); if (fresh.length) { changed = true; const b = BADGES.find((x) => x.id === fresh[0]); setTimeout(() => toast(`🏅 New badge: ${b.name}!`), 1600); } }
    if (changed) saveState();
  }

  /* ================= Home ================= */
  function renderHome() {
    const v = $('#view-home');
    if (!ui.anchor) ui.anchor = defaultAnchor();
    const p = periodFor(ui.anchor);
    const list = inPeriod(p);
    const spent = list.filter(counts).reduce((s, t) => s + t.amount, 0);
    const inn = list.filter(isIn).reduce((s, t) => s + t.amount, 0);
    const cycle = S.settings.periodMode === 'cycle';
    const bal = computeBalance();
    const { warnLimit: wl, critLimit: cl } = S.settings;
    let banners = '';
    const lvl = bal && alertLevel(bal.value);
    if (lvl === 'crit') banners += `<div class="banner over">${coinSVG('worried', 40)}<div><b>Careful! Balance below your critical limit</b><br>${fmt(bal.value)} is ${fmt(cl - bal.value)} under ${fmt0(cl)}.</div></div>`;
    else if (lvl === 'warn') banners += `<div class="banner warn">${coinSVG('worried', 40)}<div><b>Steady lah! Balance below your warning limit</b><br>${fmt(bal.value)} is ${fmt(wl - bal.value)} under ${fmt0(wl)}.</div></div>`;
    if (cycle && !salaryDates().length) banners += `<div class="banner info">💡 <div>No salary found yet, so cycles start on day ${payDay()} of each month. Change it in Settings, or mark a transaction as salary.</div></div>`;
    const days = S.settings.backupDays;
    if (S.txns.length && Date.now() - (S.settings.lastBackup || 0) > days * 86400000) {
      banners += `<div class="banner info">💾 <div>${S.settings.lastBackup ? `Last backup was ${Math.floor((Date.now() - S.settings.lastBackup) / 86400000)} days ago.` : "You haven't backed up yet."}</div><button id="bkNow">Back up</button></div>`;
    }

    // categories
    const byCat = new Map();
    for (const t of list.filter(counts)) byCat.set(t.category, (byCat.get(t.category) || 0) + t.amount);
    const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
    const top = cats.slice(0, 6); const rest = cats.slice(6).reduce((s, c) => s + c[1], 0);
    const segs = top.map(([id, amt]) => ({ id, amt, name: catById(id).name, color: catById(id).color }));
    if (rest > 0) segs.push({ id: '__rest', amt: rest, name: `${cats.length - 6} more`, color: 'var(--rest)' });

    // daily in/out
    const dayList = []; for (let d = p.start; d <= p.end; d = addDays(d, 1)) dayList.push(d);
    const dOut = dayList.map((d) => list.filter((t) => counts(t) && t.date === d).reduce((s, t) => s + t.amount, 0));
    const dIn = dayList.map((d) => list.filter((t) => isIn(t) && t.date === d).reduce((s, t) => s + t.amount, 0));

    // trend (6 periods)
    const periods = [p]; while (periods.length < 6) periods.unshift(prevPeriod(periods[0]));
    const tOut = periods.map((q) => inPeriod(q).filter(counts).reduce((s, t) => s + t.amount, 0));
    const tIn = periods.map((q) => inPeriod(q).filter(isIn).reduce((s, t) => s + t.amount, 0));

    const series = balanceSeries(p.start, p.end, focusAcct() || null);
    const hasSeries = series.some((s) => s.v != null);

    v.innerHTML = `
      <div class="seg" role="tablist"><button data-mode="month" class="${cycle ? '' : 'on'}">Month</button><button data-mode="cycle" class="${cycle ? 'on' : ''}">Pay cycle</button></div>
      <div class="month-nav"><button id="mPrev" aria-label="Previous">‹</button><div style="text-align:center"><h1>${esc(p.label)}</h1>${cycle ? `<div class="tiny">${p.projected ? 'Salary to next expected pay day' : 'Salary to salary'}</div>` : ''}</div><button id="mNext" aria-label="Next">›</button></div>
      ${banners}
      <div class="card">
        <div class="hero">
          <div><div class="small muted">Spent</div><div class="big num" id="spentVal">${fmt(0)}</div></div>
          <div style="text-align:right"><div class="small muted">Money in</div><div class="in num">${fmt(inn)}</div></div>
        </div>
        <div class="row between small" style="margin-top:10px"><span class="muted">Net for this ${cycle ? 'cycle' : 'month'}</span><span class="num amt ${inn - spent >= 0 ? 'in' : 'out'}">${inn - spent >= 0 ? '+' : '−'}${fmt(Math.abs(inn - spent))}</span></div>
      </div>
      <div class="card"><h2>Balance <span class="muted small">· end of each day</span></h2>
        ${hasSeries ? balanceChart(series, wl, cl) : `<div class="small muted">Upload a website screenshot or statement, or set a starting balance, to see your balance over time.</div>`}
        ${!wl && !cl ? `<button class="btn block" id="setLimits" style="margin-top:10px">Set warning and critical limits</button>` : ''}
      </div>
      ${list.length ? `
      <div class="card"><h2>Where it went</h2>
        ${segs.length ? `<div class="donut-wrap">${donut(segs, spent)}
          <div class="legend">${segs.map((s) => `<div class="li" data-cat="${s.id}"><span class="sw" style="background:${s.color}"></span><span class="nm">${esc(s.name)}<span class="lbar"><i style="width:${spent ? (s.amt / segs[0].amt) * 100 : 0}%;background:${s.color}"></i></span></span><span class="num small">${Math.round(s.amt).toLocaleString('en-MY')}</span><span class="pc">${spent ? Math.round((s.amt / spent) * 100) : 0}%</span></div>`).join('')}</div>
        </div>` : '<div class="small muted">No spending in this period.</div>'}
      </div>
      <div class="card"><h2>Day by day <span class="muted small">· tap a day</span></h2>
        ${dailyChart(dayList, dIn, dOut)}
        <div class="tip" id="dayTip">${(() => { const i = dOut.indexOf(Math.max(...dOut)); return dOut[i] ? `Biggest spending day: ${niceDate(dayList[i])} · ${fmt(dOut[i])}` : 'Tap a day to see its totals.'; })()}</div>
      </div>` : `<div class="card empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/></svg><p>No transactions in this ${cycle ? 'cycle' : 'month'} yet.</p><button class="btn primary" id="goUpload">Upload screenshots</button></div>`}
      <div class="card"><h2>Last 6 ${cycle ? 'pay cycles' : 'months'}</h2>
        <div class="legend-row"><span><i style="background:var(--in)"></i>Money in</span><span><i style="background:var(--spend)"></i>Spent</span></div>
        ${trendChart(periods, tIn, tOut, p)}
      </div>
      ${extrasHome(p)}`;
    animateNumber($('#spentVal'), 0, spent, fmt);
    $$('.seg button', v).forEach((b) => b.onclick = async () => { S.settings.periodMode = b.dataset.mode; await saveState(); renderHome(); });
    $('#mPrev').onclick = () => { ui.anchor = prevPeriod(p).start; renderHome(); };
    $('#mNext').onclick = () => { ui.anchor = nextPeriod(p).start; renderHome(); };
    $('#setLimits') && ($('#setLimits').onclick = openSettings);
    bindExtras();
    $('#goUpload') && ($('#goUpload').onclick = () => go('upload'));
    $('#bkNow') && ($('#bkNow').onclick = backup);
    $$('.legend .li, .donut .seg', v).forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.cat; if (id === '__rest') return;
      ui.txFilter = { from: p.start, to: p.end, label: p.label, month: '', cat: id, dir: '', q: '' }; go('tx');
    }));
    $$('#dailyBars .day', v).forEach((h) => h.addEventListener('click', () => {
      const i = +h.dataset.i;
      $$('#dailyBars .day').forEach((b, j) => b.classList.toggle('sel', j === i));
      const n = list.filter((t) => t.date === dayList[i]).length;
      $('#dayTip').innerHTML = `${niceDate(dayList[i])} · <span class="amt in">+${fmt(dIn[i])}</span> · <span class="amt out">−${fmt(dOut[i])}</span> · ${n} transaction${n === 1 ? '' : 's'}`;
    }));
    $$('.trend .col', v).forEach((c) => c.addEventListener('click', () => { ui.anchor = c.dataset.start; renderHome(); }));
    const bc = $('#balChart');
    if (bc) bc.addEventListener('click', (e) => {
      const r = bc.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width;
      const pts = series.map((s, i) => ({ ...s, i })).filter((s) => s.v != null);
      if (!pts.length) return;
      const target = x * (series.length - 1);
      const best = pts.reduce((a, b) => (Math.abs(b.i - target) < Math.abs(a.i - target) ? b : a));
      const l = alertLevel(best.v);
      $('#balTip').innerHTML = `${niceDate(best.d)} · <b class="num">${fmt(best.v)}</b>${l ? ` · <span class="lvl ${l}">${l === 'crit' ? 'below critical' : 'below warning'}</span>` : ''}`;
      const m = $('#balMark'); m.setAttribute('cx', (best.i / Math.max(1, series.length - 1)) * 300 + 10); m.setAttribute('cy', bc.dataset['y' + best.i]); m.style.display = '';
    });
  }

  function balanceChart(series, wl, cl) {
    const W = 300, H = 120, X0 = 10, Y0 = 8;
    const vals = series.filter((s) => s.v != null).map((s) => s.v);
    let lo = Math.min(...vals, ...(cl ? [cl] : []), ...(wl ? [wl] : []));
    let hi = Math.max(...vals, ...(wl ? [wl] : []), ...(cl ? [cl] : []));
    if (hi === lo) { hi += 100; lo -= 100; }
    const padv = (hi - lo) * 0.08; lo = Math.min(lo - padv, 0 > lo ? lo - padv : Math.max(0, lo - padv)); hi += padv;
    const n = Math.max(1, series.length - 1);
    const xp = (i) => X0 + (i / n) * W; const yp = (v) => Y0 + (1 - (v - lo) / (hi - lo)) * H;
    let path = '', area = '', started = false, first = null, last = null;
    const ys = {};
    series.forEach((s, i) => {
      if (s.v == null) { started = false; return; }
      const x = xp(i).toFixed(1), y = yp(s.v).toFixed(1); ys['data-y' + i] = y;
      path += (started ? 'L' : 'M') + x + ' ' + y; started = true;
      if (first == null) first = i; last = i;
    });
    if (first != null) {
      area = path.replace(/M/g, 'L').replace(/^L/, 'M') + `L${xp(last).toFixed(1)} ${Y0 + H}L${xp(first).toFixed(1)} ${Y0 + H}Z`;
    }
    const dots = series.map((s, i) => { const l = s.v != null && alertLevel(s.v); return l ? `<circle cx="${xp(i).toFixed(1)}" cy="${yp(s.v).toFixed(1)}" r="3.2" class="pt ${l}"/>` : ''; }).join('');
    // Warning label sits above its line, critical below, so they don't collide when the limits are close.
    const line = (v, cls, label) => v ? `<line x1="${X0}" x2="${X0 + W}" y1="${yp(v).toFixed(1)}" y2="${yp(v).toFixed(1)}" class="lim ${cls}"/><text x="${X0 + W}" y="${(cls === 'warn' ? yp(v) - 4 : Math.min(Y0 + H + 4, yp(v) + 11)).toFixed(1)}" text-anchor="end" class="limt ${cls}">${label} ${fmt0(v).replace('MYR ', 'RM')}</text>` : '';
    const present = series.filter((s) => s.v != null);
    const low = present.reduce((a, b) => (b.v < a.v ? b : a), present[0]);
    const below = present.filter((s) => alertLevel(s.v)).length;
    const yAttrs = Object.entries(ys).map(([k, val]) => `${k}="${val}"`).join(' ');
    return `<svg id="balChart" ${yAttrs} viewBox="0 0 320 ${Y0 + H + 18}" class="balchart" role="img" aria-label="Balance at the end of each day">
      <defs><linearGradient id="bg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--navy-2)" stop-opacity=".28"/><stop offset="1" stop-color="var(--navy-2)" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#bg1)" class="area"/>
      ${line(wl, 'warn', 'Warning')}${line(cl, 'crit', 'Critical')}
      <path d="${path}" fill="none" stroke="var(--navy-2)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" class="bline"/>
      ${dots}
      <circle id="balMark" r="5" fill="var(--surface)" stroke="var(--navy-2)" stroke-width="2.5" style="display:none"/>
      <text x="${X0}" y="${Y0 + H + 15}" class="axt">${shortDate(series[0].d)}</text><text x="${X0 + W}" y="${Y0 + H + 15}" text-anchor="end" class="axt">${shortDate(series[series.length - 1].d)}</text>
    </svg>
    <div class="tip" id="balTip">Lowest: <b class="num">${fmt(low.v)}</b> on ${niceDate(low.d, false)}${below ? ` · <span class="lvl ${present.some((s) => alertLevel(s.v) === 'crit') ? 'crit' : 'warn'}">${below} day${below === 1 ? '' : 's'} below a limit</span>` : ''}</div>`;
  }

  function dailyChart(dayList, dIn, dOut) {
    // One scale for both directions (spending sets it); very large money-in days are cut off and labelled.
    const scale = Math.max(...dOut, 1);
    const IN_H = 40, OUT_H = 90;
    return `<div class="dchart" id="dailyBars">${dayList.map((d, i) => {
      const ih = dIn[i] ? Math.max(3, (dIn[i] / scale) * OUT_H) : 0; const clipped = ih > IN_H;
      const oh = dOut[i] ? Math.max(3, (dOut[i] / scale) * OUT_H) : 0;
      return `<div class="day" data-i="${i}">
        <div class="inz">${clipped ? `<span class="cap">${dIn[i] >= 1000 ? (dIn[i] / 1000).toFixed(1) + 'k' : Math.round(dIn[i])}</span>` : ''}<div class="bi ${clipped ? 'clip' : ''}" style="height:${Math.min(ih, IN_H)}px;animation-delay:${i * 10}ms"></div></div>
        <div class="outz"><div class="bo" style="height:${oh}px;animation-delay:${i * 10}ms"></div></div></div>`;
    }).join('')}</div>
    <div class="axis"><span>${shortDate(dayList[0])}</span><span>${shortDate(dayList[Math.floor(dayList.length / 2)])}</span><span>${shortDate(dayList[dayList.length - 1])}</span></div>
    <div class="legend-row"><span><i style="background:var(--in)"></i>Money in</span><span><i style="background:var(--spend)"></i>Spent</span></div>`;
  }

  function trendChart(periods, tIn, tOut, cur) {
    const max = Math.max(...tIn, ...tOut, 1);
    const k = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v));
    return `<div class="trend">${periods.map((q, i) => `<div class="col ${q.start === cur.start ? 'cur' : ''}" data-start="${q.start}" title="${esc(q.label)}: in ${fmt(tIn[i])}, spent ${fmt(tOut[i])}">
      <div class="pair"><div class="bwrap"><span class="v num">${tIn[i] && q.start === cur.start ? k(tIn[i]) : ''}</span><div class="b bin" style="height:${(tIn[i] / max) * 92}px;animation-delay:${i * 60}ms"></div></div>
      <div class="bwrap"><span class="v num">${tOut[i] && q.start === cur.start ? k(tOut[i]) : ''}</span><div class="b bout" style="height:${(tOut[i] / max) * 92}px;animation-delay:${i * 60 + 30}ms"></div></div></div>
      <span class="m">${esc(q.short)}</span></div>`).join('')}</div>`;
  }

  function donut(segs, total) {
    const r = 52, C = 2 * Math.PI * r, gap = segs.length > 1 ? 3 : 0;
    let off = 0;
    const parts = segs.map((s) => {
      const len = total ? (s.amt / total) * C : 0;
      const seg = `<circle class="seg" data-cat="${s.id}" cx="70" cy="70" r="${r}" stroke="${s.color}" stroke-dasharray="0 ${C}" data-len="${Math.max(0, len - gap)}" data-c="${C}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(s.name)}: ${fmt(s.amt)}</title></circle>`;
      off += len; return seg;
    }).join('');
    requestAnimationFrame(() => requestAnimationFrame(() => $$('.donut .seg').forEach((c) => c.setAttribute('stroke-dasharray', `${c.dataset.len} ${c.dataset.c}`))));
    return `<svg class="donut" viewBox="0 0 140 140" role="img" aria-label="Spending by category"><circle cx="70" cy="70" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="18"/>${parts}
      <text x="70" y="64" text-anchor="middle" font-size="10" fill="var(--text-2)">spent</text><text x="70" y="81" text-anchor="middle" font-size="14" font-weight="750" fill="var(--text)">${fmt0(total).replace('MYR ', 'RM')}</text></svg>`;
  }

  /* ================= Upload & review ================= */
  $('#fileInput').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) readFiles(files); });

  function renderUpload() {
    const v = $('#view-upload');
    if (ui.review && ui.review.items) return renderReview();
    if (ui.review && ui.review.reading) return renderReading();
    v.innerHTML = `
      <div class="drop">
        <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="var(--navy-2)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>
        <h2 style="margin:10px 0 4px">Add screenshots or statements</h2>
        <div class="muted small">Screenshots from your banking app or online banking, or PDF bank statements. You can pick several at once.</div>
        <label class="field up-acct"><span>Which bank are these from?</span><select id="upAcct">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === upAccount() ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}<option value="__new">＋ Add another bank…</option></select></label>
        <button class="btn primary big-btn" id="pick">Choose files</button>
      </div>
      <div class="card" style="margin-top:14px"><h2>Tips for the best reading</h2>
        <div class="small muted">• Pick the bank before choosing files, so each bank keeps its own balance. You can still change it when you review.<br>
        • Screenshots that show a balance on each line (often online banking) keep the top bar exact.<br>
        • Take screenshots in order. Overlaps are fine, because repeats are flagged before anything is saved.<br>
        • PDF statements read most accurately. Scanned or photographed statements can't be read yet.<br>
        • Nothing leaves your phone. Reading happens right here.</div>
      </div>`;
    $('#pick').onclick = () => $('#fileInput').click();
    $('#upAcct').onchange = async (e) => {
      let id = e.target.value;
      if (id === '__new') { id = await newAccount(); if (!id) { e.target.value = upAccount(); return; } }
      S.settings.lastAccount = id; await saveState(); renderUpload();
    };
  }
  const upAccount = () => (S.accounts.find((a) => a.id === S.settings.lastAccount) ? S.settings.lastAccount : S.accounts[0].id);

  function renderReading() {
    const r = ui.review.reading;
    $('#view-upload').innerHTML = `<div class="card"><h2><span class="spin"></span>&nbsp; Reading ${r.i} of ${r.n}…</h2>
      <div class="muted small" id="readMsg">${esc(r.msg || '')}</div><div class="progress"><div id="readBar" style="width:${r.pct || 0}%"></div></div></div>`;
  }
  function setReading(patch) {
    Object.assign(ui.review.reading, patch);
    if (ui.tab !== 'upload') return;
    const bar = $('#readBar'); if (!bar) return renderReading();
    bar.style.width = (ui.review.reading.pct || 0) + '%';
    $('#readMsg').textContent = ui.review.reading.msg || '';
    $('#view-upload h2').innerHTML = `<span class="spin"></span>&nbsp; Reading ${ui.review.reading.i} of ${ui.review.reading.n}…`;
  }

  async function readFiles(files) {
    busy = true;
    ui.review = { reading: { i: 0, n: files.length, pct: 0, msg: '' } };
    if (ui.tab !== 'upload') go('upload'); else renderReading();
    const sources = []; const problems = [];
    // Screenshots are usually named by the time they were taken, so this keeps them in scrolling order.
    files = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (let fi = 0; fi < files.length; fi++) {
      const f = files[fi];
      setReading({ i: fi + 1, pct: (fi / files.length) * 100, msg: f.name });
      try {
        const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
        const res = isPdf ? await readPdf(f, (p, msg) => setReading({ pct: ((fi + p) / files.length) * 100, msg }))
          : await readImage(f, (p, msg) => setReading({ pct: ((fi + p) / files.length) * 100, msg }), null);
        sources.push({ fileKey: fi, file: f, kind: isPdf ? 'pdf' : 'screenshot', raw: res.raw, thumb: res.thumb, layout: 'auto' });
      } catch (e) {
        console.error(e);
        problems.push(`${f.name}: ${e.message || 'could not be read'}`);
        sources.push({ fileKey: fi, file: f, kind: 'screenshot', error: true });
      }
    }
    const account = upAccount();
    ui.review = { sources, baseProblems: problems, keepFiles: true, account };
    buildItems(ui.review);
    busy = false; lastActive = Date.now();
    if (ui.tab === 'upload') renderReview();
    else toast('Your files are read and ready to review.');
  }

  /* Layouts taught for each bank: "<bank>|app", "<bank>|web", "<bank>|pdf" */
  const layoutKey = (acc, type) => `${acc.bank || 'acct-' + acc.id}|${type}`;
  const getLayout = (acc, type) => (S.layouts || {})[layoutKey(acc, type)] || null;
  const TYPE_NAMES = { app: 'Bank app screenshots', web: 'Online banking screenshots', pdf: 'PDF statements' };

  // Read one file with the standard reader and any layouts taught for this bank, keeping the best result.
  function parseSource(src, accId, carry) {
    const acc = acctOf(accId); const opts = { carryDate: carry, today: todayISO() };
    const want = src.layout || 'auto';
    const cands = [];
    if (src.kind === 'pdf') {
      if (want === 'auto' || want === 'std') cands.push({ used: 'std', r: P.parseStatementAuto(src.raw.rows) });
      const prof = getLayout(acc, 'pdf');
      if (prof && (want === 'auto' || want === 'pdf')) cands.push({ used: 'pdf', r: P.parseWithProfile(src.raw, prof, opts), taught: true });
    } else {
      if (want === 'auto' || want === 'std') cands.push({ used: 'std', r: P.parseScreenshotEx(src.raw.pages[0], opts) });
      for (const type of ['app', 'web']) {
        const prof = getLayout(acc, type);
        if (prof && (want === 'auto' || want === type)) cands.push({ used: type, r: P.parseWithProfile(src.raw, prof, opts), taught: true });
      }
    }
    if (!cands.length) cands.push({ used: 'std', r: src.kind === 'pdf' ? P.parseStatementAuto(src.raw.rows) : P.parseScreenshotEx(src.raw.pages[0], opts) });
    // A layout you taught wins unless it clearly reads worse.
    const best = cands.reduce((a, b) => ((P.scoreReading(b.r.txns) + (b.taught ? 1.5 : 0)) > (P.scoreReading(a.r.txns) + (a.taught ? 1.5 : 0)) ? b : a));
    return { txns: best.r.txns, lastDate: best.r.lastDate, used: best.used };
  }

  function buildItems(R) {
    const items = []; let carry = null; let order = 0;
    R.problems = [...(R.baseProblems || [])];
    for (const src of R.sources) {
      if (src.error) continue;
      const res = parseSource(src, R.account, carry);
      src.used = res.used; src.count = res.txns.length;
      if (src.kind === 'screenshot') carry = res.lastDate || carry;
      if (!res.txns.length) R.problems.push(`${src.file.name}: no transactions found. You can teach the app this layout.`);
      res.txns.forEach((t, i) => items.push({ ...t, key: `${src.fileKey}:${i}`, fileKey: src.fileKey, seq: src.kind === 'pdf' ? i : 1e6 - order++,
        category: P.guessCategory(t, S.rules), guess: P.guessCategory(t, S.rules), include: !t.amountCheck, userSet: !!t.amountCheck }));
    }
    applyDups(items, R.account);
    R.items = items; suggestTransfers(R);
    // Where screenshots show balances, check each one follows from the one before it.
    const shotRun = items.filter((i) => !i.dup && R.sources[i.fileKey].kind === 'screenshot').sort((a, b) => -order2(a, b));
    const breaks = P.balanceBreaks(shotRun);
    for (const b of breaks) { shotRun[b].balanceWarn = true; shotRun[b + 1].balanceWarn = true; }
    const withBal = shotRun.filter((i) => i.balance != null).length;
    Object.assign(R, { items, balanceOk: withBal >= 2 && !breaks.length, balanceChecked: withBal, breaks: breaks.length });
  }

  // Repeats are only checked against the same account.
  function applyDups(items, accountId) {
    const dups = P.findDuplicates(items, S.txns.filter((t) => t.accountId === accountId && !t.mirror));
    for (const it of items) {
      it.dup = dups.get(it.key) || null;
      if (!it.userSet) it.include = !it.dup;
    }
  }
  function layoutOptions(s) {
    const acc = acctOf(ui.review.account);
    const opts = [['auto', 'Best match'], ['std', 'Standard reading']];
    if (s.kind === 'pdf') { if (getLayout(acc, 'pdf')) opts.push(['pdf', 'Your statement layout']); }
    else { if (getLayout(acc, 'app')) opts.push(['app', 'Your app layout']); if (getLayout(acc, 'web')) opts.push(['web', 'Your online banking layout']); }
    return opts.map(([v, l]) => `<option value="${v}" ${s.layout === v ? 'selected' : ''}>${l}</option>`).join('');
  }
  function renderReview() {
    const R = ui.review; const v = $('#view-upload');
    const sel = R.items.filter((i) => i.include).length;
    const dupN = R.items.filter((i) => i.dup).length;
    const catOpts = catOptions;
    v.innerHTML = `
      <div class="card"><h2>Check what I read</h2>
        <div class="small muted">${R.items.length} transaction${R.items.length === 1 ? '' : 's'} from ${R.sources.length} file${R.sources.length === 1 ? '' : 's'}.
        ${dupN ? `<b>${dupN}</b> look like repeats, so they're unticked.` : 'No repeats found.'} Fix anything that looks wrong, then save.</div>
        ${R.balanceOk ? `<div class="banner info" style="margin:10px 0 0">✅ <div>Balances check out: all ${R.balanceChecked} balances follow on from each other, so the amounts look right.</div></div>` : ''}
        ${R.breaks ? `<div class="banner warn" style="margin:10px 0 0">⚠️ <div>${R.breaks} place${R.breaks === 1 ? '' : 's'} where the balance doesn't add up. Check the entries marked below.</div></div>` : ''}
        ${R.problems.length ? `<div class="banner warn" style="margin:10px 0 0">⚠️ <div>${R.problems.map(esc).join('<br>')}</div></div>` : ''}
        <label class="field" style="margin:12px 0 4px"><span>Which account are these from?</span><select id="rvAcct">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === R.account ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}<option value="__new">＋ Add another bank…</option></select></label>
        <details class="files-box"><summary class="small">Files and layouts (${R.sources.length}) · not read right? Teach the layout</summary>
          ${R.sources.map((s) => `<div class="file-row" data-key="${s.fileKey}"><div class="grow"><div class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.file.name)}</div>
            <div class="tiny">${s.error ? 'Could not be read' : `${s.count} found · read with ${s.used === 'std' ? 'standard reading' : 'your ' + TYPE_NAMES[s.used].toLowerCase().replace(/s$/, '') + ' layout'}`}</div></div>
            ${s.error ? '' : `<select data-f="layout">${layoutOptions(s)}</select><button class="link" data-f="teach">Teach</button>`}</div>`).join('')}
        </details>
        <label class="row small" style="margin-top:10px"><input type="checkbox" id="keepFiles" ${R.keepFiles ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--navy)"> Keep a copy of the files in the tracker</label>
      </div>
      ${R.items.map((it, idx) => `
        <div class="rv ${it.dup ? 'dup' : ''} ${it.include ? '' : 'off'}" data-idx="${idx}">
          <div class="top">
            <input type="checkbox" data-f="include" ${it.include ? 'checked' : ''} aria-label="Include">
            <div style="flex:1;min-width:0">
              <div class="row between"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.desc)}</b><span class="amt num ${it.dir}">${it.dir === 'out' ? '−' : '+'}${fmt(it.amount)}</span></div>
              <div class="tiny">${niceDate(it.date)} · ${esc(R.sources[it.fileKey].file.name)}${it.balance != null ? ' · balance ' + fmt(it.balance) : ''}</div>
              <div style="margin-top:4px">${it.dateCheck ? '<span class="tag dup">Date not on screenshot, please check</span> ' : ''}${it.amountCheck ? '<span class="tag dup">Amount unclear, please check and tick</span> ' : ''}${it.balanceWarn ? '<span class="tag dup">Balance doesn\'t add up here</span> ' : ''}${it.dup ? `<span class="tag dup">${it.dup.level === 'likely' ? 'Likely repeat' : 'Possible repeat'} of ${esc(it.dup.match.desc)}, ${niceDate(it.dup.match.date, false)}${it.dup.where === 'batch' ? ' (in this upload)' : ''}</span>` : '<span class="tag new">New</span>'}</div>
            </div>
          </div>
          <details style="margin-top:6px"><summary class="small muted">Edit details</summary>
            <div class="grid">
              <input class="full" type="text" data-f="desc" value="${esc(it.desc)}" aria-label="Description">
              <input type="date" data-f="date" value="${it.date}" aria-label="Date">
              <input type="number" inputmode="decimal" step="0.01" data-f="amount" value="${it.amount}" aria-label="Amount">
              <div class="dir-toggle"><button data-dir="out" class="out ${it.dir === 'out' ? 'on' : ''}">Money out</button><button data-dir="in" class="in ${it.dir === 'in' ? 'on' : ''}">Money in</button></div>
              <select data-f="category" aria-label="Category">${catOpts(it.category)}</select>
              <input class="full" type="text" data-f="detail" value="${esc(it.detail)}" placeholder="Notes" aria-label="Notes">
            </div>
          </details>
          ${it.dup ? '' : `<div class="row small" style="margin-top:4px"><span class="muted">Category:</span><select data-f="category" style="width:auto;padding:5px 8px;font-size:13px">${catOpts(it.category)}</select></div>`}
          ${!it.dup && it.category === 'interbank' && S.accounts.length > 1 ? `<div class="row small" style="margin-top:6px;flex-wrap:wrap"><span class="muted">⇄ ${it.dir === 'out' ? 'Sent to' : 'Came from'}:</span><select data-f="ownAcct" style="width:auto;padding:5px 8px;font-size:13px">
            ${S.accounts.filter((a) => a.id !== R.account).map((a) => `<option value="${a.id}" ${it.ownAcct === a.id ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}
            <option value="?" ${it.ownAcct === '?' ? 'selected' : ''}>Not sure</option></select>
            <span class="tiny" style="flex-basis:100%">${it.ownFound && it.ownAcct !== '?' ? 'Matches an entry already saved in that bank.' : it.ownAcct === '?' ? "Won't count as spending. Pick the bank so its balance moves too." : "If that bank's side isn't saved yet, a matching entry is added there so both balances move."}</span></div>` : ''}
        </div>`).join('')}
      <div class="sticky-actions"><button class="btn" id="rvCancel">Cancel</button><button class="btn primary" id="rvSave">Save ${sel}</button></div>`;

    $('#keepFiles').onchange = (e) => { R.keepFiles = e.target.checked; };
    $$('.file-row', v).forEach((row) => {
      const src = R.sources.find((s) => String(s.fileKey) === row.dataset.key);
      const sel = row.querySelector('[data-f=layout]'); if (sel) sel.onchange = () => { src.layout = sel.value; buildItems(R); renderReview(); };
      const t = row.querySelector('[data-f=teach]'); if (t) t.onclick = () => openTrainer({ accId: R.account, type: src.kind === 'pdf' ? 'pdf' : (src.used === 'web' ? 'web' : src.used === 'app' ? 'app' : null), src });
    });
    $('#rvAcct').onchange = async (e) => {
      let id = e.target.value;
      if (id === '__new') { id = await newAccount(); if (!id) { e.target.value = R.account; return; } }
      R.account = id; buildItems(R); renderReview();
    };
    $$('.rv', v).forEach((card) => {
      const it = R.items[+card.dataset.idx];
      card.addEventListener('change', (e) => {
        const f = e.target.dataset.f; if (!f) return;
        if (f === 'include') { it.include = e.target.checked; it.userSet = true; card.classList.toggle('off', !it.include); $('#rvSave').textContent = `Save ${R.items.filter((i) => i.include).length}`; return; }
        if (f === 'amount') it.amount = P.round2(parseFloat(e.target.value) || 0);
        else it[f] = e.target.value;
        if (f === 'category') {
          it.catSet = true;
          if (it.category === 'interbank') { if (!it.ownAcct) { const others = S.accounts.filter((a) => a.id !== R.account); it.ownAcct = others.length === 1 ? others[0].id : '?'; } }
          else if (it.ownAcct) { delete it.ownAcct; it.ownFound = false; it.ownOff = true; }
          const y = window.scrollY; renderReview(); window.scrollTo(0, y); return;
        }
        if (f === 'ownAcct') { it.ownFound = false; const y = window.scrollY; renderReview(); window.scrollTo(0, y); return; }
        if (f === 'desc' || f === 'amount' || f === 'date') { const top = card.querySelector('.top b'); top.textContent = it.desc; card.querySelector('.amt').textContent = (it.dir === 'out' ? '−' : '+') + fmt(it.amount); }
      });
      $$('.dir-toggle button', card).forEach((b) => b.addEventListener('click', () => {
        it.dir = b.dataset.dir;
        $$('.dir-toggle button', card).forEach((x) => x.classList.toggle('on', x === b));
        const a = card.querySelector('.amt'); a.className = 'amt num ' + it.dir; a.textContent = (it.dir === 'out' ? '−' : '+') + fmt(it.amount);
      }));
    });
    $('#rvCancel').onclick = () => { ui.review = null; renderUpload(); };
    $('#rvSave').onclick = saveReview;
  }

  async function saveReview() {
    const R = ui.review; const btn = $('#rvSave'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    busy = true;
    try {
      const now = new Date();
      const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const hm = `${pad(now.getHours())}${pad(now.getMinutes())}`;
      const path = `${day.slice(0, 4)}/${day.slice(0, 7)}/${day}`;
      const fileIds = {};
      if (R.keepFiles) {
        let n = 1;
        for (const s of R.sources) {
          const ext = (s.file.name.match(/\.([a-z0-9]+)$/i) || [, s.kind === 'pdf' ? 'pdf' : 'jpg'])[1].toLowerCase();
          let name;
          let stem;
          do { stem = `${day}_${hm}_${pad(n++)}`; } while (S.files.some((f) => f.path === path && f.name.startsWith(stem + '.')));
          name = `${stem}.${ext}`;
          const id = uid();
          const bytes = await s.file.arrayBuffer();
          const rec = await encrypt(KEY, bytes);
          let thumb = null;
          if (s.thumb) thumb = await encrypt(KEY, await s.thumb.arrayBuffer());
          await DB.put('files', id, { iv: rec.iv, data: rec.data, thumb });
          S.files.push({ id, name, path, mime: s.file.type || (s.kind === 'pdf' ? 'application/pdf' : 'image/jpeg'), kind: s.kind, size: bytes.byteLength,
            uploadedAt: now.getTime(), origName: s.file.name, hasThumb: !!thumb });
          fileIds[s.fileKey] = id;
        }
      }
      S.settings.lastAccount = R.account;
      const pairedBefore = new Set(S.txns.filter((t) => t.internal).map((t) => t.id));
      let added = 0; const ownPicked = []; const ownOff = [];
      for (const it of R.items) {
        if (!it.include) continue;
        const nid = uid();
        if (it.category === 'interbank') ownPicked.push([nid, it.ownAcct || '?']);
        else if (it.ownOff) ownOff.push(nid);
        S.txns.push({ id: nid, prevCategory: it.category === 'interbank' ? (it.guess !== 'interbank' ? it.guess : undefined) : undefined, date: it.date, desc: it.desc.trim() || 'Unknown', detail: it.detail || '', amount: P.round2(+it.amount),
          dir: it.dir, balance: it.balance ?? null, category: it.category, accountId: R.account, serial: it.serial || '', seq: it.seq || 0,
          fileId: fileIds[it.fileKey] || null, source: R.sources[it.fileKey].kind, addedAt: now.getTime() });
        if (it.category !== it.guess && it.category !== 'interbank') S.rules[P.normKey(it.desc)] = it.category;
        added++;
      }
      // ones you said aren't transfers stay out of the automatic matching
      for (const id of ownOff) { const t = S.txns.find((x) => x.id === id); t.internalMode = 'off'; }
      applyTransfers();
      // ones in Inter-bank transfers are linked to the bank you chose: its own entry if saved, otherwise a matching one is added
      for (const [id, target] of ownPicked) linkTransfer(S.txns.find((x) => x.id === id), target);
      applyTransfers();
      const newPairs = S.txns.filter((t) => t.internal && !pairedBefore.has(t.id) && t.dir === 'out').length;
      await saveState();
      ui.review = null;
      busy = false;
      if (newPairs) setTimeout(() => toast(`⇄ Found ${newPairs} transfer${newPairs === 1 ? '' : 's'} between your accounts. Both sides are now under Inter-bank transfers and don't count as spending.`), 2600);
      toast(`Nice, all saved! ${added} transaction${added === 1 ? '' : 's'} added.`, true);
      const b = computeBalance(); const lvl = b && alertLevel(b.value);
      if (lvl) setTimeout(() => toast(lvl === 'crit' ? `Careful! Balance ${fmt(b.value)} is below your critical limit.` : `Steady lah, balance ${fmt(b.value)} is below your warning limit.`), 2600);
      ui.anchor = null;
      go('home');
    } catch (e) {
      console.error(e); busy = false; btn.disabled = false; btn.textContent = 'Try again';
      toast('Something went wrong while saving: ' + (e.message || e));
    }
  }

  /* ----- Reading PDFs ----- */
  let pdfjsLib = null;
  async function loadPdfJs() {
    if (pdfjsLib) return pdfjsLib;
    pdfjsLib = await import('./pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', location.href).href;
    return pdfjsLib;
  }
  async function readPdf(file, progress) {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
    task.onPassword = async (cb, reason) => {
      const pw = await askText(reason === 2 ? 'That password was wrong. Try again.' : `${file.name} is password-protected`, 'Statement password', true);
      if (pw == null) task.destroy(); else cb(pw);
    };
    const doc = await task.promise;
    const items = []; const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      progress((p - 1) / doc.numPages, `Page ${p} of ${doc.numPages}`);
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const words = [];
      for (const it of tc.items) {
        if (!it.str) continue;
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, page: p });
        // split into words with estimated positions, so a layout can tell columns apart
        const h = it.height || Math.abs(it.transform[3]) || 8; const cw = it.width / Math.max(1, it.str.length);
        let x = it.transform[4]; const y1 = vp.height - it.transform[5]; const y0 = y1 - h;
        for (const part of it.str.split(/(\s+)/)) { if (part.trim()) words.push({ text: part, bbox: { x0: x, x1: x + part.length * cw, y0, y1 } }); x += part.length * cw; }
      }
      pages.push({ width: vp.width, height: vp.height, words });
    }
    const rows = P.pdfItemsToRows(items);
    const res = P.parseStatementAuto(rows);
    if (!res.txns.length && items.length < 20) throw new Error('this PDF has no readable text (it may be a scanned image)');
    let thumb = null;
    try {
      const page = await doc.getPage(1); const vp = page.getViewport({ scale: 1 }); const sc = 300 / vp.width;
      const c = document.createElement('canvas'); const v2 = page.getViewport({ scale: sc }); c.width = v2.width; c.height = v2.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: v2 }).promise;
      thumb = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.7));
    } catch { /* thumbnail is optional */ }
    return { txns: res.txns, period: res.period, thumb, raw: { kind: 'pdf', rows, pages } };
  }

  /* ----- Reading screenshots (OCR) ----- */
  let tessWorker = null; let tessLoading = null; let ocrLog = null;
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('could not load the reading tool. Connect to the internet once so it can download.')); document.head.appendChild(s); });
  }
  async function getWorker() {
    if (tessWorker) return tessWorker;
    if (!tessLoading) tessLoading = (async () => {
      if (!window.Tesseract) await loadScript(TESS);
      tessWorker = await Tesseract.createWorker('eng', 1, { logger: (m) => ocrLog && ocrLog(m) });
      try { localStorage.setItem('ocrReady', '1'); } catch { /* ignore */ }
      return tessWorker;
    })().catch((e) => { tessLoading = null; throw e; });
    return tessLoading;
  }
  // Download the reading tool in the background once, so it is there when offline later.
  async function warmUpOcr() {
    try { if (localStorage.getItem('ocrReady') === '1' && !navigator.onLine) return; } catch { /* ignore */ }
    if (!navigator.onLine) return;
    try { await getWorker(); } catch { /* try again next time */ }
  }

  function classifyColour(ctx, b) {
    const w = Math.max(1, Math.round(b.x1 - b.x0)), h = Math.max(1, Math.round(b.y1 - b.y0));
    const d = ctx.getImageData(Math.round(b.x0), Math.round(b.y0), w, h).data;
    let red = 0, green = 0; const n = w * h;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], bb = d[i + 2];
      if (r > g + 50 && r > bb + 50) red++;
      else if (g > r + 40 && g > bb + 15) green++;
    }
    if (Math.max(red, green) / n < 0.04) return 'grey'; // dark, grey or blue text
    return red >= green ? 'red' : 'green';
  }
  function flattenWords(data) {
    if (data.words && data.words.length) return data.words;
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) out.push(w);
    return out;
  }
  // Cut tall screenshots at blank rows so no text line is split.
  function findCut(ctx, w, target, search) {
    const y0 = Math.max(0, target - search);
    const d = ctx.getImageData(0, y0, w, search).data;
    let best = target, bestRange = Infinity;
    for (let row = search - 1; row >= 0; row--) {
      let mn = 255, mx = 0;
      for (let x = 0; x < w; x += 3) { const i = (row * w + x) * 4; const l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; if (l < mn) mn = l; if (l > mx) mx = l; }
      const range = mx - mn;
      if (range < bestRange - 2) { bestRange = range; best = y0 + row; }
      if (range < 6) return y0 + row;
    }
    return best;
  }

  async function readImage(file, progress, carryDate) {
    progress(0.02, 'Preparing the reading tool…');
    const worker = await getWorker();
    const bmp = await createImageBitmap(file);
    const scale = bmp.width < 1000 ? Math.min(3, 1080 / bmp.width) : 1;
    const W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale);
    // Thumbnail
    const tc = document.createElement('canvas'); tc.width = 240; tc.height = Math.min(480, Math.round((bmp.height / bmp.width) * 240));
    tc.getContext('2d').drawImage(bmp, 0, 0, bmp.width, (tc.height / 240) * bmp.width, 0, 0, tc.width, tc.height);
    const thumb = await new Promise((r) => tc.toBlob(r, 'image/jpeg', 0.75));
    // Chunks for very tall screenshots
    const CH = 2600;
    const cuts = [0];
    if (H > CH * 1.3) {
      const probe = document.createElement('canvas'); probe.width = W; probe.height = 400;
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      let y = 0;
      while (H - y > CH * 1.3) {
        const target = y + CH;
        pctx.clearRect(0, 0, W, 400);
        pctx.drawImage(bmp, 0, (target - 400) / scale, bmp.width, 400 / scale, 0, 0, W, 400);
        const cut = findCut(pctx, W, 400, 400) + (target - 400);
        y = cut > y + 200 ? cut : target; cuts.push(y);
      }
    }
    cuts.push(H);
    const words = [];
    for (let c = 0; c < cuts.length - 1; c++) {
      const y0 = cuts[c], h = cuts[c + 1] - y0;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, y0 / scale, bmp.width, h / scale, 0, 0, W, h);
      ocrLog = (m) => { if (m.status === 'recognizing text') progress(0.05 + 0.9 * ((c + m.progress) / (cuts.length - 1)), `Reading text… ${Math.round(((c + m.progress) / (cuts.length - 1)) * 100)}%`); };
      const { data } = await worker.recognize(cv, {}, { blocks: true });
      for (const w of flattenWords(data)) {
        if (!w.text || !w.text.trim()) continue;
        const b = w.bbox;
        words.push({ text: w.text, bbox: { x0: b.x0, x1: b.x1, y0: b.y0 + y0, y1: b.y1 + y0 }, colour: classifyColour(ctx, b) });
      }
    }
    ocrLog = null;
    bmp.close && bmp.close();
    const { txns, lastDate } = P.parseScreenshotEx({ width: W, height: H, words }, { carryDate });
    return { txns, thumb, lastDate, raw: { kind: 'image', pages: [{ width: W, height: H, words }] } };
  }

  /* ================= Teach a layout ================= */
  const FIELDS = {
    date: { name: 'Date', c: '#f59e0b' }, desc: { name: 'Description', c: '#3b82f6' }, amount: { name: 'Amount', c: '#ef4444' },
    out: { name: 'Money out', c: '#e11d48' }, in: { name: 'Money in', c: '#16a34a' }, bal: { name: 'Balance', c: '#8b5cf6' },
  };
  const BANKS = ['RHB', 'Maybank', 'CIMB', 'Public Bank', 'Hong Leong', 'AmBank', 'Bank Islam', 'Bank Rakyat', 'BSN', 'Alliance Bank', 'Affin Bank',
    'OCBC', 'UOB', 'HSBC', 'Standard Chartered', 'Agrobank', 'MBSB', 'GXBank', 'AEON Bank', 'Ryt Bank', 'Boost Bank', 'Other'];

  function openLayouts(accId) {
    const acc = acctOf(accId);
    openSheet(`<h3>Layouts for ${esc(acc.name)}</h3>
      <p class="small muted">The app reads ${acc.bank ? esc(acc.bank) : 'this bank'} automatically. If something isn't read right, teach it where the date, description, amount and balance sit. ${acc.bank && acc.bank !== 'Other' ? `Layouts are shared by all your ${esc(acc.bank)} accounts.` : ''}</p>
      <div class="set">${['app', 'web', 'pdf'].map((t) => { const l = getLayout(acc, t); return `<div class="set-row"><div class="grow">${TYPE_NAMES[t]}<div class="tiny">${l ? `Taught ${new Date(l.updated).toLocaleDateString('en-GB')} from ${esc(l.sample || 'a sample')}` : 'Automatic (standard reading)'}</div></div>
        ${l ? `<button class="link" data-reset="${t}" style="color:var(--text-2)">Use automatic</button>` : ''}<button class="link" data-teach="${t}">${l ? 'Adjust' : 'Teach'}</button></div>`; }).join('')}</div>`);
    $$('.sheet [data-teach]').forEach((b) => b.onclick = () => { closeSheet(); openTrainer({ accId, type: b.dataset.teach }); });
    $$('.sheet [data-reset]').forEach((b) => b.onclick = async () => { delete S.layouts[layoutKey(acc, b.dataset.reset)]; await saveState(); toast('Back to automatic reading.'); openLayouts(accId); });
  }

  async function openTrainer({ accId, type, src }) {
    const acc = acctOf(accId);
    const T = { acc, type: type || (src && src.kind === 'pdf' ? 'pdf' : 'app'), src: src || null, page: 0, tool: 'amount', prof: null, imgUrl: null, pdfUrl: null, drag: null };
    if (T.type !== 'pdf' && src && src.kind === 'pdf') T.type = 'pdf';
    if (T.type === 'pdf' && src && src.kind !== 'pdf') T.type = 'app';
    const el = document.createElement('div'); el.className = 'trainer'; document.body.appendChild(el);
    busy = true; closeSheet();
    const close = () => { el.remove(); busy = false; lastActive = Date.now(); if (T.imgUrl) URL.revokeObjectURL(T.imgUrl); };
    const startProfile = () => {
      const saved = getLayout(acc, T.type);
      T.prof = saved ? JSON.parse(JSON.stringify(saved)) : P.suggestProfile(T.src.raw, T.type);
      if (!T.prof.bands) T.prof.bands = {};
    };
    if (T.src) { startProfile(); if (T.src.kind !== 'pdf') T.imgUrl = URL.createObjectURL(T.src.file); }

    async function pickSample() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = T.type === 'pdf' ? 'application/pdf' : 'image/*';
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        el.querySelector('.tr-body').innerHTML = `<div class="card"><h2><span class="spin"></span>&nbsp; Reading ${esc(f.name)}…</h2><div class="progress"><div id="trBar"></div></div></div>`;
        try {
          const prog = (p) => { const b = el.querySelector('#trBar'); if (b) b.style.width = Math.round(p * 100) + '%'; };
          const res = T.type === 'pdf' ? await readPdf(f, prog) : await readImage(f, prog, null);
          T.src = { file: f, kind: T.type === 'pdf' ? 'pdf' : 'screenshot', raw: res.raw };
          if (T.imgUrl) URL.revokeObjectURL(T.imgUrl);
          T.imgUrl = T.type === 'pdf' ? null : URL.createObjectURL(f);
          T.page = 0; startProfile(); render();
        } catch (e) { toast('Could not read that file: ' + (e.message || e)); render(); }
      };
      inp.click();
    }

    function preview() {
      const res = P.parseWithProfile(T.src.raw, T.prof, { today: todayISO() });
      const std = T.src.kind === 'pdf' ? P.parseStatementAuto(T.src.raw.rows) : P.parseScreenshotEx(T.src.raw.pages[0], { today: todayISO() });
      const tx = res.txns;
      let ok = 0, bad = 0;
      for (let i = 0; i + 1 < tx.length; i++) {
        const a = tx[i], b = tx[i + 1]; if (a.balance == null || b.balance == null) continue;
        const e = (t) => (t.dir === 'in' ? t.amount : -t.amount);
        if (Math.abs(b.balance + e(a) - a.balance) < 0.006 || Math.abs(a.balance + e(b) - b.balance) < 0.006) ok++; else bad++;
      }
      const inn = tx.filter((t) => t.dir === 'in').reduce((s, t) => s + t.amount, 0), out = tx.filter((t) => t.dir === 'out').reduce((s, t) => s + t.amount, 0);
      return `<div class="small"><b>${tx.length}</b> transaction${tx.length === 1 ? '' : 's'} · <span class="amt in">+${fmt(inn)}</span> · <span class="amt out">−${fmt(out)}</span>
        <span class="muted">(standard reading finds ${std.txns.length})</span></div>
        ${ok + bad ? `<div class="banner ${bad ? 'warn' : 'info'}" style="margin:8px 0 0">${bad ? `⚠️ <div>${bad} place${bad === 1 ? '' : 's'} where balances don't add up. Check the Amount and Balance areas.</div>` : `✅ <div>All ${ok + 1} balances follow on from each other.</div>`}</div>` : ''}
        <div class="tr-list">${tx.slice(0, 25).map((t) => `<div class="tr-li"><span class="tiny">${t.date ? shortDate(t.date) : '?'}</span><span class="nm">${esc(t.desc)}${t.detail ? `<small>${esc(t.detail)}</small>` : ''}</span><span class="amt num ${t.dir}">${t.dir === 'out' ? '−' : '+'}${fmt(t.amount)}</span>${t.balance != null ? `<span class="tiny num">${fmt(t.balance)}</span>` : ''}</div>`).join('') || '<div class="small muted">Nothing found yet. Mark at least the Amount area.</div>'}
        ${tx.length > 25 ? `<div class="tiny">and ${tx.length - 25} more</div>` : ''}</div>`;
    }

    function stageHtml() {
      const pg = T.src.raw.pages[T.page];
      const pct = (v, of) => (v / of) * 100;
      const words = pg.words.map((w) => `<i class="wb" style="left:${pct(w.bbox.x0, pg.width)}%;top:${pct(w.bbox.y0, pg.height)}%;width:${pct(w.bbox.x1 - w.bbox.x0, pg.width)}%;height:${pct(w.bbox.y1 - w.bbox.y0, pg.height)}%"></i>`).join('');
      const bands = Object.entries(T.prof.bands).filter(([, b]) => Array.isArray(b)).map(([k, b]) =>
        `<div class="band" data-k="${k}" style="left:${b[0] * 100}%;width:${(b[1] - b[0]) * 100}%;--bc:${FIELDS[k].c}"><span>${FIELDS[k].name}</span></div>`).join('');
      return `<div class="tr-stage" style="aspect-ratio:${pg.width} / ${pg.height}">
        ${T.src.kind === 'pdf' ? '<canvas class="tr-img" id="trCanvas"></canvas>' : `<img class="tr-img" src="${T.imgUrl}" alt="Sample">`}
        <div class="tr-ov" id="trOv">${words}<div class="shade top" style="height:${(T.prof.top || 0) * 100}%"></div><div class="shade bottom" style="height:${(T.prof.bottom || 0) * 100}%"></div>${bands}<div class="band temp hidden" id="trTemp"></div></div></div>`;
    }

    async function drawPdfPage() {
      const cv = el.querySelector('#trCanvas'); if (!cv) return;
      const pdfjs = await loadPdfJs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await T.src.file.arrayBuffer()), isEvalSupported: false }).promise;
      const page = await doc.getPage(T.page + 1); const vp1 = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: 1100 / vp1.width });
      cv.width = vp.width; cv.height = vp.height;
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    }

    function render() {
      const isPdf = T.type === 'pdf';
      el.innerHTML = `<div class="tr-head"><button class="icon-btn" id="trClose" aria-label="Close">✕</button>
          <div class="grow"><b>Teach a layout</b><div class="tiny">${esc(acc.name)}${acc.bank ? ' · ' + esc(acc.bank) : ''}</div></div>
          ${T.src ? '<button class="btn primary" id="trSave">Save</button>' : ''}</div>
        <div class="tr-body">
          ${isPdf ? '<div class="tr-type">PDF statements</div>' : `<div class="seg"><button data-type="app" class="${T.type === 'app' ? 'on' : ''}">Bank app</button><button data-type="web" class="${T.type === 'web' ? 'on' : ''}">Online banking</button></div>`}
          ${!acc.bank ? `<div class="banner info">🏦 <div>Tip: set which bank this account is with (Settings → Accounts), so the layout is shared by all your accounts at that bank.</div></div>` : ''}
          ${!T.src ? `<div class="card"><h2>Choose a sample</h2><p class="small muted">Pick one ${isPdf ? 'PDF statement' : T.type === 'web' ? 'online banking screenshot' : 'bank app screenshot'} from ${esc(acc.bank || acc.name)}. You'll mark where each part sits, and the app will read every file like it the same way.</p><button class="btn primary block" id="trPick">Choose a sample file</button></div>` : `
          <div class="tr-tools">${Object.entries(FIELDS).map(([k, f]) => `<button class="chip-t ${T.tool === k ? 'on' : ''}" data-tool="${k}" style="--bc:${f.c}"><i></i>${f.name}</button>`).join('')}<button class="chip-t ${T.tool === 'clear' ? 'on' : ''}" data-tool="clear">✕ Remove</button></div>
          <div class="tiny" style="margin:2px 2px 8px">Pick a part, then drag sideways across the sample where it appears. Use <b>Amount</b> for one column with signs or colours, or <b>Money out</b> and <b>Money in</b> when the bank uses two columns.</div>
          ${stageHtml()}
          ${isPdf && T.src.raw.pages.length > 1 ? `<div class="row between" style="margin:8px 0"><button class="btn" id="trPrev">‹ Page</button><span class="small">Page ${T.page + 1} of ${T.src.raw.pages.length}</span><button class="btn" id="trNext">Page ›</button></div>` : ''}
          <div class="card" style="margin-top:12px"><h2>Options</h2>
            <label class="field"><span>Dates are shown</span><select id="trDate">
              ${[['auto', 'Work it out'], ['heading', 'As a heading above a group of entries'], ['column', 'On each line, in the Date area'], ['below', 'Under each entry']].map(([v, l]) => `<option value="${v}" ${(T.prof.dateMode || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field"><span>Money in and money out are shown by</span><select id="trMoney">
              ${[['auto', 'Work it out'], ['colour', 'Colour (green in, red out)'], ['sign', 'Plus and minus signs'], ['columns', 'Separate Money in and Money out areas'], ['crdr', 'CR and DR']].map(([v, l]) => `<option value="${v}" ${(T.prof.moneyIn || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <label class="field"><span>Ignore the top of each ${isPdf ? 'page' : 'screenshot'}: <b id="trTopV">${Math.round((T.prof.top || 0) * 100)}%</b></span><input type="range" id="trTop" min="0" max="50" value="${Math.round((T.prof.top || 0) * 100)}"></label>
            <label class="field"><span>Ignore the bottom: <b id="trBotV">${Math.round((T.prof.bottom || 0) * 100)}%</b></span><input type="range" id="trBot" min="0" max="50" value="${Math.round((T.prof.bottom || 0) * 100)}"></label>
            <div class="row"><button class="btn" id="trSuggest" style="flex:1">Start again from suggestion</button><button class="btn" id="trPick2" style="flex:1">Use another sample</button></div>
          </div>
          <div class="card"><h2>What this layout reads</h2><div id="trPrev2">${preview()}</div></div>`}
        </div>`;
      el.querySelector('#trClose').onclick = close;
      $$('.seg button', el).forEach((b) => b.onclick = () => { T.type = b.dataset.type; if (T.src) startProfile(); render(); });
      const pick = el.querySelector('#trPick') || el.querySelector('#trPick2'); if (pick) pick.onclick = pickSample;
      if (el.querySelector('#trPick2')) el.querySelector('#trPick2').onclick = pickSample;
      if (!T.src) return;
      if (T.src.kind === 'pdf') drawPdfPage();
      el.querySelector('#trSave').onclick = save;
      $$('.chip-t', el).forEach((b) => b.onclick = () => { T.tool = b.dataset.tool; $$('.chip-t', el).forEach((x) => x.classList.toggle('on', x === b)); });
      const upd = () => { el.querySelector('#trPrev2').innerHTML = preview(); };
      el.querySelector('#trDate').onchange = (e) => { T.prof.dateMode = e.target.value; upd(); };
      el.querySelector('#trMoney').onchange = (e) => { T.prof.moneyIn = e.target.value; upd(); };
      const range = (id, key, lbl) => { el.querySelector(id).oninput = (e) => { T.prof[key] = +e.target.value / 100; el.querySelector(lbl).textContent = e.target.value + '%'; el.querySelector(key === 'top' ? '.shade.top' : '.shade.bottom').style.height = e.target.value + '%'; }; el.querySelector(id).onchange = upd; };
      range('#trTop', 'top', '#trTopV'); range('#trBot', 'bottom', '#trBotV');
      el.querySelector('#trSuggest').onclick = () => { T.prof = P.suggestProfile(T.src.raw, T.type); render(); };
      if (el.querySelector('#trPrev')) { el.querySelector('#trPrev').onclick = () => { T.page = Math.max(0, T.page - 1); render(); }; el.querySelector('#trNext').onclick = () => { T.page = Math.min(T.src.raw.pages.length - 1, T.page + 1); render(); }; }
      bindDrag(upd);
    }

    function bindDrag(upd) {
      const ov = el.querySelector('#trOv'); const tmp = el.querySelector('#trTemp');
      const fx = (e) => { const r = ov.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
      ov.addEventListener('pointerdown', (e) => {
        const x = fx(e);
        if (T.tool === 'clear') {
          const hit = Object.entries(T.prof.bands).find(([, b]) => Array.isArray(b) && x >= b[0] && x <= b[1]);
          if (hit) { delete T.prof.bands[hit[0]]; render(); }
          return;
        }
        T.drag = { x0: x, id: e.pointerId, moved: false };
        tmp.style.setProperty('--bc', FIELDS[T.tool].c); tmp.classList.remove('hidden'); tmp.style.left = x * 100 + '%'; tmp.style.width = '0%';
      });
      ov.addEventListener('pointermove', (e) => {
        if (!T.drag || e.pointerId !== T.drag.id) return;
        const x = fx(e); if (Math.abs(x - T.drag.x0) > 0.01) T.drag.moved = true;
        tmp.style.left = Math.min(x, T.drag.x0) * 100 + '%'; tmp.style.width = Math.abs(x - T.drag.x0) * 100 + '%';
      });
      const end = (e) => {
        if (!T.drag || e.pointerId !== T.drag.id) return;
        const x = fx(e); const a = Math.min(x, T.drag.x0), b = Math.max(x, T.drag.x0); const moved = T.drag.moved; T.drag = null;
        tmp.classList.add('hidden');
        if (!moved || b - a < 0.02) return;
        const k = T.tool;
        T.prof.bands[k] = [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000];
        if (k === 'amount') { delete T.prof.bands.out; delete T.prof.bands.in; if (T.prof.moneyIn === 'columns') T.prof.moneyIn = 'auto'; }
        if (k === 'out' || k === 'in') { delete T.prof.bands.amount; T.prof.moneyIn = 'columns'; }
        if (k === 'date' && (T.prof.dateMode || 'auto') === 'auto') T.prof.dateMode = 'column';
        render(); upd && upd();
      };
      ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', () => { T.drag = null; tmp.classList.add('hidden'); });
    }

    async function save() {
      const b = T.prof.bands;
      if (!b.amount && !(b.out || b.in)) { toast('Mark the Amount area first (or Money out and Money in).'); return; }
      S.layouts = S.layouts || {};
      S.layouts[layoutKey(acc, T.type)] = { ...T.prof, updated: Date.now(), sample: T.src.file ? T.src.file.name : 'a sample' };
      await saveState();
      close();
      toast(`Saved. ${TYPE_NAMES[T.type]} from ${acc.bank || acc.name} will be read this way.`, true);
      if (ui.review && ui.review.items) { buildItems(ui.review); if (ui.tab === 'upload') renderReview(); }
    }
    render();
  }

  /* ================= Transactions ================= */
  function renderTx() {
    const billsNow = featureOn('bills') ? detectBills() : null;
    const v = $('#view-tx'); const F = ui.txFilter;
    const monthsAvail = [...new Set(S.txns.map((t) => t.date.slice(0, 7)))].sort().reverse();
    let list = S.txns.filter((t) => (!F.month || t.date.startsWith(F.month)) && (!F.from || (t.date >= F.from && t.date <= F.to)) &&
      (!F.cat || t.category === F.cat) && (!F.dir || t.dir === F.dir) && (!F.acct || t.accountId === F.acct));
    if (F.q) { const q = F.q.toLowerCase(); list = list.filter((t) => `${t.desc} ${t.detail} ${t.amount}`.toLowerCase().includes(q)); }
    list.sort((a, b) => -order(a, b));
    const groups = new Map(); for (const t of list) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
    const tot = list.reduce((s, t) => s + (t.dir === 'out' ? -t.amount : t.amount), 0);
    // Balance at the end of each listed day (for the chosen account, or all accounts together).
    const eod = new Map();
    const days = [...groups.keys()].sort();
    if (days.length) for (const s of balanceSeries(days[0], days[days.length - 1], F.acct || null)) if (s.v != null) eod.set(s.d, s.v);
    v.innerHTML = `
      <input type="search" id="txQ" placeholder="Search name, note or amount" value="${esc(F.q)}" style="margin-bottom:8px">
      <div class="filters">
        <select id="fMonth"><option value="">All months</option>${monthsAvail.map((m) => `<option value="${m}" ${m === F.month ? 'selected' : ''}>${MONTHS[+m.slice(5) - 1].slice(0, 3)} ${m.slice(0, 4)}</option>`).join('')}</select>
        <select id="fCat"><option value="">All Categories</option>${catOptions(F.cat)}</select>
        ${S.accounts.length > 1 ? `<select id="fAcct"><option value="">All accounts</option>${S.accounts.map((a) => `<option value="${a.id}" ${a.id === F.acct ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>` : ''}
        <select id="fDir"><option value="">In & out</option><option value="out" ${F.dir === 'out' ? 'selected' : ''}>Money out</option><option value="in" ${F.dir === 'in' ? 'selected' : ''}>Money in</option></select>
      </div>
      ${F.from ? `<button class="chip" id="fPeriod">${esc(F.label || F.from + ' – ' + F.to)} ✕</button>` : ''}
      <div class="tiny" style="margin:0 4px 4px">${list.length} transaction${list.length === 1 ? '' : 's'} · net ${tot < 0 ? '−' : '+'}${fmt(Math.abs(tot))}</div>
      ${list.length ? [...groups.entries()].map(([d, ts]) => {
        // With all accounts shown, moves between your own accounts cancel out, so they're left out of In and Spent.
        const keep = (t) => F.acct || !t.internal;
        const out = ts.filter((t) => t.dir === 'out' && keep(t)).reduce((s, t) => s + t.amount, 0);
        const inn = ts.filter((t) => t.dir === 'in' && keep(t)).reduce((s, t) => s + t.amount, 0);
        const b = eod.get(d);
        const lvl = b != null && alertLevel(b);
        return `<div class="day-h"><div class="dh-top"><span>${niceDate(d)}</span><span class="dh-bal ${lvl || ''}">${b != null ? `Balance <b class="num">${fmt(b)}</b>` : ''}</span></div>
          <div class="dh-tot num"><span class="amt in ${inn ? '' : 'zero'}">In +${fmt(inn)}</span><span class="amt out ${out ? '' : 'zero'}">Spent −${fmt(out)}</span></div></div><div class="tx-group">${ts.map((t) => txRow(t, billsNow)).join('')}</div>`;
      }).join('') : `<div class="empty"><p>No transactions match.</p></div>`}`;
    let qt; $('#txQ').oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value; renderTx(); const q = $('#txQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
    $('#fMonth').onchange = (e) => { F.month = e.target.value; F.from = F.to = ''; renderTx(); };
    $('#fAcct') && ($('#fAcct').onchange = (e) => { F.acct = e.target.value; renderTx(); });
    $('#fPeriod') && ($('#fPeriod').onclick = () => { F.from = F.to = ''; renderTx(); });
    $('#fCat').onchange = (e) => { F.cat = e.target.value; renderTx(); };
    $('#fDir').onchange = (e) => { F.dir = e.target.value; renderTx(); };
    $$('.tx', v).forEach((r) => r.addEventListener('click', () => editTx(r.dataset.id)));
    // Tick or untick "Bill": applies to every payment with the same name
    $$('.billbox', v).forEach((l) => {
      l.addEventListener('click', (e) => e.stopPropagation());
      l.querySelector('input').onchange = async (e) => {
        const t = S.txns.find((x) => x.id === l.dataset.billtx); const key = P.normKey(t.desc); const X = XS();
        if (e.target.checked) { X.billsForce[key] = 1; delete X.billsIgnore[key]; } else { X.billsIgnore[key] = 1; delete X.billsForce[key]; }
        await saveState();
        $$('.billbox', v).forEach((o) => { const ot = S.txns.find((x) => x.id === o.dataset.billtx); if (ot && P.normKey(ot.desc) === key) o.querySelector('input').checked = e.target.checked; });
        toast(e.target.checked ? `${t.desc} is now a bill. It shows in Upcoming bills.` : `${t.desc} isn't treated as a bill any more.`);
      };
    });
  }
  function otherAcct(t) {
    const p = t.pair && S.txns.find((x) => x.id === t.pair);
    return p ? acctShort(acctOf(p.accountId)) : 'your other account';
  }
  function txRow(t, bills) {
    const c = catById(t.category);
    const billBox = bills && t.dir === 'out' && !t.internal && !t.mirror
      ? `<label class="billbox" data-billtx="${t.id}"><input type="checkbox" ${isBillKey(P.normKey(t.desc), bills) ? 'checked' : ''}><span>Bill</span></label>` : '';
    return `<div class="tx" data-id="${t.id}"><div class="dot" style="background:${c.color}">${t.internal ? '⇄' : esc(c.name.slice(0, 1))}</div>
      <div class="mid"><div class="d1">${esc(t.desc)}</div><div class="d2">${S.accounts.length > 1 ? acctChip(t.accountId || S.accounts[0].id) : ''}${esc(c.name)}${t.internal ? ` · <span class="own">${t.dir === 'out' ? 'to' : 'from'} ${esc(otherAcct(t))}</span>` : ''}${t.detail ? ' · ' + esc(t.detail) : ''}</div></div>
      <div class="tx-end"><div class="amt num ${t.dir}">${t.dir === 'out' ? '−' : '+'}${fmt(t.amount)}</div>${billBox}</div></div>`;
  }
  function editTx(id) {
    const t = S.txns.find((x) => x.id === id); if (!t) return;
    const file = t.fileId && S.files.find((f) => f.id === t.fileId);
    openSheet(`<h3>Edit transaction</h3>
      <label class="field"><span>Description</span><input type="text" id="eDesc" value="${esc(t.desc)}"></label>
      <div class="row"><label class="field" style="flex:1"><span>Date</span><input type="date" id="eDate" value="${t.date}"></label>
      <label class="field" style="flex:1"><span>Amount (MYR)</span><input type="number" inputmode="decimal" step="0.01" id="eAmt" value="${t.amount}"></label></div>
      <div class="field"><span>Direction</span><div class="dir-toggle" id="eDir"><button data-dir="out" class="out ${t.dir === 'out' ? 'on' : ''}">Money out</button><button data-dir="in" class="in ${t.dir === 'in' ? 'on' : ''}">Money in</button></div></div>
      <label class="field"><span>Category</span><select id="eCat">${catOptions(t.category)}</select></label>
      <label class="field"><span>Notes</span><input type="text" id="eNote" value="${esc(t.detail)}"></label>
      ${S.accounts.length > 1 ? `<label class="field"><span>Account</span><select id="eAcct">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === t.accountId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>` : ''}
      ${S.accounts.length > 1 ? `<label class="field"><span>Transfer between my accounts? ${t.dir === 'out' ? 'Sent to' : 'Came from'}</span><select id="eOwnAcct">
        <option value="">No, not between my accounts</option>
        ${S.accounts.filter((a) => a.id !== t.accountId).map((a) => `<option value="${a.id}" ${t.internal && t.pair && (S.txns.find((x) => x.id === t.pair) || {}).accountId === a.id ? 'selected' : ''}>${esc(acctLabel(a))}</option>`).join('')}
        ${t.internal && !t.pair ? '<option value="?" selected>One of my accounts (not set)</option>' : ''}</select></label>
        ${t.internal ? `<div class="tiny" style="margin:-6px 0 12px">${t.mirror ? 'This entry was added to match the transfer. It will be swapped for the bank\'s own entry when you upload it.' : (S.txns.find((x) => x.id === t.pair) || {}).mirror ? 'A matching entry was added to the other bank, so its balance moves too.' : t.pair ? 'Matched with the entry from the other bank.' : 'Choose the other bank so its balance moves too.'} Not counted as spending or money in.</div>` : ''}` : ''}
      ${featureOn('export') ? reliefSelect(t) : ''}
      <label class="row small" style="margin-bottom:12px"><input type="checkbox" id="eSal" ${isSalary(t) ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--navy)"> This is my salary (starts a new pay cycle)</label>
      ${t.balance != null ? `<div class="tiny" style="margin-bottom:12px">Bank balance after this: ${fmt(t.balance)}</div>` : ''}
      ${file ? `<button class="btn block" id="eFile" style="margin-bottom:10px">View the ${file.kind === 'pdf' ? 'statement' : 'screenshot'} (${esc(file.name)})</button>` : ''}
      <div class="row"><button class="btn danger" id="eDel">Delete</button><span class="spacer"></span><button class="btn primary" id="eSave">Save</button></div>`);
    let dir = t.dir;
    $$('#eDir button').forEach((b) => b.onclick = () => { dir = b.dataset.dir; $$('#eDir button').forEach((x) => x.classList.toggle('on', x === b)); });
    $('#eFile') && ($('#eFile').onclick = () => viewFile(file.id));
    // keep the category and the "other bank" choice in step
    const otherIds = S.accounts.filter((a) => a.id !== t.accountId).map((a) => a.id);
    $('#eOwnAcct') && ($('#eOwnAcct').onchange = (e) => {
      if (e.target.value) $('#eCat').value = 'interbank';
      else if ($('#eCat').value === 'interbank') $('#eCat').value = t.prevCategory && t.prevCategory !== 'interbank' ? t.prevCategory : (t.dir === 'in' ? 'income' : 'transfers');
    });
    $('#eCat').onchange = (e) => {
      const sel = $('#eOwnAcct'); if (!sel) return;
      if (e.target.value === 'interbank' && !sel.value) sel.value = otherIds.length === 1 ? otherIds[0] : (sel.querySelector('option[value="?"]') ? '?' : otherIds[0]);
      if (e.target.value !== 'interbank') sel.value = '';
    };
    $('#eSave').onclick = async () => {
      let newCat = $('#eCat').value;
      const ownSel = $('#eOwnAcct');
      let target = ownSel ? ownSel.value : (newCat === 'interbank' ? '?' : '');
      if (newCat === 'interbank' && !target) target = '?';
      const oldPair = t.pair && S.txns.find((x) => x.id === t.pair);
      Object.assign(t, { desc: $('#eDesc').value.trim() || t.desc, date: $('#eDate').value || t.date, amount: P.round2(parseFloat($('#eAmt').value) || t.amount), dir, detail: $('#eNote').value });
      if ($('#eAcct')) t.accountId = $('#eAcct').value;
      const sal = $('#eSal').checked;
      const auto = t.dir === 'in' && /PAYROLL|SALARY|GAJI/i.test(`${t.desc} ${t.detail}`);
      t.salary = sal === auto ? undefined : sal;
      if ($('#eRel')) { if ($('#eRel').value) t.relief = $('#eRel').value; else delete t.relief; }
      const keepPair = target && oldPair && (target === '?' || oldPair.accountId === target) && oldPair.accountId !== t.accountId;
      if (!keepPair && oldPair) {
        // the old match no longer fits: remove a matching entry the app added, or free the other bank's own entry
        if (oldPair.mirror) S.txns = S.txns.filter((x) => x.id !== oldPair.id);
        else { unmarkTransfer(oldPair); oldPair.internalMode = 'off'; }
        delete t.pair;
      }
      if (keepPair && oldPair.mirror) Object.assign(oldPair, { date: t.date, amount: t.amount, dir: t.dir === 'out' ? 'in' : 'out', desc: t.desc });
      if (!target) {
        if (t.internal) { unmarkTransfer(t); t.internalMode = 'off'; if (newCat === 'interbank') newCat = t.category; }
        t.category = newCat;
        if (newCat !== 'interbank') S.rules[P.normKey(t.desc)] = newCat;
      } else if (!keepPair) {
        markTransfer(t, null, 'manual');
        // look for the other bank's own entry first; if it isn't uploaded yet, add a matching one so both balances move
        const pool = S.txns.filter((x) => x.id === t.id || (!x.mirror && !(x.internal && x.pair) && (target === '?' || x.accountId === target)));
        const pair = P.pairTransfers(pool).find(([o, i]) => o === t.id || i === t.id);
        const other = pair && S.txns.find((x) => x.id === (pair[0] === t.id ? pair[1] : pair[0]));
        if (other) { markTransfer(other, t.id, 'manual'); t.pair = other.id; }
        else if (target !== '?') t.pair = makeMirror(t, target).id;
      }
      applyTransfers();
      await saveState(); closeSheet(); render();
      toast(target && target !== '?' && !keepPair ? `Saved. Both ${acctShort(acctOf(t.accountId))} and ${acctShort(acctOf(target))} are updated.` : 'Saved.', true);
    };
    $('#eDel').onclick = async () => {
      if (!(await confirmBox('Delete this transaction?', `${t.desc} · ${fmt(t.amount)}`, 'Delete'))) return;
      S.txns = S.txns.filter((x) => x.id !== id); applyTransfers(); await saveState(); closeSheet(); render(); toast('Deleted.');
    };
  }

  /* ================= Screenshots (folders) ================= */
  async function renderShots() {
    const v = $('#view-shots'); const p = ui.shotsPath;
    const files = S.files;
    const crumbs = `<div class="crumbs"><button data-lvl="0">All</button>${p.map((seg, i) => `<span class="sep">›</span><button data-lvl="${i + 1}">${esc(seg)}</button>`).join('')}</div>`;
    if (!files.length) { v.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><p>No files kept yet. Screenshots and statements you upload will be filed here by upload date.</p></div>`; return; }
    if (p.length < 3) {
      const prefix = p.join('/');
      const inLevel = files.filter((f) => !prefix || f.path.startsWith(prefix + '/') || f.path === prefix);
      const groups = new Map();
      for (const f of inLevel) { const seg = f.path.split('/')[p.length]; groups.set(seg, (groups.get(seg) || 0) + 1); }
      const label = (seg) => p.length === 1 ? MONTHS[+seg.slice(5) - 1] + ' ' + seg.slice(0, 4) : p.length === 2 ? niceDate(seg) : seg;
      v.innerHTML = crumbs + `<div class="folders">${[...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([seg, n]) =>
        `<button class="folder" data-seg="${esc(seg)}"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><div><b>${esc(seg)}</b><span class="tiny">${p.length ? esc(label(seg)) + ' · ' : ''}${n} file${n === 1 ? '' : 's'}</span></div></button>`).join('')}</div>`;
      $$('.folder', v).forEach((b) => b.onclick = () => { ui.shotsPath = [...p, b.dataset.seg]; renderShots(); });
    } else {
      const list = files.filter((f) => f.path === p.join('/')).sort((a, b) => (a.name < b.name ? -1 : 1));
      v.innerHTML = crumbs + `<div class="thumbs">${list.map((f) => `<button class="thumb" data-id="${f.id}"><div class="img" data-thumb="${f.id}">${f.kind === 'pdf' ? 'PDF' : ''}</div><div class="cap">${esc(f.name)}</div></button>`).join('')}</div>`;
      $$('.thumb', v).forEach((b) => b.onclick = () => viewFile(b.dataset.id));
      for (const f of list) if (f.hasThumb) loadThumb(f.id).then((url) => { const el = v.querySelector(`[data-thumb="${f.id}"]`); if (el && url) { el.style.backgroundImage = `url(${url})`; el.textContent = ''; } });
    }
    $$('.crumbs button', v).forEach((b) => b.onclick = () => { ui.shotsPath = p.slice(0, +b.dataset.lvl); renderShots(); });
  }
  const thumbCache = new Map();
  async function loadThumb(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    const rec = await DB.get('files', id); if (!rec || !rec.thumb) return null;
    const url = URL.createObjectURL(new Blob([await decrypt(KEY, rec.thumb)], { type: 'image/jpeg' }));
    thumbCache.set(id, url); return url;
  }
  async function fileBlob(id) {
    const meta = S.files.find((f) => f.id === id); const rec = await DB.get('files', id);
    return new Blob([await decrypt(KEY, rec)], { type: meta.mime });
  }
  async function viewFile(id) {
    const f = S.files.find((x) => x.id === id); if (!f) return;
    const blob = await fileBlob(id); const url = URL.createObjectURL(blob);
    const linked = S.txns.filter((t) => t.fileId === id).sort((a, b) => -order(a, b));
    openSheet(`<h3>${esc(f.name)}</h3>
      <div class="tiny" style="margin-bottom:10px">Uploaded ${new Date(f.uploadedAt).toLocaleString('en-GB')} · originally “${esc(f.origName)}” · ${(f.size / 1024).toFixed(0)} KB</div>
      <div class="viewer">${f.kind === 'pdf' ? `<a class="btn primary block" href="${url}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none">Open the PDF</a>` : `<img src="${url}" alt="Screenshot">`}</div>
      <h4>${linked.length} transaction${linked.length === 1 ? '' : 's'} from this file</h4>
      <div class="tx-group">${linked.slice(0, 60).map(txRow).join('')}</div>
      <div class="row" style="margin-top:16px"><button class="btn danger" id="fDel">Delete file</button><span class="spacer"></span><a class="btn" href="${url}" download="${esc(f.name)}" style="text-decoration:none">Save a copy</a></div>`);
    $$('.sheet .tx').forEach((r) => r.onclick = () => editTx(r.dataset.id));
    $('#fDel').onclick = async () => {
      if (!(await confirmBox('Delete this file?', 'Its transactions stay saved. Only the file is removed.', 'Delete'))) return;
      await DB.del('files', id); S.files = S.files.filter((x) => x.id !== id); S.txns.forEach((t) => { if (t.fileId === id) t.fileId = null; });
      await saveState(); closeSheet(); renderShots(); toast('File deleted.');
    };
  }

  /* ================= Settings ================= */
  async function openSettings() {
    const st = S.settings;
    let storage = '';
    try { const e = await navigator.storage.estimate(); const p = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      storage = `${(e.usage / 1048576).toFixed(1)} MB used${e.quota ? ` of about ${(e.quota / 1073741824).toFixed(1)} GB available` : ''}${p ? ' · protected from clean-up' : ''}`; } catch { storage = 'Unknown'; }
    const ocr = (() => { try { return localStorage.getItem('ocrReady') === '1'; } catch { return false; } })();
    const th = Theme.get();
    showSettingsPage(`
      <h4>Balance alerts</h4><div class="set">
        <div class="set-row"><div class="grow small muted">Get an alert whenever your balance drops below these amounts.</div></div>
        <div class="set-row"><div class="grow"><span class="lvl warn">Warning limit</span><div class="tiny">Amber alert</div></div><input type="number" inputmode="decimal" id="sWarnL" value="${st.warnLimit || ''}" placeholder="MYR e.g. 1000"></div>
        <div class="set-row"><div class="grow"><span class="lvl crit">Critical limit</span><div class="tiny">Red alert</div></div><input type="number" inputmode="decimal" id="sCritL" value="${st.critLimit || ''}" placeholder="MYR e.g. 300"></div>
      </div>
      <h4>Spent vs money in</h4><div class="set">
        <div class="set-row"><div class="grow">Show by</div><select id="sPeriod"><option value="month" ${st.periodMode !== 'cycle' ? 'selected' : ''}>Calendar month</option><option value="cycle" ${st.periodMode === 'cycle' ? 'selected' : ''}>Pay cycle</option></select></div>
        <div class="set-row"><div class="grow">Pay day if no salary is found<div class="tiny">Pay cycles normally start on the day your salary comes in</div></div><select id="sPayDay"><option value="">Auto (${payDay()})</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${st.payDay === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>
      </div>
      <h4>Accounts</h4><div class="set" id="acctList">${S.accounts.map((a) => `<div class="acct" data-id="${a.id}">
          <div class="row"><input type="text" value="${esc(a.name)}" aria-label="Account name" data-f="name" style="flex:1;width:0">
            <select data-f="bank" aria-label="Bank" style="flex:1;width:0"><option value="">Which bank?</option>${BANKS.map((b) => `<option ${a.bank === b ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
          <div class="row" style="margin-top:6px"><input type="number" inputmode="decimal" data-f="amt" placeholder="Starting balance" value="${a.start ? a.start.amount : ''}" style="flex:1;width:0"><input type="date" data-f="date" value="${a.start ? a.start.date : todayISO()}" style="flex:1;width:0"></div>
          <div class="row between" style="margin-top:4px"><span class="tiny">Starting balance is only used until a website screenshot or statement shows the real one.</span><button class="link" data-layouts="${a.id}" style="white-space:nowrap">Reading layouts ›</button></div></div>`).join('')}</div>
      <button class="btn block" id="sAddAcct" style="margin-top:8px">Add another account</button>
      <h4>Features</h4><div class="set">
        <div class="set-row"><div class="grow tiny">Turn extras on or off to keep the app as simple as you like. They show on Home.</div></div>
        ${FEATURES.map((f) => `<label class="set-row feat"><div class="grow"><b>${esc(f.name)}</b>${f.soon ? ' <span class="soon">Coming soon</span>' : ''}<div class="tiny">${esc(f.desc)}</div></div><span class="switch"><input type="checkbox" data-feat="${f.id}" ${featureOn(f.id) ? 'checked' : ''}><i></i></span></label>`).join('')}
      </div>
      <h4>Appearance</h4><div class="set">
        <div class="set-row" style="flex-wrap:wrap"><div class="grow" style="flex-basis:100%">Colour theme</div>
          <div class="swatches">${Object.entries(Theme.THEMES).map(([k, t]) => `<button class="swatch ${k === th.theme ? 'on' : ''}" data-theme="${k}" style="--c1:${t.a};--c2:${t.a2}" aria-label="${t.name}"><span></span><small>${t.name}</small></button>`).join('')}</div></div>
        <div class="set-row"><div class="grow">Font for text</div><select id="sFont">${Object.entries(Theme.FONTS).map(([k, f]) => `<option value="${k}" ${k === th.font ? 'selected' : ''}>${f.name}${k === 'nunito' ? ' (default)' : ''}</option>`).join('')}</select></div>
        <div class="set-row"><div class="grow">Font for amounts</div><select id="sNumFont">${Object.entries(Theme.FONTS).map(([k, f]) => `<option value="${k}" ${k === th.numFont ? 'selected' : ''}>${f.name}${k === 'fredoka' ? ' (default)' : ''}</option>`).join('')}</select></div>
        <div class="set-row fontprev"><div class="grow"><span class="fp-head">Food &amp; Drink</span><div class="tiny">Kedai Kopi · 3 Dec</div></div><span class="num fp-num">MYR 1,234.50</span></div>
        <div class="set-row"><div class="grow">Light or dark</div><select id="sMode"><option value="auto" ${th.mode === 'auto' ? 'selected' : ''}>Follow phone</option><option value="light" ${th.mode === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${th.mode === 'dark' ? 'selected' : ''}>Dark</option></select></div>
      </div>
      <h4>Security</h4><div class="set">
        <div class="set-row"><div class="grow">Lock after</div><select id="sLock">${[1, 2, 5, 10].map((n) => `<option ${n === st.autoLockMin ? 'selected' : ''} value="${n}">${n} min</option>`).join('')}</select></div>
        <div class="set-row"><div class="grow">Change PIN</div><button class="link" id="sPin">Change</button></div>
      </div>
      <h4>Categories</h4><div class="set" id="catList">${S.categories.map(catRow).join('')}</div>
      <button class="btn block" id="sAddCat" style="margin-top:8px">Add a category</button>
      <h4>Backup</h4><div class="set">
        <div class="set-row"><div class="grow">Last backup<div class="tiny">${st.lastBackup ? new Date(st.lastBackup).toLocaleString('en-GB') : 'Never'}</div></div><button class="link" id="sBackup">Back up now</button></div>
        <div class="set-row"><div class="grow">Remind me every</div><select id="sRemind">${[3, 7, 14, 30].map((n) => `<option ${n === st.backupDays ? 'selected' : ''} value="${n}">${n} days</option>`).join('')}</select></div>
        <div class="set-row"><div class="grow">Restore from a backup<div class="tiny">Replaces everything on this phone</div></div><button class="link" id="sRestore">Restore</button></div>
        <div class="set-row"><div class="grow">Export files unlocked<div class="tiny">Year › month › day folders. Not encrypted.</div></div><button class="link" id="sExport">Export</button></div>
      </div>
      <h4>Storage & offline</h4><div class="set">
        <div class="set-row"><div class="grow">Storage<div class="tiny">${esc(storage)}</div></div><button class="link" id="sPersist">Protect</button></div>
        <div class="set-row"><div class="grow">Screenshot reader<div class="tiny">${ocr ? 'Downloaded on this phone.' : 'Not downloaded yet. Needs internet once.'}</div></div><button class="link" id="sOcr">${ocr ? 'Check' : 'Download'}</button></div>
      </div>
      <h4>Danger zone</h4><div class="set">
        <div class="set-row"><div class="grow">Delete all data</div><button class="link" id="sWipe" style="color:var(--out)">Delete</button></div>
      </div>
      <div class="credit"><b>ShelWeDuit</b> · Shall we duit? Track lah!<br>Created by ShelGeek<br><span class="tiny">Version ${VER}</span></div>`);

    const saveSettings = async () => { await saveState(); render(); };
    const limit = (id, key) => { $(id).onchange = (e) => { const n = parseFloat(e.target.value); st[key] = isFinite(n) && n > 0 ? P.round2(n) : 0;
      if (st.warnLimit && st.critLimit && st.critLimit > st.warnLimit) toast('Tip: the critical limit is usually lower than the warning limit.');
      saveSettings(); }; };
    limit('#sWarnL', 'warnLimit'); limit('#sCritL', 'critLimit');
    $('#sPeriod').onchange = (e) => { st.periodMode = e.target.value; saveSettings(); };
    $('#sPayDay').onchange = (e) => { st.payDay = e.target.value ? +e.target.value : 0; saveSettings(); };
    $$('#acctList .acct').forEach((row) => row.addEventListener('change', async () => {
      const a = S.accounts.find((x) => x.id === row.dataset.id);
      a.name = row.querySelector('[data-f=name]').value.trim() || a.name;
      a.bank = row.querySelector('[data-f=bank]').value || '';
      const amt = parseFloat(row.querySelector('[data-f=amt]').value);
      a.start = isFinite(amt) ? { amount: P.round2(amt), date: row.querySelector('[data-f=date]').value || todayISO() } : null;
      await saveSettings();
    }));
    $$('[data-layouts]').forEach((b) => b.onclick = () => openLayouts(b.dataset.layouts));
    $('#sAddAcct').onclick = async () => { if (await newAccount()) openSettings(); };
    $$('[data-feat]').forEach((c) => c.onchange = async () => {
      S.settings.features = { ...(S.settings.features || {}), [c.dataset.feat]: c.checked }; await saveState(); render();
      const f = FEATURES.find((x) => x.id === c.dataset.feat);
      toast(`${f.name} ${c.checked ? 'on' : 'off'}${f.soon ? '. It will start like this when it arrives.' : '.'}`);
    });
    $$('.swatch').forEach((b) => b.onclick = () => { Theme.set({ theme: b.dataset.theme }); $$('.swatch').forEach((x) => x.classList.toggle('on', x === b)); render(); });
    $('#sMode').onchange = (e) => { Theme.set({ mode: e.target.value }); render(); };
    $('#sFont').onchange = (e) => { Theme.set({ font: e.target.value }); render(); };
    $('#sNumFont').onchange = (e) => { Theme.set({ numFont: e.target.value }); render(); };
    $('#sLock').onchange = (e) => { st.autoLockMin = +e.target.value; saveSettings(); };
    $('#sRemind').onchange = (e) => { st.backupDays = +e.target.value; saveSettings(); };
    $('#sPin').onclick = changePin;
    $('#sBackup').onclick = backup;
    $('#sRestore').onclick = () => $('#restoreInput').click();
    $('#sExport').onclick = exportFiles;
    $('#sPersist').onclick = async () => { const ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; toast(ok ? 'Storage is protected from automatic clean-up.' : "Chrome didn't allow it yet. Adding the app to your home screen usually helps."); };
    $('#sOcr').onclick = async () => { toast('Downloading the screenshot reader…'); try { await getWorker(); toast('Screenshot reader is ready for offline use.', true); openSettings(); } catch (e) { toast(e.message); } };
    $('#sWipe').onclick = wipe;
    $('#sAddCat').onclick = async () => { const name = await askText('Name of the new category', 'Category name'); if (!name) return;
      S.categories.splice(S.categories.length - 1, 0, { id: 'c' + uid().slice(0, 8), name, color: '#3b82f6', counts: true }); await saveState(); openSettings(); };
    bindCatRows();
  }
  function catRow(c) {
    return `<div class="cat-row" data-id="${c.id}"><input type="color" value="${c.color}" aria-label="Colour"><input type="text" value="${esc(c.name)}" aria-label="Name">
      <label><input type="checkbox" ${c.counts !== false ? 'checked' : ''}>counts</label></div>`;
  }
  function bindCatRows() {
    $$('#catList .cat-row').forEach((r) => {
      const c = S.categories.find((x) => x.id === r.dataset.id);
      r.addEventListener('change', async (e) => {
        if (e.target.type === 'color') c.color = e.target.value;
        if (e.target.type === 'text') c.name = e.target.value.trim() || c.name;
        if (e.target.type === 'checkbox') c.counts = e.target.checked;
        await saveState(); render();
      });
    });
  }

  async function changePin() {
    closeSheet(); closeSettings();
    const newPin = await new Promise((res) => { lockResolver = res; showLock('change-new', 'Change PIN', 'Choose a new PIN of at least 6 digits'); });
    $('#lock').classList.remove('hidden'); lockMsg('Re-encrypting your data…'); busy = true;
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const nk = await deriveKey(newPin, salt);
      for (const f of S.files) {
        const rec = await DB.get('files', f.id); if (!rec) continue;
        const data = await encrypt(nk, await decrypt(KEY, rec));
        const thumb = rec.thumb ? await encrypt(nk, await decrypt(KEY, rec.thumb)) : null;
        await DB.put('files', f.id, { iv: data.iv, data: data.data, thumb });
      }
      KEY = nk;
      META = { salt, iter: ITER, pinLen: newPin.length, verifier: await encrypt(KEY, enc.encode('ok')), created: META.created };
      await saveState(); await DB.put('meta', 'main', META);
      thumbCache.clear();
      $('#lock').classList.add('hidden'); busy = false; toast('PIN changed.', true);
    } catch (e) { busy = false; $('#lock').classList.add('hidden'); toast('Could not change the PIN: ' + e.message); }
  }

  /* ----- Backup / restore / export ----- */
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  async function backup() {
    toast('Preparing your backup…');
    S.settings.lastBackup = Date.now();
    await saveState();
    const zip = new JSZip();
    const stateRec = await DB.get('state', 'main');
    const filesIndex = [];
    for (const f of S.files) {
      const rec = await DB.get('files', f.id); if (!rec) continue;
      const p = `files/${f.path}/${f.name}.enc`;
      zip.file(p, pack(rec));
      let tp = null; if (rec.thumb) { tp = `thumbs/${f.id}.enc`; zip.file(tp, pack(rec.thumb)); }
      filesIndex.push({ id: f.id, path: p, thumb: tp });
    }
    zip.file('state.enc', pack(stateRec));
    zip.file('manifest.json', JSON.stringify({ format: 'spending-tracker-backup', v: 1, created: new Date().toISOString(),
      salt: b64(META.salt), iter: META.iter, pinLen: META.pinLen, verifier: b64(pack(META.verifier)), files: filesIndex }, null, 1));
    zip.file('README.txt', 'Encrypted backup from ShelWeDuit. Restore it in the app (Settings > Restore) with the PIN that was in use when it was made.');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    download(blob, `shelweduit-backup-${todayISO()}.zip`);
    render();
    toast('Backup saved to your Downloads. Keep it somewhere safe, like Google Drive.', true);
  }

  $('#restoreInput').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      const zip = await JSZip.loadAsync(file);
      const man = JSON.parse(await zip.file('manifest.json').async('string'));
      if (man.format !== 'spending-tracker-backup') throw new Error('this is not a ShelWeDuit backup');
      if (S && !(await confirmBox('Restore this backup?', `Made ${new Date(man.created).toLocaleString('en-GB')}. Everything currently on this phone will be replaced.`, 'Restore'))) return;
      closeSheet(); closeSettings();
      const salt = unb64(man.salt); const verifier = unpack(unb64(man.verifier));
      let key = null;
      for (;;) {
        const pin = await new Promise((res) => { lockResolver = res; showLock('restore', 'Restore backup', 'Enter the PIN that was used when this backup was made'); });
        lockMsg('Checking…');
        try { key = await deriveKey(pin, salt, man.iter); await decrypt(key, verifier); break; } catch { shakeDots(); lockMsg('That PIN does not open this backup.'); await new Promise((r) => setTimeout(r, 900)); }
      }
      lockMsg('Restoring…');
      const stateRec = unpack(await zip.file('state.enc').async('uint8array'));
      await decryptJSON(key, stateRec); // make sure it opens
      await DB.clear('files');
      for (const f of man.files) {
        const data = unpack(await zip.file(f.path).async('uint8array'));
        const thumb = f.thumb && zip.file(f.thumb) ? unpack(await zip.file(f.thumb).async('uint8array')) : null;
        await DB.put('files', f.id, { iv: data.iv, data: data.data, thumb });
      }
      META = { salt, iter: man.iter, pinLen: man.pinLen, verifier, created: Date.now() };
      await DB.put('state', 'main', stateRec); await DB.put('meta', 'main', META);
      KEY = key; S = await decryptJSON(KEY, stateRec); migrate(); thumbCache.clear(); shownBal = null;
      onUnlocked(); toast('Backup restored. Your PIN is now the one from the backup.', true);
    } catch (err) {
      console.error(err); toast('Could not restore: ' + (err.message || err));
      if (!KEY) showLock(META ? 'unlock' : 'create', 'ShelWeDuit', META ? 'Enter your PIN' : 'Choose a PIN of at least 6 digits');
    }
  });
  $('#restoreLink').addEventListener('click', () => $('#restoreInput').click());

  async function exportFiles() {
    if (!S.files.length) return toast('There are no files to export yet.');
    if (!(await confirmBox('Export files unlocked?', 'The zip will NOT be encrypted. Anyone who opens it can see your screenshots and statements.', 'Export'))) return;
    toast('Preparing the zip…');
    const zip = new JSZip();
    for (const f of S.files) zip.file(`${f.path}/${f.name}`, await fileBlob(f.id));
    download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `shelweduit-files-${todayISO()}.zip`);
  }

  async function wipe() {
    if (!(await confirmBox('Delete everything?', 'All transactions, files and settings on this phone will be erased. This cannot be undone unless you have a backup.', 'Delete everything'))) return;
    const pin = await askText('Type your PIN to confirm', 'PIN', true, 'numeric');
    if (!pin) return;
    try { const k = await deriveKey(pin, META.salt, META.iter); await decrypt(k, META.verifier); } catch { return toast('Wrong PIN. Nothing was deleted.'); }
    await DB.clear('files'); await DB.clear('state'); await DB.clear('meta');
    KEY = null; S = null; META = null; closeSheet(); closeSettings();
    $('#app').classList.add('hidden');
    showLock('create', 'Welcome', 'Choose a PIN of at least 6 digits');
    toast('All data deleted.');
  }

  /* ================= Sheets, dialogs, toasts ================= */
  // Settings is its own full-screen page; sheets and prompts can still open on top of it.
  // Optional features you can switch on or off in Settings. Ones still being built are marked "Coming soon";
  // your choice is kept, so they start the way you set them when they arrive.
  const FEATURES = [
    { id: 'budgets', name: 'Category budgets', desc: 'A monthly limit for each category, suggested from your usual spending.', on: true },
    { id: 'bills', name: 'Bill reminders', desc: 'Spots regular payments like loans and phone bills, and reminds you before they are due.', on: true },
    { id: 'recap', name: 'Monthly recap and missions', desc: 'A fun summary when your month or pay cycle ends, with missions, achievements and streaks.', on: false },
    { id: 'goals', name: 'Savings goals', desc: 'As many goals as you like, each linked to the account you save in.', on: true },
    { id: 'export', name: 'Export and tax helper', desc: 'Download your transactions as a spreadsheet, plus a yearly tax relief summary.', on: true },
  ];
  const featureOn = (id) => { const f = FEATURES.find((x) => x.id === id); const v = (S.settings.features || {})[id]; return v === undefined ? !!(f && f.on) : !!v; };
  function showSettingsPage(html) {
    let el = $('#setPage'); const fresh = !el;
    if (fresh) { el = document.createElement('div'); el.id = 'setPage'; el.className = 'setpage'; el.setAttribute('role', 'dialog'); document.body.appendChild(el); }
    const y = el.scrollTop;
    el.innerHTML = `<div class="sp-head"><button class="icon-btn" id="spBack" aria-label="Back"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button><h2>Settings</h2></div><div class="sp-body">${html}</div>`;
    el.scrollTop = fresh ? 0 : y;
    $('#spBack').onclick = closeSettings;
    if (fresh) Nav.guard();
    return el;
  }
  function closeSettings() { const el = $('#setPage'); if (el) el.remove(); }
  function openSheet(html) {
    closeSheet(); Nav.guard();
    const scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.onclick = closeSheet;
    const sh = document.createElement('div'); sh.className = 'sheet'; sh.setAttribute('role', 'dialog'); sh.innerHTML = '<div class="grab"></div><button class="close" aria-label="Close">✕</button>' + html;
    sh.querySelector('.close').onclick = closeSheet;
    document.body.append(scrim, sh);
    return sh;
  }
  function closeSheet() { $$('.scrim, .sheet').forEach((e) => e.remove()); }
  function confirmBox(title, text, okLabel) {
    return new Promise((res) => {
      const prev = $('.sheet') ? $('.sheet').innerHTML : null;
      const d = document.createElement('div'); d.className = 'scrim'; d.style.zIndex = 45;
      const s = document.createElement('div'); s.className = 'sheet'; s.style.zIndex = 46;
      s.innerHTML = `<div class="grab"></div><h3>${esc(title)}</h3><p class="muted">${esc(text)}</p><div class="row"><button class="btn" data-a="0" style="flex:1">Cancel</button><button class="btn ${/delete/i.test(okLabel) ? 'danger' : 'primary'}" data-a="1" style="flex:1">${esc(okLabel)}</button></div>`;
      const done = (v) => { d.remove(); s.remove(); res(v); };
      d.onclick = () => done(false); s.querySelectorAll('button').forEach((b) => b.onclick = () => done(b.dataset.a === '1'));
      document.body.append(d, s); void prev;
    });
  }
  // Category lists: A to Z, each word starting with a capital letter, with Other always last.
  const capWords = (s) => s.replace(/(^|[\s\-\/(])([a-z])/g, (m, p, ch) => p + ch.toUpperCase());
  function catOptions(cur) {
    const isOther = (c) => c.id === 'other' || /^others?$/i.test(c.name.trim());
    const list = [...S.categories].sort((x, y) => (isOther(x) - isOther(y)) || x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }));
    return list.map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(capWords(c.name))}</option>`).join('');
  }
  const acctLabel = (a) => a.bank && !a.name.toLowerCase().includes(a.bank.toLowerCase()) ? `${a.name} (${a.bank})` : a.name;
  // Ask for a new account's bank and name. Returns the new account id, or null.
  function newAccount() {
    return new Promise((res) => {
      const d = document.createElement('div'); d.className = 'scrim'; d.style.zIndex = 55;
      const s = document.createElement('div'); s.className = 'sheet'; s.style.zIndex = 56;
      s.innerHTML = `<div class="grab"></div><h3>Add an account</h3>
        <label class="field"><span>Bank</span><select id="naBank"><option value="">Choose a bank</option>${BANKS.map((b) => `<option>${esc(b)}</option>`).join('')}</select></label>
        <label class="field"><span>Account name</span><input type="text" id="naName" placeholder="For example Maybank Savings"></label>
        <div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" data-a="0">Cancel</button><button class="btn primary" data-a="1">Add</button></div>`;
      const bank = s.querySelector('#naBank'), name = s.querySelector('#naName');
      let typed = false; name.oninput = () => { typed = true; };
      bank.onchange = () => { if (!typed) name.value = bank.value && bank.value !== 'Other' ? bank.value : ''; };
      const done = async (ok) => {
        if (ok && !bank.value) { bank.focus(); toast('Choose the bank first.'); return; }
        d.remove(); s.remove();
        if (!ok) return res(null);
        const id = 'a' + uid().slice(0, 8);
        S.accounts.push({ id, name: name.value.trim() || bank.value, bank: bank.value === 'Other' ? '' : bank.value, start: null });
        await saveState(); res(id);
      };
      d.onclick = () => done(false);
      s.querySelectorAll('button').forEach((b) => b.onclick = () => done(b.dataset.a === '1'));
      document.body.append(d, s);
    });
  }
  function askText(title, placeholder, secret = false, mode = 'text') {
    return new Promise((res) => {
      const d = document.createElement('div'); d.className = 'scrim'; d.style.zIndex = 55;
      const s = document.createElement('div'); s.className = 'sheet'; s.style.zIndex = 56;
      s.innerHTML = `<div class="grab"></div><h3>${esc(title)}</h3><input type="${secret ? 'password' : 'text'}" inputmode="${mode}" placeholder="${esc(placeholder)}" style="margin-bottom:12px"><div class="row"><button class="btn" data-a="0" style="flex:1">Cancel</button><button class="btn primary" data-a="1" style="flex:1">OK</button></div>`;
      const inp = s.querySelector('input');
      const done = (v) => { d.remove(); s.remove(); res(v); };
      d.onclick = () => done(null);
      s.querySelectorAll('button').forEach((b) => b.onclick = () => done(b.dataset.a === '1' ? inp.value : null));
      inp.onkeydown = (e) => { if (e.key === 'Enter') done(inp.value); };
      document.body.append(d, s); setTimeout(() => inp.focus(), 50);
    });
  }
  let toastTimer;
  function toast(text, ok = false) {
    $$('.toast').forEach((t) => t.remove()); clearTimeout(toastTimer);
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status');
    t.innerHTML = (ok ? '<svg class="tick" viewBox="0 0 24 24" fill="none" stroke="#46c97c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>' : '') + `<span>${esc(text)}</span>`;
    document.body.appendChild(t); toastTimer = setTimeout(() => t.remove(), 3800);
  }

  /* ---------- Optional updates ----------
     A new version downloads in the background but only takes over when you tap "Update now" on the PIN screen.
     The card shows what's new (from changes.json) for every version newer than the one on this phone. */
  const Updater = (() => {
    let reg = null, waiting = null, newVer = null, notes = [], accepted = false, dismissed = false;
    const cmp = (x, y) => { const p = (v) => String(v).split('.').map(Number); const A = p(x), B = p(y);
      for (let i = 0; i < Math.max(A.length, B.length); i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d; } return 0; };
    const ask = (w, what) => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); w.postMessage(what, [ch.port2]); setTimeout(() => res(null), 3000); });
    const askVersion = (w) => ask(w, 'version');
    async function offer(w) {
      const v = await askVersion(w);
      if (!v) return;
      // this phone already loaded these files (coming from an older updater): switch quietly
      if (cmp(v, self.SWD_VERSION) <= 0) { accepted = true; w.postMessage('update-now'); return; }
      waiting = w; newVer = v;
      try {
        const j = await ask(w, 'changes');
        notes = j.releases.filter((r) => cmp(r.version, self.SWD_VERSION) > 0 && cmp(r.version, v) <= 0);
      } catch { notes = []; }
      show();
    }
    function show() {
      const el = $('#updCard');
      if (!el || !waiting || dismissed || KEY || lockMode !== 'unlock') { el && el.classList.add('hidden'); return; }
      const lines = notes.flatMap((r) => r.notes);
      const big = cmp(newVer.split('.')[0], String(self.SWD_VERSION).split('.')[0]) > 0;
      el.innerHTML = `<div class="upd-top"><div class="upd-coin">${coinSVG('cheer', 52)}</div><div class="upd-h"><b>${big ? '🎉 ' : ''}Version ${esc(newVer)} is ready</b><span>You have ${esc(self.SWD_VERSION)}</span></div></div>
        ${lines.length ? `<ul>${lines.slice(0, 4).map((n) => `<li>${esc(n)}</li>`).join('')}${lines.length > 4 ? `<li class="more">and ${lines.length - 4} more</li>` : ''}</ul>` : '<p>Fixes and improvements.</p>'}
        <div class="upd-b"><button class="later" id="updLater">Later</button><button class="now" id="updNow">Update now</button></div>
        <div class="upd-n">Your data stays as it is either way.</div>`;
      el.classList.remove('hidden');
      $('#updNow').onclick = () => { accepted = true; $('#updNow').textContent = 'Updating…'; waiting.postMessage('update-now'); setTimeout(() => location.reload(), 4000); };
      $('#updLater').onclick = () => { dismissed = true; el.classList.add('hidden'); };
    }
    function start() {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => {
        reg = r;
        const watch = (w) => w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
        if (r.waiting && navigator.serviceWorker.controller) offer(r.waiting);
        if (r.installing) watch(r.installing);
        r.addEventListener('updatefound', () => r.installing && watch(r.installing));
        // look for a new version every time the app is opened or brought back
        r.update().catch(() => {});
        document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
      }).catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (accepted) location.reload(); });
    }
    return { start, show, get reg() { return reg; } };
  })();

  /* ================= Start ================= */
  const VER = `${self.SWD_VERSION || '?'}${self.SWD_DATE ? ' · ' + self.SWD_DATE : ''}`;
  async function start() {
    buildKeypad();
    $('#lockVer').textContent = `Version ${VER}`;
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      Updater.start();
    }
    try { META = await DB.get('meta', 'main'); } catch { META = null; }
    if (META) showLock('unlock', 'ShelWeDuit', 'Enter your PIN to open ShelWeDuit');
    else showLock('create', 'Welcome to ShelWeDuit', 'Choose a PIN of at least 6 digits. You will need it every time you open the app.');
  }
  if (location.hostname === 'localhost') window.__tracker = { get S() { return S; }, readFiles, computeBalance, saveState, render };
  start();
})();
