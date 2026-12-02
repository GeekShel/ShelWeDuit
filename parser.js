/* Parsers for RHB screenshots (OCR words) and RHB PDF statements (pdf.js text).
   Pure functions, no DOM, so they can be tested outside the browser. */
(function (root) {
  'use strict';

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

  const MALAY = { mac: 2, mei: 4, ogo: 7, okt: 9, dis: 11 };
  function monthIndex(word) {
    if (!word) return -1;
    const k = word.slice(0, 3).toLowerCase();
    const i = MONTHS.indexOf(k);
    return i >= 0 ? i : (k in MALAY ? MALAY[k] : -1);
  }

  function toNumber(s) {
    if (s == null) return NaN;
    const neg = /^-|-$/.test(s.trim());
    const n = parseFloat(String(s).replace(/[^0-9.]/g, ''));
    return neg ? -n : n;
  }

  // Fix common OCR slips inside something that should be a money figure.
  function fixDigits(s) {
    return s.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/[S]/g, '5').replace(/[B]/g, '8');
  }

  /* ---------------- Screenshot (OCR) parsing ---------------- */

  // Group OCR words into visual rows by vertical overlap.
  function groupRows(words) {
    const ws = words
      .filter((w) => w.text && w.text.trim())
      .map((w) => ({ ...w, cy: (w.bbox.y0 + w.bbox.y1) / 2, h: w.bbox.y1 - w.bbox.y0 }))
      .sort((a, b) => a.cy - b.cy);
    const rows = [];
    for (const w of ws) {
      let row = null;
      for (let i = rows.length - 1; i >= 0 && i >= rows.length - 3; i--) {
        const r = rows[i];
        const overlap = Math.min(r.y1, w.bbox.y1) - Math.max(r.y0, w.bbox.y0);
        if (overlap > 0.45 * Math.min(r.y1 - r.y0, w.h)) { row = r; break; }
      }
      if (!row) { row = { y0: w.bbox.y0, y1: w.bbox.y1, words: [] }; rows.push(row); }
      row.words.push(w);
      row.y0 = Math.min(row.y0, w.bbox.y0);
      row.y1 = Math.max(row.y1, w.bbox.y1);
    }
    for (const r of rows) {
      r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      r.text = r.words.map((w) => w.text).join(' ');
      const hs = r.words.map((w) => w.h).sort((a, b) => a - b);
      r.h = hs[Math.floor(hs.length / 2)];
    }
    return rows.sort((a, b) => a.y0 - b.y0);
  }

  const UI_NOISE = /^(transactions|all|receipts|statements?|details|statement savings|all receipts|transactions receipts.*)$/i;
  const PIDM = /protected by pidm|pidm up to/i;
  // "30 November 2026", "30 Nov 26", Malay month names ("30 Disember 2026", "1 Ogos 2026") and 30/11/2026, 30-11-26, 30.11.2026
  const DATE_HEADER = /\b(\d{1,2})\s+(jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch)?|mac|apr(?:il)?|may|mei|jun(?:e)?|jul(?:y|ai)?|aug(?:ust)?|ogos|sep(?:t(?:ember)?)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dis(?:ember)?)[a-z]*,?\s+((?:20)?\d\d)\b/i;
  const DATE_NUM = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-]((?:20)?\d\d)\b/;
  function findDate(text) {
    let m = text.match(DATE_HEADER);
    if (m) { const mi = monthIndex(m[2]); const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (mi >= 0 && +m[1] >= 1 && +m[1] <= 31) return { iso: iso(y, mi + 1, +m[1]), text: m[0] }; }
    m = text.match(DATE_NUM);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return { iso: iso(y, +m[2], +m[1]), text: m[0] }; }
    return null;
  }

  // Find every MYR figure on the right-hand side of a row, with its sign and ink colour.
  // Red = money out, green = money in, grey = balance.
  const CUR = /^(MYR|MVR|MYP|MYB|RM)$/i;
  const SIGN_TOKEN = /^[+\-–—~]+$/;
  const SIGN_CUR = /^([+\-–—~])(MYR|MVR|MYP|RM)$/i;
  function findFigures(row, width) {
    const ws = row.words; const figs = [];
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (w.bbox.x0 < width * 0.4) continue;
      const paren = /^\(.*\d.*\)$/.test(w.text);
      const raw = w.text.replace(/^[(\[{'"‘’“”]+|[,;:'"’”)\]}]+$|\.$/g, '').replace(/^([+\-–—~]?)(MYR|MVR|RM)/i, '$1');
      const m = fixDigits(raw).match(/^([+\-–—~]?)(\d{1,3}(?:[,.]\d{3})*[.,]\d{2})$/);
      if (m && paren && !m[1]) m[1] = '-';
      if (!m) continue;
      const num = m[2].replace(/[.,](\d{2})$/, '#$1').replace(/[.,]/g, '').replace('#', '.');
      const value = parseFloat(num);
      if (!isFinite(value)) continue;
      let sign = m[1];
      const used = [w];
      for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
        const t = ws[j].text;
        if (CUR.test(t)) { used.push(ws[j]); continue; }
        const sc = t.match(SIGN_CUR);
        if (sc) { sign = sign || sc[1]; used.push(ws[j]); break; }
        if (SIGN_TOKEN.test(t)) { sign = sign || t[0]; used.push(ws[j]); break; }
        break;
      }
      // Some banks write "RM 12.00 DR" / "CR" instead of a minus sign or colour.
      const nx = ws[i + 1];
      if (nx && /^(DR|CR|Dr|Cr)\.?$/.test(nx.text)) { sign = sign || (/^d/i.test(nx.text) ? '-' : '+'); used.push(nx); }
      figs.push({ value, sign, colour: w.colour || 'unknown', words: used, x0: Math.min(...used.map((u) => u.bbox.x0)) });
    }
    return figs;
  }

  const SHOT_OPEN = /(opening|beginning|closing|ending|available|current|ledger)\s+balance|baki\s+(mula|awal|akhir|semasa|tersedia)|balance\s+(b\/f|c\/f)/i;
  const HAS_TIME = /\b\d{1,2}:\d{2}(\s*[AP]M)?\b/i;
  function parseScreenshotEx(ocr, opts = {}) {
    const width = ocr.width || Math.max(...ocr.words.map((w) => w.bbox.x1));
    const rows0 = groupRows(ocr.words);

    // Column headings on web tables (Debit / Credit / Balance), if any.
    let cols = null;
    for (const r of rows0) {
      const pick = (re) => { const w = r.words.find((x) => re.test(x.text)); return w ? (w.bbox.x0 + w.bbox.x1) / 2 : null; };
      const o = pick(/^(Debit|Withdrawals?|Pengeluaran|Keluar|DR)$/i), n = pick(/^(Credit|Kredit|Deposits?|Simpanan|Masuk|CR)$/i);
      if (o != null && n != null) { cols = { out: o, in: n, bal: pick(/^(Balance|Baki)$/i), y: r.y1 }; break; }
    }

    // First pass: what kind of line is each row?
    const info = rows0.map((row) => {
      const text = row.text.trim();
      const skip = !text || UI_NOISE.test(text) || PIDM.test(text) || /^[^\w]*$/.test(text) || (cols && row.y1 <= cols.y);
      const figs = skip ? [] : findFigures(row, width);
      const dm = skip ? null : findDate(text);
      return { row, text, skip, figs, dm, kind: skip ? 'skip' : dm && !figs.length ? 'date' : figs.length ? 'amt' : 'text' };
    });
    // Dates can be headings over a group (most apps) or sit under each entry (some apps).
    const idx = (k) => info.map((x, i) => (x.kind === k ? i : -1)).filter((i) => i >= 0);
    const dRows = idx('date'), aRows = idx('amt');
    let below = false;
    if (dRows.length && aRows.length) {
      const withTime = dRows.filter((i) => HAS_TIME.test(info[i].text)).length;
      const since = dRows.map((i) => { const p = aRows.filter((a) => a < i).pop(); return p == null ? 99 : i - p; });
      const until = dRows.map((i) => { const n = aRows.find((a) => a > i); return n == null ? 99 : n - i; });
      const avg = (a) => { const v = a.filter((x) => x < 99); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 99; };
      below = (withTime >= dRows.length * 0.5 && aRows[0] < dRows[0]) || (aRows[0] < dRows[0] && avg(since) < avg(until) && dRows.length >= aRows.length * 0.6);
    }

    const txns = [];
    let date = below ? null : (opts.carryDate || null);
    let cur = null; let curRow = -1; let titleH = 0;
    info.forEach((x, ri) => {
      let { row, text, figs, dm } = x;
      if (x.kind === 'skip') return;
      if (x.kind === 'date') {
        if (below) { const t = [...txns].reverse().find((q) => !q.date); if (t) t.date = dm.iso; return; }
        date = dm.iso;
        for (const t of txns) if (!t.date) { t.date = date; t.dateCheck = true; }
        cur = null; return;
      }
      let rowDate = null;
      if (dm && figs.length) {
        rowDate = dm.iso;
        const dw = new Set(dm.text.split(/\s+/));
        row = { ...row, words: row.words.filter((w) => !dw.has(w.text.replace(/,$/, ''))) };
      }
      const used = new Set(figs.flatMap((f) => f.words));
      const leftText = row.words.filter((w) => !used.has(w)).map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
      if (figs.length && SHOT_OPEN.test(leftText)) { cur = null; return; } // opening/closing balance lines aren't spending

      // Work out which figure is the amount and which is the balance.
      let amountFig = null, balFig = null, dirSure = false, colDir = null;
      if (cols) {
        for (const f of figs) {
          const cx = (f.words[0].bbox.x0 + f.words[0].bbox.x1) / 2;
          const d = { out: Math.abs(cx - cols.out), in: Math.abs(cx - cols.in), bal: cols.bal != null ? Math.abs(cx - cols.bal) : Infinity };
          const k = d.out <= d.in && d.out <= d.bal ? 'out' : d.in <= d.bal ? 'in' : 'bal';
          if (k === 'bal') balFig = balFig || f; else if (!amountFig) { amountFig = f; colDir = k; }
        }
      }
      if (!amountFig) {
        amountFig = figs.find((f) => f.colour === 'red' || f.colour === 'green') || figs.find((f) => f.sign);
        balFig = balFig || figs.find((f) => f !== amountFig && f.colour === 'grey' && !f.sign);
      }
      // Phone website: the balance sits on the line under the amount.
      if (!amountFig && figs.length === 1 && balFig && cur && cur.balance == null && ri - curRow <= 2) {
        cur.balance = balFig.value;
        if (leftText) cur.details.push(leftText);
        return;
      }
      if (!amountFig && figs.length) { amountFig = figs[0]; balFig = figs.length > 1 ? figs[figs.length - 1] : null; }
      if (amountFig) {
        let dir;
        if (amountFig.colour === 'red') { dir = 'out'; dirSure = true; }
        else if (amountFig.colour === 'green') { dir = 'in'; dirSure = true; }
        else if (/[-–—~]/.test(amountFig.sign)) { dir = 'out'; dirSure = true; }
        else if (amountFig.sign === '+') { dir = 'in'; dirSure = true; }
        else if (colDir) { dir = colDir; dirSure = true; }
        else dir = 'out';
        cur = { date: rowDate || date, title: leftText, details: [], amount: amountFig.value, dir, dirSure, balance: balFig ? balFig.value : null, y: row.y0 };
        curRow = ri; titleH = row.h;
        txns.push(cur);
        return;
      }
      if (!leftText) return;
      // An amount that couldn't be read cleanly: keep the entry, flagged, rather than lose it.
      const blurred = leftText.match(/^(.*?)\s*([+\-–~]?)\s*\b(?:MYR|MVR|RM)\s*([+\-–~]?)\s*([\dOoIl][\dOoIl.,]*)\s*$/);
      if (blurred && blurred[1] && /[A-Za-z]{3}/.test(blurred[1]) && date) {
        const digits = fixDigits(blurred[4]).match(/\d+[.,]\d{2}/);
        const sign = blurred[2] || blurred[3];
        cur = { date: rowDate || date, title: blurred[1], details: [], amount: digits ? parseFloat(digits[0].replace(',', '.')) : 0,
          dir: /[-–~]/.test(sign) ? 'out' : sign === '+' ? 'in' : 'out', dirSure: !!sign, balance: null, y: row.y0, amountCheck: true };
        curRow = ri; titleH = row.h; txns.push(cur); return;
      }
      if (!cur) return;
      if (/MYR|MVR/i.test(leftText)) { cur = null; return; }
      if (!cur.details.length && row.h >= titleH * 0.9 && /^[A-Z &().,'\-/]+$/.test(leftText) &&
          !/^(MYDEBIT|FPX|DUITNOW|FUND)/i.test(leftText)) {
        cur.title = (cur.title + ' ' + leftText).trim();
      } else {
        cur.details.push(leftText);
      }
    });

    // Where balances are shown, they settle any direction we weren't sure about.
    const withBal = txns.filter((t) => t.balance != null);
    if (withBal.length >= 2) {
      const fits = (newer, older, dir) => Math.abs(older.balance + (dir === 'in' ? newer.amount : -newer.amount) - newer.balance) < 0.006;
      let descOk = 0, ascOk = 0;
      for (let i = 0; i + 1 < txns.length; i++) {
        const a = txns[i], b = txns[i + 1]; if (a.balance == null || b.balance == null) continue;
        if (fits(a, b, 'in') || fits(a, b, 'out')) descOk++;
        if (fits(b, a, 'in') || fits(b, a, 'out')) ascOk++;
      }
      const newestFirst = descOk >= ascOk;
      for (let i = 0; i < txns.length; i++) {
        const t = txns[i]; if (t.dirSure || t.balance == null) continue;
        const older = newestFirst ? txns[i + 1] : txns[i - 1];
        if (older && older.balance != null) { if (fits(t, older, 'in')) t.dir = 'in'; else if (fits(t, older, 'out')) t.dir = 'out'; }
      }
    }
    const lastDate = below ? (txns.length ? txns[txns.length - 1].date || opts.carryDate : opts.carryDate) : date;
    const out = txns
      .map((t) => (t.date ? t : { ...t, date: opts.carryDate || null, dateCheck: true }))
      .filter((t) => (t.title || t.details.length) && t.date)
      .map((t) => ({
        date: t.date,
        desc: tidy(t.title) || tidy(t.details[0]) || 'Unknown',
        detail: t.details.map(tidy).filter(Boolean).join(' · '),
        amount: round2(t.amount),
        dir: t.dir,
        balance: t.balance == null ? null : round2(t.balance),
        dateCheck: !!t.dateCheck,
        amountCheck: !!t.amountCheck,
        y: t.y,
      }));
    return { txns: out, lastDate };
  }
  function parseScreenshot(ocr, opts) { return parseScreenshotEx(ocr, opts).txns; }

  // Check a run of entries (newest first, as the bank lists them) against their balances.
  // Returns the indexes whose balance doesn't follow from the next older one.
  function balanceBreaks(list) {
    const bad = [];
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1];
      if (a.balance == null || b.balance == null) continue;
      const expect = b.balance + (a.dir === 'in' ? a.amount : -a.amount);
      if (Math.abs(expect - a.balance) > 0.005) bad.push(i);
    }
    return bad;
  }

  /* ---------------- PDF statement parsing ---------------- */

  // rows: [{page, y, items:[{x, str}]}] already merged per visual line, top to bottom.
  const PDF_SKIP = /^(Member of PIDM|All information and balances|date\. Kindly|Segala maklumat|dalam tempoh|terlebih guna|Account Statement|Page No|Statement Period|RHB Bank Berhad|Tarikh\b|Date\b)/i;
  const CODE_NAMES = [
    [/^DEBITCARD TXN/i, 'Debit card purchase'],
    [/PAYROLL/i, 'Salary'],
    [/^ATM|CASH WDL|CASH WITHDRAWAL/i, 'Cash withdrawal'],
    [/INWARD IBG/i, 'Incoming transfer'],
    [/LOAN/i, 'Loan payment'],
    [/PROFIT|INTEREST|HIBAH/i, 'Interest / profit'],
  ];
  const DETAIL_NOISE = /^(QR P2P Payment|Outward ACH|QR POS Payment)$/i;

  function rowText(r) { return r.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim(); }

  function parseStatement(rows) {
    let period = null;
    for (const r of rows.slice(0, 40)) {
      const m = rowText(r).match(/(\d{2})\s+([A-Za-z]{3})\s+(\d{2,4})\s*[–\-]\s*(\d{2})\s+([A-Za-z]{3})\s+(\d{2,4})/);
      if (m) {
        const y = (s) => (s.length === 2 ? 2000 + +s : +s);
        period = { from: iso(y(m[3]), monthIndex(m[2]) + 1, +m[1]), to: iso(y(m[6]), monthIndex(m[5]) + 1, +m[4]) };
        break;
      }
    }
    const fromY = period ? +period.from.slice(0, 4) : new Date().getFullYear();
    const fromM = period ? +period.from.slice(5, 7) : 1;
    const toY = period ? +period.to.slice(0, 4) : fromY;

    // Column positions from a header row, if any (used only when balance maths can't decide).
    let creditX = null, debitX = null;
    for (const r of rows) {
      const k = r.items.find((i) => /^(Kredit|Credit)$/i.test(i.str.trim()));
      const d = r.items.find((i) => /^Debit$/i.test(i.str.trim()));
      if (k && d) { creditX = k.x; debitX = d.x; break; }
    }

    const txns = [];
    let cur = null;
    let prevBal = null;
    let opening = null, closing = null;
    let ended = false;
    for (const r of rows) {
      const text = rowText(r);
      if (!text) continue;
      if (/Total Count/i.test(text)) { ended = true; cur = null; continue; }
      if (ended) continue;
      const bf = text.match(/^(\d{2})\s+([A-Za-z]{3})\s+B\/F BALANCE\s+([\d,]+\.\d{2}-?)/i);
      if (bf) { prevBal = toNumber(bf[3]); opening = prevBal; cur = null; continue; }
      const cf = text.match(/C\/F BALANCE\s+([\d,]+\.\d{2}-?)/i);
      if (cf) { closing = toNumber(cf[1]); cur = null; continue; }
      if (PDF_SKIP.test(text)) { cur = null; continue; }

      const m = text.match(/^(\d{2})\s+([A-Za-z]{3})\s+(.*)$/);
      const mi = m ? monthIndex(m[2]) : -1;
      const nums = r.items.filter((i) => /^-?[\d,]+\.\d{2}-?$/.test(i.str.trim()));
      if (m && mi >= 0 && nums.length >= 1) {
        const year = (mi + 1) < fromM ? toY : fromY;
        let amountItem, balItem;
        if (nums.length >= 2) { amountItem = nums[nums.length - 2]; balItem = nums[nums.length - 1]; }
        else { amountItem = nums[0]; balItem = null; }
        const amount = toNumber(amountItem.str);
        const balance = balItem ? toNumber(balItem.str) : null;
        let rest = r.items.filter((i) => !nums.includes(i)).map((i) => i.str.trim()).filter(Boolean).join(' ')
          .replace(/\s+/g, ' ').replace(/^\d{2}\s+[A-Za-z]{3}\s*/, '').trim();
        const serialM = rest.match(/\s(\d{3})$/);
        const serial = serialM ? serialM[1] : '';
        if (serialM) rest = rest.slice(0, -4).trim();
        let dir = null;
        if (prevBal != null && balance != null) {
          if (Math.abs(prevBal - amount - balance) < 0.006) dir = 'out';
          else if (Math.abs(prevBal + amount - balance) < 0.006) dir = 'in';
        }
        if (!dir && creditX != null && debitX != null) {
          dir = Math.abs(amountItem.x - creditX) < Math.abs(amountItem.x - debitX) ? 'in' : 'out';
        }
        if (!dir) dir = /\bCR$/i.test(rest) ? 'in' : 'out';
        if (prevBal == null && balance != null) opening = round2(dir === 'out' ? balance + amount : balance - amount);
        if (balance != null) prevBal = balance;
        cur = { date: iso(year, mi + 1, +m[1]), code: rest, serial, amount: round2(amount), dir, balance, lines: [] };
        txns.push(cur);
        continue;
      }
      if (cur) cur.lines.push(text);
    }

    const out = txns.map((t) => {
      const lines = t.lines.filter((l) => !DETAIL_NOISE.test(l));
      // Payee: first line with letters that isn't a bare reference code.
      const isRef = (l) => !/\s/.test(l) && /\d/.test(l);
      const payee = lines.find((l) => /[A-Za-z]{2}/.test(l) && !isRef(l) && !/^\d/.test(l));
      const notes = lines.filter((l) => l !== payee && !isRef(l) && /[A-Za-z]/.test(l) && !/^\d/.test(l));
      let desc = payee;
      if (payee && /PAYROLL/i.test(t.code)) desc = 'Salary · ' + payee;
      else if (!desc) {
        const hit = CODE_NAMES.find(([re]) => re.test(t.code));
        desc = hit ? hit[1] : t.code;
      }
      // Fix names the statement split across the code line (e.g. "XYZ INST TFR DR AB" / "C COMPANY NAME").
      const codeTail = t.code.match(/\b(?:DR|CR)\s+(.+)$/);
      if (codeTail && desc === payee && payee && !/PAYROLL/i.test(t.code)) desc = codeTail[1] + ' ' + payee;
      const unique = [...new Set(notes.filter((n) => n !== desc && !desc.endsWith(n)))];
      return {
        date: t.date,
        desc: tidy(desc),
        detail: [t.code.replace(/\s+(?:DR|CR)\s+.+$/, (s) => s.match(/\s+(?:DR|CR)/)[0]), ...unique].map(tidy).filter(Boolean).join(' · '),
        amount: t.amount,
        dir: t.dir,
        balance: t.balance == null ? null : round2(t.balance),
        serial: t.serial,
      };
    });
    return { txns: out, period, opening, closing };
  }

  /* ---------------- General statement reader (any bank) ---------------- */
  const MONEY_G = /(-?\(?)\s*(?:RM|MYR)?\s*([+\-]?)\s*(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?![\d.])\)?\s*([+\-](?![\d]))?\s*(CR|DR|Cr|Dr)?\b/g;
  const LEAD_DATE = new RegExp('^\\s*(?:' + [
    '(\\d{1,2})[/\\-.](\\d{1,2})(?:[/\\-.](\\d{2,4}))?',           // 01/02/26, 01-02-2026, 15/06
    '(\\d{1,2})\\s+([A-Za-z]{3,9})\\.?(?:,?\\s+(\\d{2,4}))?',      // 2 Sep, 01 Sep 26, 1 Sep 2026
  ].join('|') + ')(?=\\s|$)');
  const OPENING = /(BEGINNING|OPENING|BEGIN)\s+BALANCE|BALANCE\s+B\/?F|B\/F\s+BALANCE|BROUGHT\s+FORWARD|BAKI\s+(MULA|AWAL|BAWA|DIBAWA)|PREVIOUS\s+(STATEMENT\s+)?BALANCE/i;
  const CLOSING = /(CLOSING|ENDING)\s+BALANCE|C\/F\s+BALANCE|BALANCE\s+C\/?F|CARRIED\s+FORWARD|BAKI\s+(AKHIR|PENUTUP)|TOTAL\s+COUNT|^\s*(TOTAL|JUMLAH)\b/i;
  const NOISE = /PIDM|Page\s+\d|MUKA\s*\/|^\s*Muka|Member of|Reg\.?\s*No|Berhad\s*\(|Statement\s+(Date|Period)|TARIKH PENYATA|Account\s+(No|Number|Summary|Holder|Name)|Nombor Akaun|^\s*(Date|Tarikh|ENTRY DATE|TARIKH MASUK)\b|Description|BUTIR URUSNIAGA|e-?Statement|^\s*Transactions\s*$|Perhatian|Perhation|^\s*\(?\d\)?\s*(Semua|Sila|All items|Please)|All items and balances|Please notify|Sila beritahu/i;
  const TIME_ONLY = /^\s*\d{1,2}:\d{2}(\s*[AP]M)?\s*$/i;
  const GENERIC_CODE = /TFR|TRF|TRANSFER|IBG|GIRO|DUITNOW|DNOW|FPX|PAYMENT\s+(FR|TO)|SALE DEBIT|DEBIT CARD|POS\b|INST|IBK|MBK|CMS|JOMPAY|^\s*(To|From)\s*$|FUND/i;
  const FILLER = /^(DUITNOW( QR| TRANSFER)?|QR (P2P )?PAYMENT|MBB CT-?|Interbank GIRO|Fund transfer|Transfer|Money movement|GX Account|QR payment|Duitnow - .*|number|SALE DEBIT|Outward ACH|Ref\.? ID:.*)$/i;

  function moneyIn(text) {
    const out = []; let m; MONEY_G.lastIndex = 0;
    while ((m = MONEY_G.exec(text))) {
      const neg = /-|\(/.test(m[1]) || m[2] === '-' || m[4] === '-' || /^dr$/i.test(m[5] || '');
      const pos = m[2] === '+' || m[4] === '+' || /^cr$/i.test(m[5] || '');
      const lead = m[0].match(/^\s*/)[0].length;
      out.push({ value: parseFloat(m[3].replace(/,/g, '')), sign: neg ? '-' : pos ? '+' : '', index: m.index + lead, len: m[0].length - lead });
    }
    return out;
  }
  function leadDate(text, yearHint) {
    const m = text.match(LEAD_DATE); if (!m) return null;
    let d, mo, y;
    if (m[1]) { d = +m[1]; mo = +m[2]; y = m[3]; }
    else { d = +m[4]; mo = monthIndex(m[5]) + 1; y = m[6]; if (!mo) return null; }
    if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
    if (y) { y = +y; if (y < 100) y += 2000; }
    return { d, mo, y: y || null, len: m[0].length };
  }

  // rows: [{page, y, items:[{x, str}]}]
  function parseStatementGeneric(rows) {
    const texts = rows.map((r) => ({ r, t: rowText(r) }));
    // Year: from the latest full date anywhere in the document (headers or rows).
    let ref = null;
    for (const { t } of texts) {
      const all = t.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b|\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/g) || [];
      for (const s of all) {
        let y, mo, d = 28; let m;
        if ((m = s.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
        else if ((m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/))) { d = +m[1]; mo = monthIndex(m[2]) + 1; y = +m[3]; }
        else if ((m = s.match(/([A-Za-z]+)\s+(\d{4})/))) { mo = monthIndex(m[1]) + 1; y = +m[2]; }
        if (!mo || mo > 12) continue; if (y < 100) y += 2000; if (y < 2000 || y > 2100) continue;
        const v = iso(y, mo, Math.min(d, 28));
        if (!ref || v > ref) ref = v;
      }
    }
    const refY = ref ? +ref.slice(0, 4) : new Date().getFullYear();
    const refM = ref ? +ref.slice(5, 7) : 12;

    // Debit / credit / balance column positions from a header row.
    let colOut = null, colIn = null, colBal = null;
    for (const { r } of texts) {
      const find = (re) => { const it = r.items.find((i) => re.test(i.str)); return it ? it.x + (it.w || 0) : null; }; // right edges: figures line up on the right
      const o = find(/^\s*(Debit|Withdrawals?|Pengeluaran|Keluar|Money out)\b/i), n = find(/^\s*(Credit|Kredit|Deposits?|Simpanan|Masuk|Money in)\b/i);
      if (o != null && n != null) { colOut = o; colIn = n; colBal = find(/^\s*(Balance|Baki)\b/i); break; }
    }

    const txns = []; let cur = null; let pending = null; let prevBal = null; let opening = null, closing = null; let started = false;
    const close = () => { cur = null; };
    for (const { r, t } of texts) {
      const text = t.trim(); if (!text) continue;
      const money = moneyIn(text);
      if (OPENING.test(text)) { if (money.length) { prevBal = money[money.length - 1].value; if (opening == null) opening = prevBal; else txns.push({ marker: prevBal }); } close(); pending = null; started = true; continue; }
      if (CLOSING.test(text)) { if (/BALANCE|BAKI/i.test(text) && money.length) closing = money[money.length - 1].value; close(); pending = null; continue; }
      if (NOISE.test(text) && !leadDate(text)) { close(); continue; }
      const ld = leadDate(text);
      if (ld) {
        let rest = text.slice(ld.len).trim();
        const ld2 = leadDate(rest); if (ld2) rest = rest.slice(ld2.len).trim(); // card statements: post date + transaction date
        let year = ld.y || (ld.mo > refM ? refY - 1 : refY);
        const date = iso(year, ld.mo, ld.d);
        const restMoney = moneyIn(rest);
        if (!restMoney.length) { // date on its own line: details and amount follow on later lines
          pending = { date, lines: rest && !TIME_ONLY.test(rest) ? [rest] : [] }; close(); started = true; continue;
        }
        pending = null;
        const desc = rest.slice(0, restMoney[0].index).replace(/\s+\d{3}\s*$/, '').trim();
        const serial = (rest.slice(0, restMoney[0].index).match(/\s(\d{3})\s*$/) || [])[1] || '';
        cur = makeTxn(date, desc, [], restMoney, r, rest);
        cur.serial = serial;
        txns.push(cur); started = true; continue;
      }
      if (pending) {
        if (money.length && !/[A-Za-z]{4,}/.test(text.slice(0, money[0].index))) {
          // the amount line that finishes an entry (e.g. "+100.00 110.00")
          const desc = pending.lines.filter((l) => !TIME_ONLY.test(l))[0] || '';
          cur = makeTxn(pending.date, desc, pending.lines.slice(1), money, r, text);
          txns.push(cur); pending = null; continue;
        }
        if (money.length) { // one-line entry like "Interest earned +0.01 118.71"
          cur = makeTxn(pending.date, text.slice(0, money[0].index).trim(), [], money, r, text);
          txns.push(cur); pending = null; continue;
        }
        if (!TIME_ONLY.test(text) && pending.lines.length < 8) pending.lines.push(text);
        continue;
      }
      if (cur && !money.length && cur.lines.length < 6 && started) cur.lines.push(text);
    }

    function makeTxn(date, desc, lines, money, r, text) {
      let amount, balance = null;
      if (money.length >= 2) { amount = money[money.length - 2]; balance = money[money.length - 1]; }
      else amount = money[0];
      // Which column is the amount in?
      let colDir = null;
      if (colOut != null && colIn != null) {
        const xOf = (m) => { // approximate x from the item holding this text
          let acc = 0; for (const it of r.items) { const s = it.str.trim(); if (!s) continue; const at = text.indexOf(s, acc); if (at >= 0 && at <= m.index && m.index < at + s.length) return it.x + (it.w || 0); if (at >= 0) acc = at; }
          return null; };
        const x = xOf(amount);
        if (x != null) colDir = Math.abs(x - colOut) < Math.abs(x - colIn) ? 'out' : 'in';
      }
      return { date, code: desc, lines: [...lines], amount: amount.value, sign: amount.sign, colDir, balance: balance ? (balance.sign === '-' ? -balance.value : balance.value) : null };
    }

    // Decide direction: balance maths first, then signs, then columns, then words.
    let bal = opening;
    for (const t of txns) {
      if (t.marker != null) { bal = t.marker; continue; } // another account's opening balance in the same statement
      let dir = null;
      if (bal != null && t.balance != null) {
        if (Math.abs(bal - t.amount - t.balance) < 0.006) dir = 'out';
        else if (Math.abs(bal + t.amount - t.balance) < 0.006) dir = 'in';
      }
      if (!dir && t.sign) dir = t.sign === '-' ? 'out' : 'in';
      if (!dir && t.colDir) dir = t.colDir;
      if (!dir) dir = /\b(CR|CREDIT|DEPOSIT|RECEIVE|RECEIVED|INWARD|SALARY|REFUND|INTEREST|PROFIT|DIVIDEND|FROM|IN)\b/i.test(t.code) && !/\bDR\b/i.test(t.code) ? 'in' : 'out';
      t.dir = dir;
      if (t.balance != null) bal = t.balance;
      else if (bal != null) bal = bal + (dir === 'in' ? t.amount : -t.amount);
    }
    if (opening == null && txns.length && txns[0].balance != null) opening = round2(txns[0].balance + (txns[0].dir === 'out' ? txns[0].amount : -txns[0].amount));

    const out = txns.filter((t) => t.marker == null).map((t, i) => {
      const lines = t.lines.map((l) => l.replace(/\s*\*+\s*$/, '').trim()).filter((l) => l && !TIME_ONLY.test(l));
      const isRef = (l) => !/\s/.test(l) && /\d/.test(l) && !/^[A-Za-z]+$/.test(l);
      const meaningful = lines.filter((l) => /[A-Za-z]{2}/.test(l) && !isRef(l) && !FILLER.test(l) && !/^(Ref|QR|INV|D\d)/.test(l));
      let desc = t.code.replace(/\s+/g, ' ').trim();
      let notes = meaningful;
      if ((!desc || GENERIC_CODE.test(desc)) && meaningful.length) { desc = meaningful[0]; notes = meaningful.slice(1); }
      if (!desc) desc = 'Unknown';
      desc = desc.replace(/^(To|From)\s+/, (m) => m); // keep "To X" / "From X"
      const code = t.code && t.code !== desc ? [t.code] : [];
      return { date: t.date, desc: tidy(desc), detail: [...code, ...notes.filter((n) => n !== desc)].map(tidy).filter(Boolean).join(' · '),
        amount: round2(t.amount), dir: t.dir, balance: t.balance == null ? null : round2(t.balance), serial: t.serial || '' };
    });
    const dates = out.map((t) => t.date).sort();
    return { txns: out, period: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null, opening, closing };
  }

  /* ---------------- Layouts you teach the app ---------------- */
  // A layout says where things are, as fractions of the page width (0 = left edge, 1 = right edge):
  // { bands: { date, desc, amount, out, in, bal: [from, to] }, top, bottom, dateMode, moneyIn }
  function refDateFromTexts(texts) {
    let ref = null;
    for (const t of texts) {
      const all = t.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b|\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})\b|\b([A-Za-z]{3,9})\s+(\d{4})\b/g) || [];
      for (const s of all) {
        let y, mo, d = 28; let m;
        if ((m = s.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
        else if ((m = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/))) { d = +m[1]; mo = monthIndex(m[2]) + 1; y = +m[3]; }
        else if ((m = s.match(/([A-Za-z]{3,9})\s+(\d{4})/))) { mo = monthIndex(m[1]) + 1; y = +m[2]; }
        if (!mo || mo > 12 || d > 31) continue; if (y < 100) y += 2000; if (y < 2000 || y > 2100) continue;
        const v = iso(y, mo, Math.min(d, 28)); if (!ref || v > ref) ref = v;
      }
    }
    return ref;
  }
  function parseAnyDate(text, ref, today) {
    if (!text) return null;
    if (today && /\bToday\b|\bHari ini\b/i.test(text)) return today;
    if (today && /\bYesterday\b|\bSemalam\b/i.test(text)) { const [y, m, d] = today.split('-').map(Number); const t = new Date(y, m - 1, d - 1); return iso(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
    const full = findDate(text); if (full) return full.iso;
    const refY = ref ? +ref.slice(0, 4) : (today ? +today.slice(0, 4) : new Date().getFullYear());
    const refM = ref ? +ref.slice(5, 7) : (today ? +today.slice(5, 7) : 12);
    let m = text.match(/\b(\d{1,2})[/\-.](\d{1,2})\b(?![/\-.]\d)/);
    if (m && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12) return iso(+m[2] > refM ? refY - 1 : refY, +m[2], +m[1]);
    m = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\b/);
    if (m) { const mo = monthIndex(m[2]) + 1; if (mo && +m[1] <= 31) return iso(mo > refM ? refY - 1 : refY, mo, +m[1]); }
    return null;
  }
  const MONEY_WORD = /^[(\-+]?(RM|MYR)?[-+]?\d{1,3}(,\d{3})*[.,]\d{2}[-+]?\)?$|^[(\-+]?(RM|MYR)?[-+]?\d+[.,]\d{2}[-+]?\)?$/i;

  // doc: { pages: [{ width, height, words: [{ text, bbox:{x0,y0,x1,y1}, colour? }] }] }
  function parseWithProfile(doc, prof, opts = {}) {
    const B = (prof && prof.bands) || {};
    const has = (k) => Array.isArray(B[k]);
    const mode = prof.dateMode && prof.dateMode !== 'auto' ? prof.dateMode : (has('date') ? 'column' : 'heading');
    const ref = refDateFromTexts(doc.pages.map((p) => p.words.map((w) => w.text).join(' ')));
    const txns = []; let cur = null; let pre = []; let date = opts.carryDate || null;
    const leftEdge = Math.min(...['amount', 'out', 'in', 'bal'].filter(has).map((k) => B[k][0]), 1);
    for (const page of doc.pages) {
      const top = (prof.top || 0) * page.height, bot = page.height * (1 - (prof.bottom || 0));
      const words = page.words.filter((w) => { const cy = (w.bbox.y0 + w.bbox.y1) / 2; return cy >= top && cy <= bot && w.text && w.text.trim(); });
      const cx = (w) => ((w.bbox.x0 + w.bbox.x1) / 2) / page.width;
      for (const row of groupRows(words)) {
        const text = row.text.trim(); if (!text) continue;
        const inB = (k) => (has(k) ? row.words.filter((w) => cx(w) >= B[k][0] && cx(w) <= B[k][1]) : []);
        const txt = (ws) => ws.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
        const money = (k) => {
          const ws = inB(k); if (!ws.length) return null;
          const m = moneyIn(fixDigits(txt(ws).replace(/\b(MYR|RM)\b/gi, ' '))); if (!m.length) return null;
          const f = m[m.length - 1]; const cw = ws.find((w) => /\d/.test(w.text));
          return { ...f, colour: cw && cw.colour };
        };
        if (OPENING.test(text) || CLOSING.test(text) || SHOT_OPEN.test(text)) { cur = null; pre = []; continue; }
        if (moneyIn(text.replace(/\b(MYR|RM)\b/gi, ' ')).length >= 4) { cur = null; pre = []; continue; } // a totals line
        const amt = money('amount'), out = money('out'), inn = money('in'), bal = money('bal');
        const descWords = has('desc') ? inB('desc') : row.words.filter((w) => cx(w) < leftEdge && !(has('date') && cx(w) >= B.date[0] && cx(w) <= B.date[1]));
        const descText = txt(descWords);
        if (!(amt || out || inn)) {
          const dt = parseAnyDate(has('date') && mode === 'column' ? txt(inB('date')) : text, ref, opts.today);
          const onlyDate = dt && text.replace(/[\d/\-.,:]|\b(AM|PM|Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b/gi, '').replace(/\b[A-Za-z]{3,9}\b/, '').trim().length < 6;
          if (dt && onlyDate && mode !== 'column') {
            if (mode === 'below') { const t = [...txns].reverse().find((q) => !q.date); if (t) t.date = dt; }
            else { date = dt; cur = null; pre = []; }
            continue;
          }
          if (TIME_ONLY.test(descText)) continue;
          if (cur) { if (descText && cur.details.length < 6) cur.details.push(descText); }
          else if (descText && pre.length < 6) pre.push(descText);
          if (mode === 'below' && dt && cur && !cur.date) cur.date = dt;
          continue;
        }
        let value, dir = 'out', sure = false;
        if (out || inn) { value = (out || inn).value; dir = out ? 'out' : 'in'; sure = true; }
        else {
          value = amt.value;
          const mi = prof.moneyIn || 'auto';
          if ((mi === 'sign' || mi === 'crdr' || mi === 'auto') && amt.sign) { dir = amt.sign === '-' ? 'out' : 'in'; sure = true; }
          else if ((mi === 'colour' || mi === 'auto') && (amt.colour === 'red' || amt.colour === 'green')) { dir = amt.colour === 'red' ? 'out' : 'in'; sure = true; }
          else if (mi === 'crdr') { dir = 'out'; sure = true; } // no CR means money out
        }
        let d = null;
        if (mode === 'column') d = parseAnyDate(txt(inB('date')), ref, opts.today) || date;
        else if (mode === 'heading') d = parseAnyDate(row.words.slice(0, 3).map((w) => w.text).join(' ').match(/^\d{1,2}[\s/\-.]/) ? row.words.slice(0, 3).map((w) => w.text).join(' ') : '', ref, opts.today) || date;
        const title = descText || pre[0] || '';
        cur = { date: d, title, details: descText ? pre.slice() : pre.slice(1), amount: value, dir, dirSure: sure,
          balance: bal ? (bal.sign === '-' ? -bal.value : bal.value) : null, y: row.y0 };
        if (mode === 'column' && d) date = d;
        pre = [];
        txns.push(cur);
      }
    }
    settleDirections(txns);
    const out = txns
      .map((t) => (t.date ? t : { ...t, date: opts.carryDate || date, dateCheck: true }))
      .filter((t) => t.date && t.amount > 0)
      .map((t) => ({ date: t.date, desc: tidy(t.title) || tidy(t.details[0]) || 'Unknown', detail: t.details.map(tidy).filter(Boolean).join(' · '),
        amount: round2(t.amount), dir: t.dir, balance: t.balance == null ? null : round2(t.balance), dateCheck: !!t.dateCheck, y: t.y }));
    return { txns: out, lastDate: out.length ? (mode === 'below' ? out[out.length - 1].date : date || out[out.length - 1].date) : (date || opts.carryDate || null) };
  }

  // Balances settle the direction of any entry we weren't sure about (works for newest-first or oldest-first lists).
  function settleDirections(txns) {
    const fits = (newer, older, dir) => Math.abs(older.balance + (dir === 'in' ? newer.amount : -newer.amount) - newer.balance) < 0.006;
    let descOk = 0, ascOk = 0;
    for (let i = 0; i + 1 < txns.length; i++) {
      const a = txns[i], b = txns[i + 1]; if (a.balance == null || b.balance == null) continue;
      if (fits(a, b, 'in') || fits(a, b, 'out')) descOk++;
      if (fits(b, a, 'in') || fits(b, a, 'out')) ascOk++;
    }
    if (!descOk && !ascOk) return;
    const newestFirst = descOk >= ascOk;
    for (let i = 0; i < txns.length; i++) {
      const t = txns[i]; if (t.dirSure || t.balance == null) continue;
      const older = newestFirst ? txns[i + 1] : txns[i - 1];
      if (older && older.balance != null) { if (fits(t, older, 'in')) t.dir = 'in'; else if (fits(t, older, 'out')) t.dir = 'out'; }
    }
  }

  // How good a reading looks: more entries, balances that follow on, and dates found.
  function scoreReading(txns) {
    if (!txns || !txns.length) return -1;
    let ok = 0;
    for (let i = 0; i + 1 < txns.length; i++) {
      const a = txns[i], b = txns[i + 1]; if (a.balance == null || b.balance == null) continue;
      const e = (t) => (t.dir === 'in' ? t.amount : -t.amount);
      if (Math.abs(b.balance + e(a) - a.balance) < 0.006 || Math.abs(a.balance + e(b) - b.balance) < 0.006) ok++;
    }
    return txns.length + ok * 2 - txns.filter((t) => t.dateCheck).length * 2 - txns.filter((t) => !t.desc || t.desc === 'Unknown').length;
  }

  // Suggested starting areas for a sample, from where money, dates and column headings sit on the page.
  function suggestProfile(doc, kind) {
    const r = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
    const isMoney = (t) => MONEY_WORD.test(fixDigits(t.replace(/^[(\-+]?(RM|MYR)/i, '')));
    let hdr = null; const amt = [], bal = [], dates = [], allMoney = []; let left = 1; let firstRowY = null, pageH = 1;
    for (const page of doc.pages) {
      const rows = groupRows(page.words.filter((w) => w.text && w.text.trim()));
      for (const row of rows) {
        const ws = row.words; const fx = (w) => w.bbox.x0 / page.width, cx = (w) => (w.bbox.x0 + w.bbox.x1) / 2 / page.width;
        if (!hdr) {
          const o = ws.find((w) => /^(Debit|Withdrawals?|Pengeluaran|Keluar)$/i.test(w.text)), n = ws.find((w) => /^(Credit|Kredit|Deposits?|Simpanan|Masuk)$/i.test(w.text));
          if (o && n && !ws.some((w) => isMoney(w.text))) { const b = ws.find((w) => /^(Balance|Baki)$/i.test(w.text)); hdr = { out: cx(o), in: cx(n), bal: b ? cx(b) : null, y: row.y1 / page.height }; continue; }
        }
        const money = ws.map((w, i) => ({ w, i })).filter(({ w }) => isMoney(w.text) && fx(w) > 0.25);
        if (!money.length || money.length > 3) continue; // rows with many figures are totals
        if (firstRowY == null) { firstRowY = row.y0; pageH = page.height; }
        // include a "-", "MYR" or "RM" written just before the figure
        const span = ({ w, i }) => { let x0 = fx(w); for (let j = i - 1; j >= Math.max(0, i - 2); j--) { const t = ws[j].text; if (/^([+\-–~]|MYR|RM|[+\-]MYR|[+\-]RM)$/i.test(t) && x0 - fx(ws[j]) < 0.1) x0 = fx(ws[j]); else break; } return { x0, x1: w.bbox.x1 / page.width }; };
        if (money.length >= 2) { amt.push(span(money[money.length - 2])); bal.push(span(money[money.length - 1])); } else amt.push(span(money[0]));
        const d = ws[0];
        if (d && /^\d{1,2}[/\-.]\d{1,2}([/\-.]\d{2,4})?$/.test(d.text)) dates.push({ x0: fx(d), x1: d.bbox.x1 / page.width });
        else if (d && /^\d{1,2}$/.test(d.text) && ws[1] && monthIndex(ws[1].text) >= 0) {
          const last = ws[2] && /^\d{2,4}$/.test(ws[2].text) ? ws[2] : ws[1];
          dates.push({ x0: fx(d), x1: last.bbox.x1 / page.width });
        }
        allMoney.push(...money.map((m) => span(m)));
        for (const w of ws) if (/[A-Za-z]{2}/.test(w.text) && !isMoney(w.text)) left = Math.min(left, fx(w));
      }
    }
    const bands = {};
    const ext = (arr) => [Math.min(...arr.map((p) => p.x0)) - 0.015, Math.max(...arr.map((p) => p.x1)) + 0.015];
    // Group the figures into columns by where they sit.
    const clusters = [];
    for (const m of [...allMoney].sort((a, b) => a.x1 - b.x1)) {
      const c = clusters[clusters.length - 1];
      if (c && m.x1 - c.x1 < 0.045) { c.x0 = Math.min(c.x0, m.x0); c.x1 = Math.max(c.x1, m.x1); c.n++; } else clusters.push({ x0: m.x0, x1: m.x1, n: 1 });
    }
    const bigCols = clusters.filter((c) => c.n >= 3);
    if (hdr && hdr.in != null && hdr.out != null && bigCols.length >= 3) {
      // Debit / credit / balance columns: label the figure columns in order, edges halfway between them.
      const order = [['out', hdr.out], ['in', hdr.in], ['bal', hdr.bal != null ? hdr.bal : 2]].sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      const cs = bigCols.slice(-3);
      cs.forEach((c, i) => {
        const lo = i ? (cs[i - 1].x1 + c.x0) / 2 : c.x0 - 0.04; const hi = i < 2 ? (c.x1 + cs[i + 1].x0) / 2 : Math.min(1, c.x1 + 0.03);
        bands[order[i]] = [r(lo), r(hi)];
      });
    } else if (hdr && hdr.in != null && hdr.out != null && bigCols.length < 2) {
      const cols = [['out', hdr.out], ['in', hdr.in], ...(hdr.bal != null ? [['bal', hdr.bal]] : [])].sort((a, b) => a[1] - b[1]);
      cols.forEach(([k, c], i) => {
        const lo = i ? (cols[i - 1][1] + c) / 2 : c - Math.max(0.06, (cols[1][1] - c) / 2) - 0.03;
        const hi = i < cols.length - 1 ? (c + cols[i + 1][1]) / 2 : Math.min(1, c + 0.12);
        bands[k] = [r(lo), r(hi)];
      });
    } else {
      // Only call it a balance column when most entries have a second figure.
      if (amt.length) bands.amount = ext(amt).map(r);
      if (bal.length >= Math.max(2, amt.length * 0.5)) {
        const realAmt = amt.filter((a) => !bal.some((b) => Math.abs(b.x0 - a.x0) < 0.01));
        bands.bal = ext(bal).map(r);
        if (realAmt.length) bands.amount = ext(realAmt).map(r);
        if (bands.amount[1] > bands.bal[0]) bands.amount[1] = r(bands.bal[0] - 0.005);
      }
    }
    const firstMoney = Math.min(...Object.values(bands).map((b) => b[0]), 0.95);
    if (dates.length >= 2) bands.date = ext(dates).map(r);
    const descFrom = bands.date ? bands.date[1] + 0.005 : Math.max(0, left - 0.015);
    bands.desc = [r(descFrom), r(Math.max(descFrom + 0.1, firstMoney - 0.01))];
    const top = hdr ? r(hdr.y + 0.002) : kind === 'pdf' ? 0 : r(Math.max(0, (firstRowY || 0) / pageH - 0.08));
    return { bands, top: Math.min(top, 0.4), bottom: 0, dateMode: bands.date ? 'column' : 'auto', moneyIn: bands.in ? 'columns' : 'auto' };
  }

  // Use the RHB reader when it fits the document, otherwise the general one. Prefer whichever balances.
  function parseStatementAuto(rows) {
    const score = (res) => {
      if (!res.txns.length) return -1;
      const withBal = res.txns.filter((t) => t.balance != null);
      let ok = 0, bal = res.opening;
      for (const t of res.txns) {
        if (bal != null && t.balance != null && Math.abs(bal + (t.dir === 'in' ? t.amount : -t.amount) - t.balance) < 0.006) ok++;
        if (t.balance != null) bal = t.balance; else if (bal != null) bal += t.dir === 'in' ? t.amount : -t.amount;
      }
      return res.txns.length + ok * 2 + withBal.length * 0.1;
    };
    let a = { txns: [] }, b = { txns: [] };
    try { a = parseStatement(rows); } catch (e) { /* not RHB */ }
    try { b = parseStatementGeneric(rows); } catch (e) { /* ignore */ }
    const best = score(a) >= score(b) ? a : b;
    return { ...best, reader: best === a ? 'rhb' : 'general' };
  }

  // Merge pdf.js text items into visual rows. items: [{str, x, y, page}]
  function pdfItemsToRows(items) {
    const byPage = new Map();
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      if (!byPage.has(it.page)) byPage.set(it.page, []);
      byPage.get(it.page).push(it);
    }
    const rows = [];
    for (const [page, list] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
      list.sort((a, b) => b.y - a.y || a.x - b.x); // pdf y goes up
      const pageRows = [];
      for (const it of list) {
        const r = pageRows.find((pr) => Math.abs(pr.y - it.y) < 2.5);
        if (r) r.items.push(it); else pageRows.push({ page, y: it.y, items: [it] });
      }
      pageRows.sort((a, b) => b.y - a.y);
      for (const r of pageRows) r.items.sort((a, b) => a.x - b.x);
      rows.push(...pageRows);
    }
    return rows;
  }

  /* ---------------- Shared helpers ---------------- */

  function tidy(s) {
    return String(s || '').replace(/\s+/g, ' ').replace(/^[\s·|,.-]+|[\s·|,]+$/g, '').trim();
  }
  function round2(n) { return Math.round(n * 100) / 100; }

  function normKey(s) {
    return String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(SDN|BHD|BH|M|THE|OF)\b/g, ' ')
      .replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
  }

  function tokens(s) {
    return new Set(String(s || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 &&
      !['SDN', 'BHD', 'THE', 'AND', 'TRANSFER', 'FUND', 'PAYMENT', 'TRANSACTION', 'DEBIT', 'CARD', 'DUITNOW'].includes(w)));
  }
  function similar(a, b) {
    const A = tokens(a), B = tokens(b);
    for (const w of A) if (B.has(w)) return true;
    return false;
  }
  function dayDiff(a, b) { return Math.abs((Date.parse(a) - Date.parse(b)) / 86400000); }

  /* Duplicate check.
     incoming: [{key, fileKey, date, amount, dir, desc, detail, serial}]
     saved:    [{id, date, amount, dir, desc, detail, serial, sourceKind}]
     Returns map key -> {level:'likely'|'possible', match:{...}} */
  function findDuplicates(incoming, saved) {
    const result = new Map();
    const text = (t) => `${t.desc} ${t.detail || ''}`;
    const score = (a, b) => {
      if (a.dir !== b.dir || Math.abs(a.amount - b.amount) > 0.005) return null;
      const dd = dayDiff(a.date, b.date);
      if (dd > 3) return null;
      const sim = similar(text(a), text(b));
      const sameSerial = a.serial && b.serial && a.serial === b.serial && dd === 0;
      return { s: dd * 2 - (sim ? 3 : 0) - (sameSerial ? 5 : 0), level: dd === 0 || sim ? 'likely' : 'possible', dd, sim };
    };
    // 1) Against saved data. A saved entry can absorb one line from each uploaded file
    //    (two overlapping screenshots can both show the same saved transaction).
    const pairs = [];
    for (const n of incoming) for (const s of saved) {
      const sc = score(n, s);
      if (sc) pairs.push({ n, s, sc });
    }
    pairs.sort((x, y) => x.sc.s - y.sc.s);
    const claimed = new Set();
    for (const p of pairs) {
      const claim = p.s.id + '|' + p.n.fileKey;
      if (result.has(p.n.key) || claimed.has(claim)) continue;
      claimed.add(claim);
      result.set(p.n.key, { level: p.sc.level, where: 'saved', match: p.s });
    }
    // 2) Within this upload: the same line appearing in more than one file.
    const kept = [];
    const batchClaims = new Set();
    for (const n of incoming) {
      if (result.has(n.key)) continue;
      let best = null;
      for (const k of kept) {
        if (k.fileKey === n.fileKey || batchClaims.has(k.key + '|' + n.fileKey)) continue;
        const sc = score(n, k);
        if (!sc || (sc.dd > 0 && !sc.sim)) continue;
        if (!best || sc.s < best.sc.s) best = { k, sc };
      }
      if (best) {
        batchClaims.add(best.k.key + '|' + n.fileKey);
        result.set(n.key, { level: 'likely', where: 'batch', match: best.k });
      } else kept.push(n);
    }
    return result;
  }

  /* ---------------- Transfers between your own accounts ---------------- */
  // Pair a money-out in one account with a money-in of the same amount in another account, a few days apart at most.
  // txns: [{id, accountId, dir, amount, date, desc, detail}] — returns [[outId, inId], ...]
  function pairTransfers(txns) {
    const HINT = /TRANSFER|TRF|TFR|IBG|GIRO|DUITNOW|INSTANT|FUND|OWN|SENDIRI|PINDAH/i;
    const outs = txns.filter((t) => t.dir === 'out'), ins = txns.filter((t) => t.dir === 'in');
    const cands = [];
    for (const a of outs) for (const b of ins) {
      if (!a.accountId || !b.accountId || a.accountId === b.accountId) continue;
      if (Math.abs(a.amount - b.amount) > 0.005) continue;
      const dd = dayDiff(a.date, b.date); if (dd > 3) continue;
      const hint = HINT.test(`${a.desc} ${a.detail || ''}`) || HINT.test(`${b.desc} ${b.detail || ''}`);
      if (dd > 1 && !hint) continue;
      cands.push({ a, b, s: dd * 2 - (hint ? 1 : 0) + (b.date < a.date ? 0.5 : 0) });
    }
    cands.sort((x, y) => x.s - y.s);
    const used = new Set(); const pairs = [];
    for (const c of cands) { if (used.has(c.a.id) || used.has(c.b.id)) continue; used.add(c.a.id); used.add(c.b.id); pairs.push([c.a.id, c.b.id]); }
    return pairs;
  }

  /* ---------------- Categories ---------------- */
  const DEFAULT_CATEGORIES = [
    { id: 'food', name: 'Food & drink', color: '#ff7a45' },
    { id: 'groceries', name: 'Groceries', color: '#22c55e' },
    { id: 'transport', name: 'Car & transport', color: '#3b82f6' },
    { id: 'utilities', name: 'Utilities', color: '#facc15' },
    { id: 'phone', name: 'Phone & internet', color: '#8b5cf6' },
    { id: 'bills', name: 'Online bills', color: '#ec4899' },
    { id: 'loans', name: 'Loans', color: '#6366f1' },
    { id: 'cards', name: 'Credit card payments', color: '#06b6d4' },
    { id: 'education', name: 'School fees', color: '#14b8a6' },
    { id: 'medical', name: 'Medical', color: '#ef4444' },
    { id: 'giving', name: 'Church & giving', color: '#f59e0b' },
    { id: 'transfers', name: 'Transfers', color: '#0ea5e9' },
    { id: 'interbank', name: 'Inter-bank transfers', color: '#0b7a6e' },
    { id: 'cash', name: 'Cash withdrawal', color: '#84cc16' },
    { id: 'shopping', name: 'Shopping', color: '#d946ef' },
    { id: 'income', name: 'Income', color: '#16a34a' },
    { id: 'other', name: 'Other', color: '#94a3b8' },
  ];
  const OLD_COLOURS = { food: '#e8833a', groceries: '#8bbf3f', transport: '#3a8fd9', utilities: '#f2b705', phone: '#8e6bd6', bills: '#c95aa8',
    loans: '#6b7a90', cards: '#0f4a96', education: '#2bb3a3', medical: '#e05252', giving: '#b08850', transfers: '#4f6bed', cash: '#7d8b4a',
    shopping: '#d9667a', income: '#2e9d5b', other: '#9aa3ad' };

  const KEYWORDS = [
    ['income', /PAYROLL|SALARY|GAJI|INWARD IBG|DIVIDEND|PROFIT PAID|INTEREST/],
    ['utilities', /ELECTRIC|ELEKTRIK|ENERGY|TENAGA|WATER|BEKALAN AIR|UTILIT|SEWERAGE/],
    ['phone', /CELCOM|DIGI|MAXIS|UNIFI|TELEKOM|\bTM\b|YES 4G|U ?MOBILE|TUNETALK/],
    ['cards', /CREDIT CARD PAYMENT|CC PAYMENT|CC PAY|TOP ?UP CC/],
    ['loans', /LOAN|PINJAMAN|INSTALMENT|FINANCING|HIRE PURCHASE|CREDIT SERVICE|CREDIT SDN|FINANCE|PTPTN/],
    ['education', /SCHOOL|SEKOLAH|FEES|TUITION|KINDERGARTEN|TADIKA|UNIVERSITY|COLLEGE/],
    ['medical', /MEDICAL|CLINIC|KLINIK|HOSPITAL|PHARMA|FARMASI|DENTAL|GUARDIAN|WATSONS|SPECIALIST/],
    ['giving', /CATHEDRAL|CHURCH|GEREJA|COLLECTION|TITHE|DONATION|PARISH|OFFERING/],
    ['transport', /AUTO|PETRON|PETRONAS|SHELL|CALTEX|\bBHP\b|TAYAR|TYRE|PARKING|PARKIR|TOLL|TOUCH N GO|TNG|CAR WASH|SERVICE CENTRE|GRABCAR/],
    ['groceries', /MART|SUPERMARKET|HYPERMARKET|GIANT|AEON|LOTUS|TESCO|MYDIN|SPAR|99 SPEEDMART|FRESH|GROCER|MINIMARKET|DEPT STORE|DEPARTMENT STORE/],
    ['food', /CAFE|KOPI|RESTORAN|RESTAURANT|CUISINE|FOOD|KITCHEN|BAKERY|MCD|MCDONALD|KFC|PIZZA|SUSHI|BOBA|TEA|COFFEE|STARBUCKS|NASI|MEE|LAKSA|BOSS|BURGER|GRABFOOD|FOODPANDA/],
    ['bills', /FPX|BILL|INSURANCE|TAKAFUL|PRUDENTIAL|GREAT EASTERN|ALLIANZ|ASTRO|NETFLIX|SPOTIFY|APPLE|GOOGLE/],
    ['shopping', /SHOPEE|LAZADA|MALL|STORE|SHOP|MR DIY|IKEA|UNIQLO|DECATHLON/],
    ['cash', /ATM|CASH WITHDRAWAL|CASH WDL/],
    ['transfers', /FUND TRANSFER|FUND TRF|INST TFR|P2P|DUITNOW|TRANSFER|IBG/],
  ];
  function guessCategory(t, rules) {
    const key = normKey(t.desc);
    if (rules && rules[key]) return rules[key];
    const hay = `${t.desc} ${t.detail || ''}`.toUpperCase();
    if (t.dir === 'in') {
      if (/PAYROLL|SALARY|GAJI/.test(hay)) return 'income';
      return 'income';
    }
    for (const [cat, re] of KEYWORDS) {
      if (cat === 'income') continue;
      if (re.test(hay)) return cat;
    }
    if (/DEBIT CARD|MYDEBIT|DEBITCARD/.test(hay)) return 'shopping';
    return 'other';
  }

  const api = { pairTransfers, parseWithProfile, suggestProfile, scoreReading, parseAnyDate, refDateFromTexts, parseStatementGeneric, parseStatementAuto, groupRows, parseScreenshot, parseScreenshotEx, balanceBreaks, parseStatement, pdfItemsToRows, findDuplicates, guessCategory, normKey,
    DEFAULT_CATEGORIES, OLD_COLOURS, monthIndex, findDate, round2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parsers = api;
})(typeof self !== 'undefined' ? self : this);
