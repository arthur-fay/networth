/**
 * NetWorth+ private API for your NetWorth Google Sheet.
 *
 * A standalone Google Apps Script web app. Every request must carry your secret key.
 * It can only:
 *   - read the NetWorth tabs listed in readAll_()
 *   - add, edit or clear entries in Monthly Spending, columns A:D (Date, Type, Amount, Account)
 * It never touches formulas, other columns or other tabs.
 *
 * Setup (about 5 minutes):
 *   1. Paste your sheet's ID into SHEET_ID below.
 *   2. Run setup() once and allow access. The execution log shows your API key.
 *   3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *   4. In NetWorth+, paste the web app URL and the API key.
 * Run rotateKey() any time to replace the key; every device then needs the new key.
 */

const SHEET_ID = 'PASTE_YOUR_SHEET_ID_HERE';

const LOG_TAB = 'Monthly Spending';
const LOG_FIRST_ROW = 6;
const CALC_TAB = 'Calculations';
const API_VERSION = 1;
const MAX_DONE_IDS = 150;

/* ----------------------------- one-time setup ----------------------------- */

function setup() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('API_KEY');
  if (!key) {
    key = newKey_();
    props.setProperty('API_KEY', key);
  }
  const ss = openSheet_();
  checkLayout_(ss.getSheetByName(LOG_TAB));
  Logger.log('Connected to "' + ss.getName().trim() + '".');
  Logger.log('Your API key (keep it private): ' + key);
}

function rotateKey() {
  const key = newKey_();
  PropertiesService.getScriptProperties().setProperty('API_KEY', key);
  Logger.log('New API key: ' + key + '  Enter it again on each device.');
}

/* --------------------------------- HTTP ---------------------------------- */

function doGet() {
  return json_({ ok: false, error: 'use_post', message: 'Use the app to connect.' });
}

function doPost(e) {
  let res;
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkKey_(body.key);
    if (body.action === 'ping') {
      res = { ok: true, api: API_VERSION, sheet: openSheet_().getName().trim() };
    } else if (body.action === 'data') {
      res = { ok: true, api: API_VERSION, data: readAll_() };
    } else if (body.action === 'ops') {
      res = applyOps_(body.ops);
    } else {
      throw apiError_('bad_request', 'Unknown action.');
    }
  } catch (err) {
    res = { ok: false, error: err.code || 'server_error', message: String((err && err.message) || err) };
    if (err && err.extra) res.extra = err.extra;
  }
  return json_(res);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* --------------------------------- auth ---------------------------------- */

function checkKey_(key) {
  const real = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!real) throw apiError_('not_setup', 'Run setup() in the Apps Script editor first.');
  if (typeof key !== 'string' || !safeEqual_(key, real)) {
    Utilities.sleep(800);
    throw apiError_('bad_key', 'That key is not valid.');
  }
}

function safeEqual_(a, b) {
  const da = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, a);
  const db = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

function newKey_() {
  const seed = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now();
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

/* --------------------------------- read ---------------------------------- */

function readAll_() {
  const ss = openSheet_();
  const tz = ss.getSpreadsheetTimeZone();
  const now = new Date();
  const out = {
    meta: {
      api: API_VERSION,
      sheet: ss.getName().trim(),
      tz: tz,
      offset: Utilities.formatDate(now, tz, 'Z'),
      now: Utilities.formatDate(now, tz, "yyyy-MM-dd'T'HH:mm:ss")
    }
  };

  // Calculations: the summary blocks above the daily table, then daily rows through the balance date.
  const calc = mustSheet_(ss, CALC_TAB);
  const calcLast = calc.getLastRow();
  const colA = calc.getRange(1, 1, Math.min(calcLast, 800), 1).getValues();
  let dayHeader = 0;
  for (let i = 0; i < colA.length; i++) {
    if (String(colA[i][0]).trim() === 'Day') { dayHeader = i + 1; break; }
  }
  const topRows = dayHeader ? dayHeader - 1 : Math.min(calcLast, 200);
  out.calc = grid_(calc.getRange(1, 1, topRows, 26).getValues(), tz);
  out.daily = [];
  out.calcExtra = [];
  if (dayHeader) {
    const balanceDate = pairValue_(out.calc, 'Balance date');
    const first = calc.getRange(dayHeader + 1, 1).getValue();
    let n = 60;
    if (first instanceof Date && balanceDate) {
      const end = Utilities.parseDate(String(balanceDate).slice(0, 10), tz, 'yyyy-MM-dd');
      n = Math.round((end.getTime() - first.getTime()) / 86400000) + 2;
    }
    n = Math.max(1, Math.min(n, calcLast - dayHeader));
    out.daily = grid_(calc.getRange(dayHeader, 1, n + 1, 18).getValues(), tz);
    out.calcExtra = trimGrid_(grid_(calc.getRange(dayHeader, 19, 45, 2).getValues(), tz));
  }

  // Monthly Spending log (data-entry rows only), with each row's sheet row number.
  const log = mustSheet_(ss, LOG_TAB);
  checkLayout_(log);
  const block = logBlock_(log);
  const vals = log.getRange(block.first, 1, block.end - block.first + 1, 9).getValues();
  let last = -1;
  for (let i = vals.length - 1; i >= 0; i--) {
    if (!isBlankEntry_(vals[i])) { last = i; break; }
  }
  out.log = [];
  for (let i = 0; i <= last; i++) {
    if (isBlankEntry_(vals[i])) continue;
    out.log.push([block.first + i].concat(vals[i].map(function (v) { return cellOut_(v, tz); })));
  }
  out.meta.logFirst = block.first;
  out.meta.logEnd = block.end;
  out.meta.logLastUsed = block.first + last;
  out.meta.logFree = block.end - (block.first + last);

  out.lists = {
    types: listFrom_(log.getRange(LOG_FIRST_ROW, 2)),
    accounts: listFrom_(log.getRange(LOG_FIRST_ROW, 4))
  };

  out.history = tab_(ss, 'Monthly History', 12, 100, tz);
  out.accounts = tab_(ss, 'Accounts', 2, 80, tz);
  out.networth = tab_(ss, 'Net Worth', 2, 120, tz);
  out.debtDetails = tab_(ss, 'Debt Details', 2, 140, tz);
  return out;
}

function tab_(ss, name, cols, maxRows, tz) {
  const sh = ss.getSheetByName(name);
  if (!sh) return [];
  const rows = Math.min(sh.getLastRow(), maxRows);
  if (rows < 1) return [];
  return trimGrid_(grid_(sh.getRange(1, 1, rows, cols).getValues(), tz));
}

/* --------------------------------- write --------------------------------- */

function applyOps_(ops) {
  if (!Array.isArray(ops) || !ops.length) throw apiError_('bad_request', 'No changes were sent.');
  if (ops.length > 50) throw apiError_('bad_request', 'Send at most 50 changes at once.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw apiError_('busy', 'The sheet is busy. Try again in a moment.');
  try {
    const ss = openSheet_();
    const tz = ss.getSpreadsheetTimeZone();
    const sh = mustSheet_(ss, LOG_TAB);
    checkLayout_(sh);
    const block = logBlock_(sh);
    const lists = {
      types: listFrom_(sh.getRange(LOG_FIRST_ROW, 2)),
      accounts: listFrom_(sh.getRange(LOG_FIRST_ROW, 4))
    };
    const done = doneIds_();
    const results = [];
    for (let k = 0; k < ops.length; k++) {
      const op = ops[k];
      try {
        if (!op || typeof op.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{5,40}$/.test(op.id)) {
          throw apiError_('bad_request', 'Each change needs a valid id.');
        }
        if (done[op.id]) {
          results.push({ id: op.id, ok: true, duplicate: true, rows: done[op.id] });
          continue;
        }
        let r;
        if (op.kind === 'add') r = addRows_(sh, block, op.rows, lists, tz);
        else if (op.kind === 'edit') r = editRow_(sh, block, op, lists, tz);
        else if (op.kind === 'delete') r = deleteRow_(sh, block, op, tz);
        else throw apiError_('bad_request', 'Unknown change type.');
        done[op.id] = r.rows;
        saveDone_(done);
        results.push({ id: op.id, ok: true, rows: r.rows });
      } catch (err) {
        results.push({
          id: op && op.id, ok: false, error: err.code || 'server_error',
          message: String((err && err.message) || err), extra: err.extra || null
        });
        break; // keep the order: later changes wait until this one is fixed
      }
    }
    SpreadsheetApp.flush();
    results.forEach(function (res) {
      if (res.ok && !res.duplicate && res.rows && res.rows.length) {
        res.checks = res.rows.map(function (row) { return String(sh.getRange(row, 8).getValue()); });
      }
    });
    return { ok: true, api: API_VERSION, results: results, data: readAll_() };
  } finally {
    lock.releaseLock();
  }
}

function addRows_(sh, block, rows, lists, tz) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 10) {
    throw apiError_('bad_request', 'An entry must have 1 to 10 rows.');
  }
  const clean = rows.map(function (r) { return cleanRow_(r, lists, tz); });
  const n = block.end - block.first + 1;
  const vals = sh.getRange(block.first, 1, n, 4).getValues();
  let last = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (!isBlankEntry_(vals[i])) { last = i; break; }
  }
  const start = block.first + last + 1;
  if (start + clean.length - 1 > block.end) {
    throw apiError_('log_full', 'Monthly Spending has no empty rows left. Open the sheet so it can add rows, then try again.');
  }
  sh.getRange(start, 1, clean.length, 4).setValues(clean);
  return { rows: clean.map(function (_, i) { return start + i; }) };
}

function editRow_(sh, block, op, lists, tz) {
  const row = checkRow_(block, op.row);
  const cur = sh.getRange(row, 1, 1, 4).getValues()[0];
  if (!sameRow_(cur, op.expect, tz)) {
    throw apiError_('changed', 'That row changed in the sheet. Refresh, then try again.', {
      row: row, current: cur.map(function (v) { return cellOut_(v, tz); })
    });
  }
  const clean = cleanRow_(op.values, lists, tz);
  sh.getRange(row, 1, 1, 4).setValues([clean]);
  return { rows: [row] };
}

function deleteRow_(sh, block, op, tz) {
  const row = checkRow_(block, op.row);
  const cur = sh.getRange(row, 1, 1, 4).getValues()[0];
  if (!sameRow_(cur, op.expect, tz)) {
    throw apiError_('changed', 'That row changed in the sheet. Refresh, then try again.', {
      row: row, current: cur.map(function (v) { return cellOut_(v, tz); })
    });
  }
  sh.getRange(row, 1, 1, 4).clearContent();
  return { rows: [row] };
}

function checkRow_(block, row) {
  row = Number(row);
  if (!(row >= block.first && row <= block.end) || Math.floor(row) !== row) {
    throw apiError_('bad_row', 'That row is outside the Monthly Spending log.');
  }
  return row;
}

function cleanRow_(r, lists, tz) {
  if (!Array.isArray(r) || r.length !== 4) throw apiError_('bad_row', 'Each row needs a date, type, amount and account.');
  const d = String(r[0]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw apiError_('bad_row', 'Dates must look like 2026-11-29.');
  const date = Utilities.parseDate(d, tz, 'yyyy-MM-dd');
  if (Utilities.formatDate(date, tz, 'yyyy-MM-dd') !== d) throw apiError_('bad_row', 'That date does not exist: ' + d);
  if (d > Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd')) throw apiError_('bad_row', 'The sheet ignores future dates.');
  const type = clean_(r[1]);
  const account = clean_(r[3]);
  if (lists.types.indexOf(type) < 0) throw apiError_('bad_row', 'Unknown type: ' + type);
  if (lists.accounts.indexOf(account) < 0) throw apiError_('bad_row', 'Unknown account: ' + account);
  const amount = Number(r[2]);
  if (!isFinite(amount) || amount === 0 || Math.abs(amount) > 10000000) throw apiError_('bad_row', 'Enter an amount other than zero.');
  return [date, type, Math.round(amount * 100) / 100, account];
}

function sameRow_(cur, expect, tz) {
  if (!Array.isArray(expect) || expect.length !== 4) return false;
  const a = [String(cellOut_(cur[0], tz)).slice(0, 10), clean_(cur[1]), money_(cur[2]), clean_(cur[3])];
  const b = [String(expect[0]).slice(0, 10), clean_(expect[1]), money_(expect[2]), clean_(expect[3])];
  return a.join('|') === b.join('|');
}

function money_(v) {
  const n = Number(v);
  return isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2) : String(v);
}

function clean_(v) {
  return String(v == null ? '' : v).replace(/​/g, '').trim();
}

/* ------------------------------- helpers --------------------------------- */

function openSheet_() {
  if (!SHEET_ID || SHEET_ID.indexOf('PASTE_') === 0) {
    throw apiError_('not_setup', 'Paste your sheet ID into SHEET_ID at the top of Code.gs.');
  }
  return SpreadsheetApp.openById(SHEET_ID);
}

function mustSheet_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh) throw apiError_('sheet_layout', 'The sheet has no tab named "' + name + '".');
  return sh;
}

function checkLayout_(sh) {
  if (!sh) throw apiError_('sheet_layout', 'The sheet has no tab named "' + LOG_TAB + '".');
  const head = sh.getRange(LOG_FIRST_ROW - 1, 1, 1, 4).getValues()[0].map(clean_);
  const ok = /^Date/.test(head[0]) && /^Type/.test(head[1]) && /^Amount/.test(head[2]) && /^Account/.test(head[3]);
  if (!ok) {
    throw apiError_('sheet_layout', 'Monthly Spending row ' + (LOG_FIRST_ROW - 1) +
      ' should read Date, Type, Amount, Account. Nothing was changed.');
  }
}

function logBlock_(sh) {
  const last = sh.getLastRow();
  const f = sh.getRange(LOG_FIRST_ROW, 5, Math.max(1, last - LOG_FIRST_ROW + 1), 1).getFormulas();
  let end = LOG_FIRST_ROW - 1;
  for (let i = f.length - 1; i >= 0; i--) {
    if (f[i][0]) { end = LOG_FIRST_ROW + i; break; }
  }
  if (end < LOG_FIRST_ROW) throw apiError_('sheet_layout', 'Could not find the Monthly Spending formulas.');
  return { first: LOG_FIRST_ROW, end: end };
}

function isBlankEntry_(row) {
  for (let c = 0; c < 4; c++) {
    const v = row[c];
    if (v instanceof Date) return false;
    const s = clean_(v);
    if (s !== '' && s !== 'Empty') return false;
  }
  return true;
}

function listFrom_(range) {
  const dv = range.getDataValidation();
  if (!dv) return [];
  const type = dv.getCriteriaType();
  const vals = dv.getCriteriaValues();
  let items = [];
  if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
    items = vals[0] || [];
  } else if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
    items = vals[0].getValues().map(function (r) { return r[0]; });
  }
  const seen = {};
  return items.map(clean_).filter(function (s) {
    if (!s || s === 'Empty' || seen[s]) return false;
    seen[s] = true;
    return true;
  });
}

function pairValue_(grid, label) {
  for (let r = 0; r < grid.length; r++) {
    if (clean_(grid[r][0]) === label) return grid[r][1];
  }
  return null;
}

function cellOut_(v, tz) {
  if (v instanceof Date) {
    const s = Utilities.formatDate(v, tz, "yyyy-MM-dd'T'HH:mm:ss");
    return s.slice(11) === '00:00:00' ? s.slice(0, 10) : s;
  }
  return v;
}

function grid_(values, tz) {
  return values.map(function (row) { return row.map(function (v) { return cellOut_(v, tz); }); });
}

function trimGrid_(g) {
  let n = g.length;
  while (n > 0 && g[n - 1].every(function (v) { return v === '' || v === null; })) n--;
  return g.slice(0, n);
}

function doneIds_() {
  const raw = PropertiesService.getScriptProperties().getProperty('DONE_OPS');
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function saveDone_(done) {
  const keys = Object.keys(done);
  const keep = {};
  keys.slice(-MAX_DONE_IDS).forEach(function (k) { keep[k] = done[k]; });
  PropertiesService.getScriptProperties().setProperty('DONE_OPS', JSON.stringify(keep));
}

function apiError_(code, message, extra) {
  const e = new Error(message);
  e.code = code;
  if (extra) e.extra = extra;
  return e;
}
