/*
 * core.js — Five Fronts の習慣型 Want（運動・英語など）の配置と、実績の集計。
 *
 * 既存の配分（空き枠の計算 → 前線への配分）は index.html にあり、ここはそれを置き換えない。
 * 「寝る」では、まずここで習慣の枠を空き枠に先に置き、残った空き枠を既存の配分に渡す。
 * DOM・ネットワーク・claude.ai ランタイムに依存しない純粋関数だけを置く（ブラウザ / Node / GAS で動く）。
 * 時刻は「対象日 0:00 からの分」（24:30 = 1470）。
 */
(function (root) {
  'use strict';

  var REGIONS = ['東京', '愛知', '東京→愛知', '愛知→東京', '宮崎', 'その他'];
  var STATUS = ['pending', 'done', 'modified', 'missed'];

  /* ---------- 小物 ---------- */
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function bool(v) { return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1'; }
  function hhmm(m) { var h = Math.floor(m / 60), r = m % 60; return (h < 10 ? '0' : '') + h + ':' + (r < 10 ? '0' : '') + r; }

  /** シートの値（1 行目が見出し）を、見出しをキーにしたオブジェクトの配列にする */
  function rowsToObjects(values) {
    if (!values || !values.length) return [];
    var head = values[0].map(function (h) { return String(h).trim(); });
    return values.slice(1).filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); })
      .map(function (r, i) { var o = { _row: i + 2 }; head.forEach(function (h, j) { o[h] = r[j] === undefined ? '' : r[j]; }); return o; });
  }

  /* ---------- 拠点 ---------- */
  /** 拠点の文字列から、出発地と到着地を返す（移動日でなければ同じ） */
  function regionEnds(region) {
    var m = String(region || '').split('→');
    if (m.length === 2) return { from: m[0], to: m[1], travel: true };
    return { from: region || 'その他', to: region || 'その他', travel: false };
  }
  /** 本人の予定から移動の予定（「A→B」や新幹線）を探す */
  function findTravel(busy) {
    for (var i = 0; i < busy.length; i++) { if (/→|新幹線|のぞみ|ひかり|こだま|移動/.test(busy[i].title)) return busy[i]; }
    return null;
  }
  /** 移動日の空き枠を、到着後だけに絞る（到着地で行う習慣のため）。移動予定が見つからなければそのまま */
  function windowsAfter(wins, minute) {
    var out = [];
    wins.forEach(function (w) { if (w[1] > minute) out.push([Math.max(w[0], minute), w[1]]); });
    return out.filter(function (w) { return w[1] - w[0] >= 15; });
  }
  /** 推定: 前日の拠点と、その日の移動予定から既定の拠点を決める */
  // 宮崎は移動の向きを選択肢に持たない。行く日も帰る日も到着地を拠点にする
  function miyazakiLeg(busy) {
    for (var i = 0; i < busy.length; i++) {
      var p = String(busy[i].title).split('→'); if (p.length < 2) continue;
      if (/宮崎/.test(p[p.length - 1])) return { ev: busy[i], out: false, to: '宮崎' };
      if (/宮崎/.test(p[0])) { var b = p[p.length - 1]; return { ev: busy[i], out: true, to: /東京|品川|上野|羽田/.test(b) ? '東京' : /愛知|名古屋|岡崎|中部/.test(b) ? '愛知' : 'その他' }; }
    }
    return null;
  }
  function guessRegion(prevRegion, busy) {
    var leg = miyazakiLeg(busy); if (leg) return leg.to;
    var t = findTravel(busy);
    var parts = t ? String(t.title).split('→') : [];
    if (parts.length >= 2) {
      var a = parts[0], b = parts[parts.length - 1];
      if (/東京|品川|上野/.test(a) && !/東京|品川|上野/.test(b)) return '東京→愛知';
      if (/東京|品川|上野/.test(b) && !/東京|品川|上野/.test(a)) return '愛知→東京';
    }
    var p = regionEnds(prevRegion).to;
    return REGIONS.indexOf(p) >= 0 && p.indexOf('→') < 0 ? p : 'その他';
  }
  /**
   * 拠点の候補を前日の到着地から並べる。main は自然に続く候補（同じ場所、そこからの移動）、order は main を先頭にした全候補。
   * 前日が東京なら 東京・東京→愛知、愛知なら 愛知・愛知→東京、宮崎なら 宮崎・東京・愛知。その他・不明のときは絞らない。
   */
  function regionOrder(prevRegion) {
    var p = prevRegion ? regionEnds(prevRegion).to : '';
    var main = REGIONS.filter(function (r) { return r === p; });
    if (!main.length) return { main: REGIONS.slice(), order: REGIONS.slice() };
    if (p === '宮崎') main = main.concat(['東京', '愛知']); // 帰る先
    else if (p !== 'その他') main = main.concat(REGIONS.filter(function (r) { var e = regionEnds(r); return e.travel && e.from === p; }));
    var order = main.concat(REGIONS.filter(function (r) { return main.indexOf(r) < 0; }));
    return { main: p === 'その他' ? order : main, order: order };
  }
  /** タップで次の候補へ。未定なら前日と同じ場所から始まり、最後まで行ったら先頭に戻る */
  function nextRegion(cur, prevRegion) {
    var o = regionOrder(prevRegion).order;
    return o[(o.indexOf(cur) + 1) % o.length];
  }
  /** date より前で、いちばん近い日に決めた拠点（7 日前まで）。なければ fallback */
  function prevRegionOf(planDays, date, fallback) {
    var min = shiftYmd(date, -7), best = null;
    planDays.forEach(function (r) { var d = String(r.date); if (r.region && d < date && d >= min && (!best || d > String(best.date))) best = r; });
    return best ? String(best.region) : (fallback || '');
  }

  /* ---------- 空き枠の操作 ---------- */
  function subtract(wins, s, e) {
    var out = [];
    wins.forEach(function (w) {
      if (e <= w[0] || s >= w[1]) { out.push(w); return; }
      if (s - w[0] >= 15) out.push([w[0], s]);
      if (w[1] - e >= 15) out.push([e, w[1]]);
    });
    return out;
  }
  /** 長さ minutes が入る最初の開始時刻。from 以降・until までに終わる */
  function fit(wins, minutes, from, until) {
    for (var i = 0; i < wins.length; i++) {
      var s = Math.max(wins[i][0], from || 0), e = Math.min(wins[i][1], until === undefined ? Infinity : until);
      if (e - s >= minutes) return s;
    }
    return null;
  }

  /* ---------- 習慣の定義 ---------- */
  /**
   * その日の習慣ブロック（Schedule_Blocks の行から）。weekday -1 は毎日。
   * 同じ category・block_id に曜日指定と毎日があれば曜日指定を優先する。
   */
  function blocksForDay(weekday, rows) {
    var by = {};
    rows.forEach(function (r) {
      var wd = num(r.weekday, NaN); if (wd !== -1 && wd !== weekday) return;
      var key = r.category + '/' + r.block_id;
      if (by[key] && by[key]._wd !== -1 && wd === -1) return;
      by[key] = {
        _wd: wd, category: String(r.category), id: String(r.block_id), label: String(r.label || r.block_id),
        minutes: num(r.minutes, 0), shortMinutes: num(r.short_minutes, 0),
        taskIds: String(r.task_ids || '').split(/[,\s]+/).filter(Boolean),
        splittable: bool(r.splittable), voice: bool(r.voice), chain: String(r.chain || ''),
        order: num(r.order, 99), priority: num(r.priority, 5), skipOnTravel: bool(r.skip_on_travel),
        intensity: String(r.intensity || '')
      };
    });
    return Object.keys(by).map(function (k) { return by[k]; })
      .filter(function (b) { return b.minutes > 0; })
      .sort(function (a, b) { return a.priority - b.priority || a.order - b.order; });
  }
  /** Schedule_Plan（ChatGPT・本人が書く日ごとの上書き）を反映。rest で外し、minutes / short で長さを変える */
  function applyPlan(blocks, planRows, dateStr) {
    var rows = planRows.filter(function (r) { return String(r.date) === dateStr; });
    var notes = [];
    var out = blocks.map(function (b) {
      var r = rows.filter(function (x) { return x.category === b.category && (!x.block_id || x.block_id === b.id); })[0];
      if (!r) return b;
      var c = Object.assign({}, b);
      if (bool(r.rest)) { notes.push(b.label + ': 計画で休み'); return null; }
      if (bool(r.short) && c.shortMinutes > 0) { c.minutes = c.shortMinutes; c.short = true; notes.push(b.label + ': 計画で短縮'); }
      else if (num(r.minutes, 0) > 0) c.minutes = num(r.minutes, c.minutes);
      if (r.note) c.planNote = String(r.note);
      return c;
    }).filter(Boolean);
    return { blocks: out, notes: notes };
  }
  /** 所要時間の表（Schedule_Durations: key, region, minutes）から値を引く */
  function duration(durations, key, region, dflt) {
    for (var i = 0; i < durations.length; i++) {
      var d = durations[i];
      if (d.key === key && (d.region === region || d.region === '' || d.region === '*')) { var v = num(d.minutes, NaN); if (isFinite(v)) return v; }
    }
    return dflt;
  }

  /**
   * 複合 Want（ジム → 移動 → シャワー／入浴）の長さ。
   * overhead = 移動とシャワー／入浴の合計（東京 60 分、愛知 40 分を初期値として Schedule_Durations に置く）
   */
  function chainMinutes(block, region, durations) {
    var overhead = duration(durations, 'gym_overhead', region, region === '東京' ? 60 : 40);
    return { total: block.minutes + overhead, overhead: overhead, core: block.minutes };
  }

  /**
   * 習慣の枠を空き枠に置く。既存の予定には重ねない（wins は既存の空き枠計算の結果）。
   * 戻り値: { placed: [{s,e,category,blockId,label,title,taskIds,detail}], wins: 残りの空き枠, notes: [] }
   *
   * 規則:
   * - ジム（chain='gym'）は 18:00 以降に、移動・シャワー／入浴まで含めて切れ目なく置く。入らなければ 12:00 以降、
   *   それでも入らなければ短縮メニュー、それでも入らなければ入浴だけ（東京のみ）、それでもだめなら置かずに理由を残す。
   *   就寝目安（BED_MIN）を越えない。移動日は到着後だけ。拠点「その他」では置かない。
   * - 英語など他の習慣は、優先度順に最初に入る枠へ置く。voice（発声）を伴うものは 8:00〜23:00 に限る。
   *   splittable なものは 1 枠に入らなければ半分ずつ 2 枠に分ける。skipOnTravel は移動日に置かない（移動中に行う）。
   * - 入らないものは無理に置かず notes に残す。
   */
  function placeHabits(opt) {
    var wins = opt.wins.map(function (w) { return [w[0], w[1]]; });
    var ends = regionEnds(opt.region);
    var bed = opt.bedMin || 1470;
    var travel = ends.travel ? findTravel(opt.busy || []) : null;
    var back = miyazakiLeg(opt.busy || []); if (!ends.travel && back && back.out) travel = back.ev; // 宮崎から戻る日は到着後だけ
    var placed = [], notes = [];
    var venues = opt.venues || [];
    function put(s, e, b, title, detail) {
      placed.push({ s: s, e: e, category: b.category, blockId: b.id, label: b.label, title: title, taskIds: b.taskIds, detail: detail || '' });
      wins = subtract(wins, s, e);
    }
    opt.blocks.forEach(function (b) {
      if (b.chain === 'gym') {
        var region = ends.to;
        if (region !== '東京' && region !== '愛知') { notes.push(b.label + ': 拠点が「' + (opt.region || '未指定') + '」のため置かない'); return; }
        var pool = travel ? windowsAfter(wins, travel.e) : wins;
        if (ends.travel && !travel) notes.push('移動日だが移動の予定が見つからないため、到着地（' + region + '）で置いた');
        var v = venues.filter(function (x) { return x.region === region; })[0] || { gym: 'ジム', shower: region === '東京' ? 'シャワー' : '自宅で入浴' };
        var tries = [{ m: b.minutes, tag: '' }];
        if (b.shortMinutes > 0 && b.shortMinutes < b.minutes) tries.push({ m: b.shortMinutes, tag: '（短縮）' });
        for (var i = 0; i < tries.length; i++) {
          var c = chainMinutes({ minutes: tries[i].m }, region, opt.durations || []);
          var s = fit(pool, c.total, 18 * 60, bed); if (s === null) s = fit(pool, c.total, 12 * 60, bed);
          if (s !== null) {
            var after = region === '東京' ? '→' + v.shower : '→帰宅・入浴';
            put(s, s + c.total, b, b.label + tries[i].m + '分' + tries[i].tag + ' @' + v.gym + after,
              'ジム ' + c.core + '分 / 移動・' + (region === '東京' ? 'シャワー' : '入浴') + ' ' + c.overhead + '分');
            if (tries[i].tag) notes.push(b.label + ': 時間が足りず短縮メニューにした');
            return;
          }
        }
        if (region === '東京') {
          var bath = duration(opt.durations || [], 'bath_only', region, 45);
          var sb = fit(pool, bath, 18 * 60, bed);
          if (sb !== null) { put(sb, sb + bath, { category: b.category, id: 'bath', label: 'シャワーのみ', taskIds: [] }, 'シャワーのみ @' + v.shower, 'ジムは入らないため入浴だけ確保'); notes.push(b.label + ': 時間が足りずジムは置かず、シャワーだけ確保した'); return; }
        }
        notes.push(b.label + ': 移動・入浴まで含めた ' + chainMinutes(b, region, opt.durations || []).total + '分が入らないため置かない');
        return;
      }
      if (b.skipOnTravel && ends.travel) { notes.push(b.label + ': 移動日は移動中に行う'); return; }
      var lo = b.voice ? 8 * 60 : 0, hi = b.voice ? 23 * 60 : bed;
      var st = fit(wins, b.minutes, lo, hi);
      if (st !== null) { put(st, st + b.minutes, b, b.label + ' ' + b.minutes + '分'); return; }
      if (b.splittable && b.minutes >= 20) {
        var h1 = Math.ceil(b.minutes / 2 / 5) * 5, h2 = b.minutes - h1;
        var s1 = fit(wins, h1, lo, hi);
        if (s1 !== null) {
          put(s1, s1 + h1, b, b.label + '（前半）' + h1 + '分');
          var s2 = fit(wins, h2, lo, hi);
          if (s2 !== null) { put(s2, s2 + h2, b, b.label + '（後半）' + h2 + '分'); return; }
          notes.push(b.label + ': 後半が入らない'); return;
        }
      }
      if (b.shortMinutes > 0) {
        var ss = fit(wins, b.shortMinutes, lo, hi);
        if (ss !== null) { put(ss, ss + b.shortMinutes, b, b.label + '（短縮）' + b.shortMinutes + '分'); notes.push(b.label + ': 短縮した'); return; }
      }
      notes.push(b.label + ': 入る時間がないため置かない');
    });
    placed.sort(function (a, b) { return a.s - b.s; });
    return { placed: placed, wins: wins, notes: notes };
  }

  /* ---------- 記録日 ---------- */
  function ymdOf(d) { return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }
  function shiftYmd(s, n) { var p = String(s).split('-').map(Number); var d = new Date(p[0], p[1] - 1, p[2]); d.setDate(d.getDate() + n); return ymdOf(d); }
  /**
   * 記録タブで最初に開く日。日付は 0:00 ではなく「寝る」で切り替わる。
   * closedDay = 最後に「寝る」で締めた日（寝るの対象日の前日）。
   * - 締めた日の翌日を記録日にする（1/2 の 2:00 に寝るを押すまでは 1/1）。
   * - 寝るを押し忘れても、前日より前にはさかのぼらない。
   * - 寝るの記録がなければ、5:00 前は前日、それ以降は今日。
   */
  function recordDay(closedDay, now) {
    var today = ymdOf(now), yesterday = shiftYmd(today, -1);
    if (!closedDay) return now.getHours() < 5 ? yesterday : today;
    var d = shiftYmd(closedDay, 1);
    return d < yesterday ? yesterday : d;
  }
  /** 「寝る」の対象日（YYYY-MM-DD）から、その操作で締める日 */
  function closingDay(targetYmd) { return shiftYmd(targetYmd, -1); }

  /* ---------- 実績 ---------- */
  /** 目標を満たしたか。done は満たした扱い。modified は全項目が目標以上なら満たした扱い */
  function meets(t) {
    if (t.status === 'done') return true;
    if (t.status !== 'modified' || !t.actual) return false;
    return Object.keys(t.target).every(function (k) { return t.target[k] === null || (typeof t.actual[k] === 'number' && t.actual[k] >= t.target[k]); });
  }
  /**
   * Daily_Log の行（rowsToObjects 済み）から日ごとの達成を集計する。
   * 未記録（pending）は分母に入れない。休養日（rest）の運動も分母に入れない。記録が 1 件もない日は集計しない。
   */
  function dayStats(logRows) {
    var by = {};
    logRows.forEach(function (r) {
      var d = String(r.date); var st = String(r.status);
      if (STATUS.indexOf(st) < 0) return;
      by[d] = by[d] || { date: d, done: 0, total: 0, missed: 0, pending: 0 };
      if (r.category === SUPPLEMENT) return; // サプリメントは達成率に入れない（飲んだ日数だけ数える）
      if (isExtra(r.task_id)) return; // 追加した種目は達成率に入れない（累計には入れる）
      if (st === 'pending') { by[d].pending++; return; }
      if (bool(r.rest) && r.category === 'gym') return;
      var t = { status: st, target: safeJson(r.target_json) || {}, actual: safeJson(r.actual_json) };
      by[d].total++; if (meets(t)) by[d].done++; if (st === 'missed') by[d].missed++;
    });
    return by;
  }
  function rate(stats, from, to) {
    var d = 0, t = 0, days = 0;
    Object.keys(stats).forEach(function (k) { if (k >= from && k <= to && stats[k].total) { d += stats[k].done; t += stats[k].total; days++; } });
    return { done: d, total: t, days: days, pct: t ? Math.round(d / t * 100) : null };
  }
  /** 累計（実績 JSON の数値を合計）。英単語・リスニング問題数・シャドーイング分・英会話分・有酸素分・トレーニング日数 */
  var SUPPLEMENT = 'supplement';
  var CARDIO_IDS = ['cardio', 'walk', 'bike', 'run'];
  function totals(logRows, from, to) {
    var sum = { words: 0, listen: 0, shadow: 0, speak: 0, cardio: 0, km: 0, trainingDays: 0, supplementDays: 0 };
    var gymDays = {}, supDays = {};
    logRows.forEach(function (r) {
      var d = String(r.date); if (from && d < from) return; if (to && d > to) return;
      if (r.status !== 'done' && r.status !== 'modified') return;
      var a = r.status === 'done' ? safeJson(r.target_json) : safeJson(r.actual_json); if (!a) return;
      ['words', 'listen', 'shadow', 'speak'].forEach(function (k) { if (typeof a[k] === 'number') sum[k] += a[k]; });
      var id = baseId(r.task_id);
      if (r.category === 'gym' && CARDIO_IDS.indexOf(id) >= 0 && typeof a.minutes === 'number') sum.cardio += a.minutes;
      if (r.category === 'gym' && typeof a.km === 'number') sum.km += a.km;
      if (r.category === SUPPLEMENT && a.taken > 0) supDays[d] = 1;
      if (r.category === 'gym' && Object.keys(a).some(function (k) { return a[k] > 0; })) gymDays[d] = 1;
    });
    sum.trainingDays = Object.keys(gymDays).length;
    sum.supplementDays = Object.keys(supDays).length;
    return sum;
  }
  /* ---------- 追加メニュー（その日の予定にない種目） ---------- */
  // Daily_Log.task_id を「x_元の id」にする。同じ日に 2 回目以降は「x_元の id_2」。削除は status を removed にする（行は消さない）
  // 先頭を記号（+ = - @）にしない: コネクタは USER_ENTERED で書くので、数式として解釈され #NAME? になる
  function isExtra(id) { return /^x_/.test(String(id || '')); }
  function baseId(id) { return String(id || '').replace(/^x_/, '').replace(/_\d+$/, ''); }
  function extraId(base, usedIds) {
    var id = 'x_' + base, n = 1;
    while (usedIds.indexOf(id) >= 0) { n++; id = 'x_' + base + '_' + n; }
    return id;
  }
  /** スプレッドシートに書くと数式として解釈される文字列か */
  function formulaLike(v) { return typeof v === 'string' && /^[=+\-@]/.test(v) && isNaN(Number(v)); }
  /** Training_Menu から、あるカテゴリで選べる種目（task_id ごとに 1 つ。曜日の一覧つき。毎日の種目は除く） */
  function extraChoices(menuRows, category) {
    var by = {}, order = [];
    menuRows.forEach(function (r) {
      if (r.category !== category || +r.weekday < 0) return;
      var id = String(r.task_id);
      if (!by[id]) { by[id] = { id: id, name: String(r.name), target: safeJson(r.target_json) || {}, weekdays: [] }; order.push(id); }
      if (by[id].weekdays.indexOf(+r.weekday) < 0) by[id].weekdays.push(+r.weekday);
    });
    // 曜日のある種目を先に、追加専用（weekday 7）を後に
    return order.map(function (id) { by[id].weekdays.sort(); by[id].extraOnly = by[id].weekdays.length === 1 && by[id].weekdays[0] === EXTRA_WEEKDAY; return by[id]; })
      .sort(function (a, b) { return (a.extraOnly ? 1 : 0) - (b.extraOnly ? 1 : 0); });
  }
  /**
   * Daily_Log への書き込み計画。既存行は (date, task_id) で照合して上書き、新しい行は末尾に追加する。
   * 行の位置が連続していなくてもよい。sheet は見出しを含む生の 2 次元配列、rows は書く行（A〜J）。
   * 返り値 updates は連続する行ごとにまとめる: [{ start: 行番号(1始まり), values: [...] }]
   */
  function planLogWrites(sheet, date, rows) {
    var pos = {};
    sheet.forEach(function (r, i) { if (i > 0 && String(r[0]) === date && pos[String(r[1])] === undefined) pos[String(r[1])] = i + 1; });
    var hits = [], appends = [];
    rows.forEach(function (row) { var n = pos[String(row[1])]; if (n === undefined) appends.push(row); else { hits.push({ n: n, row: row }); delete pos[String(row[1])]; } });
    hits.sort(function (a, b) { return a.n - b.n; });
    var updates = [];
    hits.forEach(function (h) {
      var last = updates[updates.length - 1];
      if (last && last.start + last.values.length === h.n) last.values.push(h.row); else updates.push({ start: h.n, values: [h.row] });
    });
    return { updates: updates, appends: appends, orphans: Object.keys(pos) };
  }
  function safeJson(s) { if (s === '' || s === null || s === undefined) return null; if (typeof s === 'object') return s; try { return JSON.parse(s); } catch (e) { return null; } }

  /* ---------- 初期データ（スプレッドシートを新しく作るときだけ使う） ---------- */
  // 見出しは VIVANT（gas/Code.gs）の既存シートと同じ。新しいシートは末尾に足す。
  var HEADERS = {
    Training_Menu: ['weekday', 'category', 'task_id', 'name', 'target_json'],
    Goals: ['task_id', 'weight_kg'],
    Daily_Log: ['date', 'task_id', 'category', 'name', 'status', 'target_json', 'actual_json', 'location', 'rest', 'updated_at'],
    Days: ['date', 'location', 'rest', 'revision'],
    Assessments: ['date', 'metric', 'value', 'unit'],
    AI_Review: ['date', 'period', 'review'],
    Schedule_Blocks: ['weekday', 'category', 'block_id', 'label', 'minutes', 'short_minutes', 'task_ids', 'chain', 'splittable', 'voice', 'skip_on_travel', 'intensity', 'priority', 'order'],
    Schedule_Durations: ['key', 'region', 'minutes', 'note'],
    Schedule_Plan: ['date', 'category', 'block_id', 'minutes', 'short', 'rest', 'note', 'updated_by', 'updated_at'],
    Plan_Days: ['date', 'region', 'region_source', 'wake', 'decided_at'],
    Venues: ['region', 'label', 'gym', 'shower', 'note'],
    Expenses: ['date', 'kind', 'amount', 'note']
  };
  // 曜日の予定には入らず、記録タブの「メニューを追加」だけで選べる種目は weekday を 7 にする
  var EXTRA_WEEKDAY = 7;
  // 有酸素マシンは時間（分）か距離（km）のどちらかで記録できるよう、2 行に分ける
  var EXTRA_ONLY_MENU = [
    ['shoulder', 'ショルダープレス', { weight: null, reps: 10, sets: 3 }],
    ['dips', 'ディップス', { reps: 10, sets: 3 }],
    ['bike', 'サイクリングマシン（時間）', { minutes: 30 }],
    ['bike_km', 'サイクリングマシン（距離）', { km: 10 }],
    ['run', 'ランニングマシン（時間）', { minutes: 20 }],
    ['run_km', 'ランニングマシン（距離）', { km: 3 }]
  ];
  function seedTrainingMenu() {
    var rows = [];
    function add(d, c, id, n, t) { rows.push([d, c, id, n, JSON.stringify(t)]); }
    [['words', 'パス単準1級', { words: 100 }], ['listen', 'リスニング＋復習', { listen: 11 }], ['shadow', 'シャドーイング', { shadow: 10 }], ['speak', '英会話', { speak: 15 }]]
      .forEach(function (t) { add(-1, 'english', t[0], t[1], t[2]); });
    var chest = ['chest', 'チェストプレス', { weight: null, reps: 10, sets: 3 }], lat = ['lat', 'ラットプルダウン', { weight: null, reps: 10, sets: 3 }], plank = ['plank', 'プランク', { seconds: 30, sets: 3 }];
    var gym = [
      [['walk', '軽いウォーキング', { minutes: 20 }]],
      [chest, lat, ['push', '腕立て伏せ', { reps: 10, sets: 2 }], plank],
      [['cardio', '有酸素運動', { minutes: 40 }]],
      [['leg', 'レッグプレス', { weight: null, reps: 12, sets: 3 }], ['calf', 'カーフレイズ', { reps: 20, sets: 3 }], ['squat', '自重スクワット', { reps: 15, sets: 3 }], plank],
      [['cardio', '有酸素運動', { minutes: 40 }]],
      [chest, lat, ['leg', 'レッグプレス', { weight: null, reps: 10, sets: 3 }], ['calf', 'カーフレイズ', { reps: 20, sets: 2 }], plank],
      [['cardio', '有酸素運動', { minutes: 60 }]]
    ];
    gym.forEach(function (ts, d) { ts.forEach(function (t) { add(d, 'gym', t[0], t[1], t[2]); }); });
    add(-1, SUPPLEMENT, 'supplement', 'サプリメント', { taken: 1 });
    EXTRA_ONLY_MENU.forEach(function (t) { add(EXTRA_WEEKDAY, 'gym', t[0], t[1], t[2]); });
    return rows;
  }
  function seedScheduleBlocks() {
    // weekday, category, block_id, label, minutes, short_minutes, task_ids, chain, splittable, voice, skip_on_travel, intensity, priority, order
    var g = [[0, '軽いウォーキング', 20, 'walk', 'rest'], [1, '上半身＋体幹', 45, 'chest,lat,push,plank', 'strength'], [2, '有酸素', 40, 'cardio', 'cardio'],
      [3, '下半身＋体幹', 45, 'leg,calf,squat,plank', 'strength'], [4, '有酸素', 40, 'cardio', 'cardio'], [5, '全身筋トレ', 50, 'chest,lat,leg,calf,plank', 'strength'], [6, '長時間有酸素', 60, 'cardio', 'cardio']];
    var rows = g.map(function (x) { return [x[0], 'gym', 'gym', x[1], x[2], 20, x[3], 'gym', false, false, false, x[4], 1, 1]; });
    rows.push([-1, 'english', 'listen_shadow', 'リスニング11問＋復習→シャドーイング', 35, 20, 'listen,shadow', '', false, false, false, '', 2, 2]);
    rows.push([-1, 'english', 'speak', '英会話（ChatGPT 音声）', 15, 10, 'speak', '', false, true, false, '', 3, 3]);
    rows.push([-1, 'english', 'words', '英単語100語', 15, 0, 'words', '', true, false, true, '', 4, 4]);
    return rows;
  }
  function seedDurations() {
    return [['gym_overhead', '東京', 60, 'ジムへの移動＋シャワーへの移動＋シャワー・着替え＋オフィスへ'], ['gym_overhead', '愛知', 40, 'ジムへの移動＋帰宅＋入浴'],
      ['bath_only', '東京', 45, 'ジムを休む日のシャワーだけ'], ['bath_only', '愛知', 0, '自宅で入浴（予定に入れない）']];
  }

  var api = {
    HEADERS: HEADERS, SUPPLEMENT: SUPPLEMENT, seedTrainingMenu: seedTrainingMenu, EXTRA_WEEKDAY: EXTRA_WEEKDAY, EXTRA_ONLY_MENU: EXTRA_ONLY_MENU, seedScheduleBlocks: seedScheduleBlocks, seedDurations: seedDurations,
    REGIONS: REGIONS, rowsToObjects: rowsToObjects, regionEnds: regionEnds, findTravel: findTravel, guessRegion: guessRegion, regionOrder: regionOrder, nextRegion: nextRegion, prevRegionOf: prevRegionOf,
    subtract: subtract, fit: fit, blocksForDay: blocksForDay, applyPlan: applyPlan, duration: duration, chainMinutes: chainMinutes,
    placeHabits: placeHabits, recordDay: recordDay, closingDay: closingDay, shiftYmd: shiftYmd, meets: meets, dayStats: dayStats, rate: rate, totals: totals, isExtra: isExtra, baseId: baseId, formulaLike: formulaLike, extraId: extraId, extraChoices: extraChoices, planLogWrites: planLogWrites, safeJson: safeJson, hhmm: hhmm
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FF_CORE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
