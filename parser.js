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
      const raw = w.text.replace(/^[(\[{'"‘’“”]+|[,;:'"’”)\]}]+$|\.$/g, '').replace(/^([+\-–—~]?)(MYR|MVR|RM)/i, '$1');
      const m = fixDigits(raw).match(/^([+\-–—~]?)(\d{1,3}(?:[,.]\d{3})*[.,]\d{2})$/);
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

  function parseScreenshotEx(ocr, opts = {}) {
    const width = ocr.width || Math.max(...ocr.words.map((w) => w.bbox.x1));
    const rows = groupRows(ocr.words);
    const txns = [];
    let date = opts.carryDate || null;
    let cur = null;
    let curRow = -1;
    let titleH = 0;
    rows.forEach((row, ri) => {
      const text = row.text.trim();
      if (!text) return;
      if (UI_NOISE.test(text) || PIDM.test(text) || /^[^\w]*$/.test(text)) return;
      const figs = findFigures(row, width);
      const dm = findDate(text);
      let rowDate = null;
      if (dm && !figs.length) {
        // A date heading.
        date = dm.iso;
        // Entries above the first date heading on a screenshot with no earlier date: borrow this one, flagged.
        for (const t of txns) if (!t.date) { t.date = date; t.dateCheck = true; }
        cur = null; return;
      }
      if (dm && figs.length) {
        // Some banks put the date on the same line as the amount.
        rowDate = dm.iso;
        const dw = new Set(dm.text.split(/\s+/));
        row = { ...row, words: row.words.filter((w) => !dw.has(w.text.replace(/,$/, ''))) };
      }
      const used = new Set(figs.flatMap((f) => f.words));
      const leftText = row.words.filter((w) => !used.has(w)).map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();

      let amountFig = figs.find((f) => f.colour === 'red' || f.colour === 'green') || figs.find((f) => f.sign);
      let balFig = figs.find((f) => f !== amountFig && f.colour === 'grey' && !f.sign);
      // Mobile website: the balance sits on the line under the amount.
      if (!amountFig && figs.length === 1 && balFig && cur && cur.balance == null && ri - curRow <= 2) {
        cur.balance = balFig.value;
        if (leftText) cur.details.push(leftText);
        return;
      }
      // Colour not detected: two figures means amount then balance; one means just the amount.
      if (!amountFig && figs.length) { amountFig = figs[0]; balFig = figs.length > 1 ? figs[figs.length - 1] : null; }
      if (amountFig) {
        let dir;
        if (amountFig.colour === 'red') dir = 'out';
        else if (amountFig.colour === 'green') dir = 'in';
        else if (/[-–—~]/.test(amountFig.sign)) dir = 'out';
        else if (amountFig.sign === '+') dir = 'in';
        else dir = 'out';
        cur = { date: rowDate || date, title: leftText, details: [], amount: amountFig.value, dir, balance: balFig ? balFig.value : null, y: row.y0 };
        curRow = ri; titleH = row.h;
        txns.push(cur);
        return;
      }
      if (!cur || !leftText) return;
      // A row that mentions MYR but whose figure couldn't be read is a cut-off entry: stop here.
      if (/MYR|MVR/i.test(leftText)) { cur = null; return; }
      // A wrapped long title: same text size as the title and nothing else read yet.
      if (!cur.details.length && row.h >= titleH * 0.9 && /^[A-Z &().,'\-/]+$/.test(leftText) &&
          !/^(MYDEBIT|FPX|DUITNOW|FUND)/i.test(leftText)) {
        cur.title = (cur.title + ' ' + leftText).trim();
      } else {
        cur.details.push(leftText);
      }
    });
    const out = txns
      .filter((t) => (t.title || t.details.length) && t.date)
      .map((t) => ({
        date: t.date,
        desc: tidy(t.title) || tidy(t.details[0]) || 'Unknown',
        detail: t.details.map(tidy).filter(Boolean).join(' · '),
        amount: round2(t.amount),
        dir: t.dir,
        balance: t.balance == null ? null : round2(t.balance),
        dateCheck: !!t.dateCheck,
        y: t.y,
      }));
    return { txns: out, lastDate: date };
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

  const api = { groupRows, parseScreenshot, parseScreenshotEx, balanceBreaks, parseStatement, pdfItemsToRows, findDuplicates, guessCategory, normKey,
    DEFAULT_CATEGORIES, OLD_COLOURS, monthIndex, findDate, round2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parsers = api;
})(typeof self !== 'undefined' ? self : this);
