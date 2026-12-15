/**
 * Five Fronts 用: Bangle.js の日次集計を Activity_Log シートに書き込む受け口。
 * Five Fronts 本体とは別の、単独の Apps Script プロジェクト(script.new)に置くこと。
 * 本体と同じプロジェクトに入れて「全員」に公開すると、本体の画面まで公開されてしまう。
 * スクリプト プロパティ: TOKEN = 合言葉、SHEET_ID = スプレッドシートのID。
 *
 * POST 本文(JSON):
 *   { "token": "...", "source": "bangle",
 *     "rows": [{ "date": "2026-12-15", "steps": 8123, "distance_km": 5.74,
 *                "active_kcal": 186.5, "walk_minutes": 62 }] }
 * 同じ日付の行があれば上書きし、なければ追加する。
 */
const SHEET_NAME = 'Activity_Log';
const HEADER = ['date', 'steps', 'distance_km', 'active_kcal', 'walk_minutes', 'source', 'updated_at'];

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad json' });
  }
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || body.token !== token) return json_({ ok: false, error: 'unauthorized' });

  const rows = (Array.isArray(body.rows) ? body.rows : []).filter(validRow_).slice(0, 31);
  const source = /^[a-z0-9_-]{1,20}$/.test(body.source) ? body.source : 'bangle';

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_();
    const last = sheet.getLastRow();
    const dates = last > 1 ? sheet.getRange(2, 1, last - 1, 1).getDisplayValues().map(r => r[0]) : [];
    const now = new Date().toISOString();
    rows.forEach(r => {
      const values = [r.date, r.steps, r.distance_km, r.active_kcal, r.walk_minutes, source, now];
      let i = dates.indexOf(r.date);
      if (i < 0) { i = dates.length; dates.push(r.date); }
      sheet.getRange(i + 2, 1, 1, HEADER.length).setValues([values]);
    });
  } finally {
    lock.releaseLock();
  }
  return json_({ ok: true, written: rows.length });
}

function validRow_(r) {
  return r && /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
    ['steps', 'distance_km', 'active_kcal', 'walk_minutes'].every(k => typeof r[k] === 'number' && isFinite(r[k]) && r[k] >= 0);
}

function getSheet_() {
  // 単独のApps Scriptプロジェクトに置く場合は、スクリプト プロパティ SHEET_ID で対象を指定する
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange('A:A').setNumberFormat('@'); // 日付は Daily_Log と同じく文字列で持つ
    sheet.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
