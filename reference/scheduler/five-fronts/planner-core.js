/*
 * planner-core.js — Five Fronts のスケジューリング中核（実行環境に依存しない版）
 *
 * five-fronts/index.html の <script> 内にある同名処理を、claude.ai Artifact の
 * ランタイム（db / mcp / sample）と DOM から切り離して抜き出したもの。
 * アルゴリズムと定数は本番と同じ。違いは「状態（前線一覧・別名表）を引数で受け取る」点だけ。
 *
 * - ブラウザ / Node.js / Google Apps Script（V8）のどれでも読み込める（ES2015 の範囲、モジュール構文なし）。
 * - 時刻は「対象日の 0:00 からの分」で扱う。24:30 = 1470。
 * - Date はローカル時刻として解釈する。GAS ではスクリプトのタイムゾーンを Asia/Tokyo にすること。
 * - イベントは Google Calendar API の形（summary, description, status, start.dateTime|date, end.dateTime）。
 *   GAS の CalendarApp を使う場合は、この形に変換するアダプタを別途用意する（INTEGRATION.md 参照）。
 *
 * 本番と挙動を変える修正は、先に index.html 側で行い、ここへ同期すること。
 */

var PLANNER = {
  PREP_MIN: 45,           // 起床から最初の枠までの準備時間
  BUF_MIN: 15,            // 既存予定の前後に空ける余白
  BED_MIN: 24 * 60 + 30,  // 1日の終わり（翌 0:30）
  MIN_WINDOW: 15,         // 空き枠として扱う最小の長さ
  MIN_BLOCK: 10,          // 検証後に残すブロックの最小の長さ
  LM_MARK: 'LifeManager自動配置',   // 自動で作った予定の説明欄に必ず入る印（週次ルーチンと共通）
  AUTO_MARK: 'Five Fronts 自動配分', // Five Fronts が作った予定の印
  ALIAS: { '英検': 'eiken', '英語': 'eiken', 'chocozap': 'gym', '運動': 'gym', '筋トレ': 'gym', '読書': 'reading',
           '副業': 'side', '本業': 'work', '研究': 'research' }
};

function plannerPad(n) { return String(n).padStart(2, '0'); }
function plannerYmd(d) { return d.getFullYear() + '-' + plannerPad(d.getMonth() + 1) + '-' + plannerPad(d.getDate()); }
function plannerHHMM(m) { return plannerPad(Math.floor(m / 60)) + ':' + plannerPad(m % 60); }
function plannerParseHM(x) { var m = String(x || '').match(/^(\d{1,2}):(\d{2})$/); return m ? (+m[1]) * 60 + (+m[2]) : NaN; }
function plannerAt(day, min) { return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min); }
function plannerMinOf(day, d) { return Math.round((d - day) / 6e4); }
/** 月曜始まりの週の初日（0:00） */
function plannerWeekStart(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

/** 予定の開始・終了。終日予定は {allDay:true}。読めなければ null */
function plannerEvTimes(e) {
  if (e.start && e.start.dateTime) return { s: new Date(e.start.dateTime), e: new Date((e.end && e.end.dateTime) || e.start.dateTime), allDay: false };
  if (e.start && e.start.date) return { allDay: true };
  return null;
}
/** 自動で作った予定か（説明欄の印で判定。タイトルでは判定しない） */
function plannerIsAuto(e) { var d = String(e.description || ''); return d.indexOf(PLANNER.LM_MARK) >= 0 || d.indexOf(PLANNER.AUTO_MARK) >= 0; }
/** 週次で仮組みした予定か */
function plannerIsDraft(e) { return /^\s*\[暫定\]/.test(String(e.summary || '')); }

/**
 * 「[暫定][英語] 音読25分」「[確定][PJ-A] 作業枠」「[PJ-A] 作業枠」からカテゴリ（前線 id）を読む。
 * projects: [{id, name, short}]、alias: 表記ゆれ → id
 */
function plannerFrontOfSummary(summary, projects, alias) {
  alias = alias || PLANNER.ALIAS;
  var re = /\[([^\]]+)\]/g, m, tags = [];
  while ((m = re.exec(String(summary || '')))) if (m[1] !== '暫定' && m[1] !== '確定') tags.push(m[1]);
  for (var i = 0; i < tags.length; i++) {
    var t = tags[i];
    for (var j = 0; j < projects.length; j++) if (projects[j].short === t || projects[j].name === t) return projects[j].id;
    if (alias[t] && projects.some(function (p) { return p.id === alias[t]; })) return alias[t];
  }
  return null;
}

/**
 * 埋まっている時間。自動配置の予定は除く（作り直す対象なので）。
 * 本人は多くの予定を「予定なし（transparent）」にしているため、transparency は見ない。
 */
function plannerBusy(day, events) {
  return events.filter(function (e) { return e.status !== 'cancelled' && !plannerIsAuto(e); })
    .map(function (e) { return { e: e, t: plannerEvTimes(e) }; })
    .filter(function (o) { return o.t && !o.t.allDay; })
    .map(function (o) { return { title: o.e.summary || '（無題）', s: plannerMinOf(day, o.t.s), e: plannerMinOf(day, o.t.e) }; })
    .filter(function (b) { return b.e > 0 && b.s < PLANNER.BED_MIN + 120; })
    .sort(function (a, b) { return a.s - b.s; });
}

/** 空き枠 [[開始分, 終了分], ...]。起床 + 準備時間から、予定の前後に余白を取り、BED_MIN まで */
function plannerWindows(day, events, wakeMin) {
  var busy = plannerBusy(day, events), out = [], cur = wakeMin + PLANNER.PREP_MIN;
  for (var i = 0; i < busy.length; i++) {
    var b = busy[i], bs = b.s - PLANNER.BUF_MIN;
    if (bs - cur >= PLANNER.MIN_WINDOW) out.push([cur, Math.min(bs, PLANNER.BED_MIN)]);
    cur = Math.max(cur, b.e + PLANNER.BUF_MIN);
    if (cur >= PLANNER.BED_MIN) break;
  }
  if (PLANNER.BED_MIN - cur >= PLANNER.MIN_WINDOW) out.push([cur, PLANNER.BED_MIN]);
  return out.filter(function (w) { return w[1] - w[0] >= PLANNER.MIN_WINDOW; });
}

/** その日の [暫定] 枠（週次ルーチンが作ったもの） */
function plannerDrafts(day, events, projects, alias) {
  return events.filter(function (e) { return e.status !== 'cancelled' && plannerIsAuto(e) && plannerIsDraft(e); })
    .map(function (e) { return { e: e, t: plannerEvTimes(e) }; })
    .filter(function (o) { return o.t && !o.t.allDay; })
    .map(function (o) {
      return { s: plannerMinOf(day, o.t.s), e: plannerMinOf(day, o.t.e),
               title: String(o.e.summary || '').replace(/^\s*\[暫定\]/, ''),
               front: plannerFrontOfSummary(o.e.summary, projects, alias) };
    })
    .filter(function (b) { return b.e > 0 && b.s < PLANNER.BED_MIN + 120; })
    .sort(function (a, b) { return a.s - b.s; });
}

/**
 * 今週の残り。対象日の週（月曜始まり）の目標 − 前日までに [確定] した自動配置の合計。
 * weekEvents: 週の初日 0:00 〜 対象日 0:00 の予定（対象日が月曜なら空配列）
 * projects: [{id, weeklyTarget(h)}]
 * 戻り値: { [id]: {remainMin, usedMin, perDayMin} }
 */
function plannerWeekRemain(day, weekEvents, projects, alias) {
  var used = {};
  weekEvents.filter(function (e) { return e.status !== 'cancelled' && plannerIsAuto(e) && !plannerIsDraft(e); }).forEach(function (e) {
    var f = plannerFrontOfSummary(e.summary, projects, alias), t = plannerEvTimes(e);
    if (f && t && !t.allDay) used[f] = (used[f] || 0) + (t.e - t.s) / 6e4;
  });
  var daysLeft = 7 - ((day.getDay() + 6) % 7), out = {};
  projects.forEach(function (p) {
    var rem = Math.max(0, (+p.weeklyTarget || 0) * 60 - (used[p.id] || 0));
    out[p.id] = { remainMin: Math.round(rem), usedMin: Math.round(used[p.id] || 0), perDayMin: Math.round(rem / daysLeft) };
  });
  return out;
}

/**
 * LLM（または fallback）の案を検証する。
 * - 前線 id が存在し、終了 > 開始のものだけ
 * - 最初に重なる空き枠の中に切り詰める。前のブロックと重ならないようにずらす
 * - 10 分未満になったものは捨てる
 * plan: {blocks:[{start:"HH:MM", end:"HH:MM", front, title}]}
 * 戻り値: [{s, e, front, title}]
 */
function plannerValidate(plan, wins, projects) {
  var ids = {}; projects.forEach(function (p) { ids[p.id] = true; });
  var out = [];
  var bl = ((plan && plan.blocks) || []).map(function (b) {
    return { s: plannerParseHM(b.start), e: plannerParseHM(b.end), front: String(b.front || ''), title: String(b.title || '作業枠').slice(0, 40) };
  }).filter(function (b) { return ids[b.front] && b.e > b.s; }).sort(function (a, b) { return a.s - b.s; });
  bl.forEach(function (b) {
    var w = null;
    for (var i = 0; i < wins.length; i++) if (b.s < wins[i][1] && b.e > wins[i][0]) { w = wins[i]; break; }
    if (!w) return;
    var s = Math.max(b.s, w[0], out.length ? out[out.length - 1].e : 0), e = Math.min(b.e, w[1]);
    if (e - s >= PLANNER.MIN_BLOCK) out.push({ s: s, e: e, front: b.front, title: b.title });
  });
  return out;
}

/**
 * LLM が使えないときの決定的な配分。
 * 空き枠を前から順に、「今日の割り当て残り（perDayMin）」が最も多い前線で 45〜120 分ずつ埋める。
 * 場所の制約（place）がある前線には置かない。ブロック間は 15 分空ける。
 */
function plannerFallback(wins, rem, projects) {
  var r = {}; Object.keys(rem).forEach(function (k) { r[k] = rem[k].perDayMin; });
  var out = [];
  wins.forEach(function (w) {
    var s = w[0], e0 = w[1];
    while (e0 - s >= 45) {
      var cands = projects.filter(function (p) { return !p.place; }).sort(function (a, b) { return (r[b.id] || 0) - (r[a.id] || 0); });
      var p = cands[0];
      if (!p || !(r[p.id] > 0)) break;
      var use = Math.min(120, e0 - s, Math.max(45, Math.ceil(r[p.id] / 15) * 15));
      r[p.id] -= use;
      out.push({ start: plannerHHMM(s), end: plannerHHMM(s + use), front: p.id, title: '作業枠' });
      s += use + 15;
    }
  });
  return { blocks: out, note: 'AIを使えなかったため、今週の残りが多い前線から順に割り振りました。' };
}

/**
 * 「寝る」で消してから作り直す予定。対象日 0:00 〜 BED_MIN に始まる自動配置（暫定・確定とも）。
 * 翌日早朝の枠は残す。
 */
function plannerReplaceTargets(day, events) {
  return events.filter(function (e) {
    if (e.status === 'cancelled' || !plannerIsAuto(e)) return false;
    var t = plannerEvTimes(e);
    if (!t || t.allDay) return false;
    var m = plannerMinOf(day, t.s);
    return m >= 0 && m < PLANNER.BED_MIN;
  });
}

/** 確定ブロックを Google Calendar API（create_event）用の入力に変換する */
function plannerToCreateEvent(day, block, project, note, colorId) {
  return {
    summary: '[確定][' + ((project && (project.short || project.name)) || '') + '] ' + block.title,
    startTime: plannerYmd(plannerAt(day, block.s)) + 'T' + plannerHHMMSS(plannerAt(day, block.s)),
    endTime: plannerYmd(plannerAt(day, block.e)) + 'T' + plannerHHMMSS(plannerAt(day, block.e)),
    availability: 'AVAILABILITY_FREE',
    colorId: colorId,
    description: PLANNER.LM_MARK + '\n' + PLANNER.AUTO_MARK + ' 確定 ' + plannerYmd(day) + '\n' + (note || ''),
    useDefaultReminders: false,
    overrideReminders: [{ method: 'popup', minutes: 5 }]
  };
}
function plannerHHMMSS(d) { return plannerPad(d.getHours()) + ':' + plannerPad(d.getMinutes()) + ':00'; }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PLANNER: PLANNER, plannerYmd: plannerYmd, plannerHHMM: plannerHHMM, plannerParseHM: plannerParseHM, plannerAt: plannerAt,
    plannerMinOf: plannerMinOf, plannerWeekStart: plannerWeekStart, plannerEvTimes: plannerEvTimes, plannerIsAuto: plannerIsAuto,
    plannerIsDraft: plannerIsDraft, plannerFrontOfSummary: plannerFrontOfSummary, plannerBusy: plannerBusy,
    plannerWindows: plannerWindows, plannerDrafts: plannerDrafts, plannerWeekRemain: plannerWeekRemain,
    plannerValidate: plannerValidate, plannerFallback: plannerFallback, plannerReplaceTargets: plannerReplaceTargets,
    plannerToCreateEvent: plannerToCreateEvent
  };
}
