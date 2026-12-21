// node --test app/five-fronts/core.test.js   （Node.js 18+、依存なし。データはすべて架空）
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./core.js');

const blocksRows = C.rowsToObjects([C.HEADERS.Schedule_Blocks, ...C.seedScheduleBlocks()]);
const durations = C.rowsToObjects([C.HEADERS.Schedule_Durations, ...C.seedDurations()]);
const venues = [{ region: '東京', gym: 'ジムA', shower: 'シャワーA' }, { region: '愛知', gym: 'ジムB', shower: '' }];
const H = (h, m = 0) => h * 60 + m;
const fmt = p => p.placed.map(x => `${C.hhmm(x.s)}-${C.hhmm(x.e)} ${x.blockId}`);

test('初期メニュー: 曜日別のジム＋毎日の英語', () => {
  const mon = C.blocksForDay(1, blocksRows);
  assert.deepEqual(mon.map(b => b.id), ['gym', 'listen_shadow', 'speak', 'words']);
  assert.equal(mon[0].minutes, 45);
  assert.equal(C.blocksForDay(6, blocksRows)[0].minutes, 60);
  assert.equal(C.blocksForDay(0, blocksRows)[0].label, '軽いウォーキング');
});

test('東京: ジム45分＋移動・シャワー60分を18時以降に切れ目なく置き、英語は残りへ', () => {
  const p = C.placeHabits({ wins: [[H(10, 45), H(12)], [H(18, 15), H(24, 30)]], region: '東京', blocks: C.blocksForDay(1, blocksRows), durations, venues });
  assert.deepEqual(fmt(p), ['10:45-11:20 listen_shadow', '11:20-11:35 speak', '11:35-11:50 words', '18:15-20:00 gym']);
  assert.match(p.placed[3].title, /ジムA→シャワーA/);
  assert.equal(p.notes.length, 0);
});

test('愛知: 移動・入浴は40分', () => {
  const p = C.placeHabits({ wins: [[H(19), H(24, 30)]], region: '愛知', blocks: C.blocksForDay(1, blocksRows).slice(0, 1), durations, venues });
  assert.equal(p.placed[0].e - p.placed[0].s, 85);
  assert.match(p.placed[0].title, /帰宅・入浴/);
});

test('時間が足りなければ短縮 → それでも無理なら東京はシャワーだけ確保', () => {
  const gym = C.blocksForDay(1, blocksRows).slice(0, 1);
  const short = C.placeHabits({ wins: [[H(22), H(23, 30)]], region: '東京', blocks: gym, durations, venues });
  assert.equal(short.placed[0].e - short.placed[0].s, 80); // 20 + 60
  assert.ok(short.notes.some(n => /短縮/.test(n)));
  const bath = C.placeHabits({ wins: [[H(23, 30), H(24, 30)]], region: '東京', blocks: gym, durations, venues });
  assert.equal(bath.placed[0].blockId, 'bath');
});

test('就寝目安を越えない／入らなければ無理に置かない', () => {
  const p = C.placeHabits({ wins: [[H(24), H(24, 30)]], region: '愛知', blocks: C.blocksForDay(1, blocksRows).slice(0, 1), durations, venues });
  assert.equal(p.placed.length, 0);
  assert.ok(p.notes[0].includes('置かない'));
});

test('拠点「その他」ではジムを置かない', () => {
  const p = C.placeHabits({ wins: [[H(18), H(24)]], region: 'その他', blocks: C.blocksForDay(2, blocksRows).slice(0, 1), durations, venues });
  assert.equal(p.placed.length, 0);
});

test('移動日: ジムは到着後、英単語は移動中に回す', () => {
  const busy = [{ title: '東京→名古屋 新幹線', s: H(17), e: H(19) }];
  const p = C.placeHabits({ wins: [[H(11), H(16, 45)], [H(19, 15), H(24, 30)]], busy, region: '東京→愛知', blocks: C.blocksForDay(3, blocksRows), durations, venues });
  const gym = p.placed.find(x => x.blockId === 'gym');
  assert.ok(gym.s >= H(19));
  assert.match(gym.title, /帰宅・入浴/);
  assert.ok(!p.placed.some(x => x.blockId === 'words'));
});

test('発声を伴う英会話は 8:00〜23:00 に限る', () => {
  const sp = C.blocksForDay(1, blocksRows).filter(b => b.id === 'speak');
  const p = C.placeHabits({ wins: [[H(23, 10), H(24, 30)]], region: '東京', blocks: sp, durations, venues });
  assert.equal(p.placed.length, 0);
});

test('分割できる英単語は 1 枠に入らなければ 2 つに分ける', () => {
  const w = C.blocksForDay(1, blocksRows).filter(b => b.id === 'words').map(b => ({ ...b, minutes: 30 }));
  const p = C.placeHabits({ wins: [[H(10), H(10, 15)], [H(12), H(12, 15)]], region: '愛知', blocks: w, durations, venues });
  assert.deepEqual(fmt(p), ['10:00-10:15 words', '12:00-12:15 words']);
});

test('Schedule_Plan: 休み・短縮・時間の上書き', () => {
  const plan = C.rowsToObjects([C.HEADERS.Schedule_Plan,
    ['2026-12-14', 'gym', '', '', '', 'TRUE', '', 'chatgpt', ''],
    ['2026-12-15', 'gym', '', '', 'TRUE', '', '', 'chatgpt', ''],
    ['2026-12-16', 'gym', '', 30, '', '', '', '本人', '']]);
  const b = C.blocksForDay(1, blocksRows);
  assert.ok(!C.applyPlan(b, plan, '2026-12-14').blocks.some(x => x.id === 'gym'));
  assert.equal(C.applyPlan(b, plan, '2026-12-15').blocks[0].minutes, 20);
  assert.equal(C.applyPlan(b, plan, '2026-12-16').blocks[0].minutes, 30);
});

test('拠点の推定: 移動予定の向き、なければ前日の到着地', () => {
  assert.equal(C.guessRegion('東京', [{ title: '東京→名古屋', s: 0, e: 1 }]), '東京→愛知');
  assert.equal(C.guessRegion('愛知', [{ title: '名古屋→東京 のぞみ', s: 0, e: 1 }]), '愛知→東京');
  assert.equal(C.guessRegion('東京→愛知', []), '愛知');
  assert.equal(C.guessRegion('', []), 'その他');
});

test('拠点の候補: 前日と同じ場所が最初、次がそこからの移動', () => {
  assert.deepEqual(C.regionOrder('東京').main, ['東京', '東京→愛知']);
  assert.deepEqual(C.regionOrder('愛知').main, ['愛知', '愛知→東京']);
  assert.deepEqual(C.regionOrder('東京→愛知').main, ['愛知', '愛知→東京']); // 移動日の翌日は到着地から
  assert.equal(C.regionOrder('その他').order[0], 'その他');
  assert.deepEqual(C.regionOrder('').main, C.REGIONS);
  assert.equal(C.nextRegion('', '愛知'), '愛知');
  assert.equal(C.nextRegion('愛知', '愛知'), '愛知→東京');
  // どの前日でも、タップを続ければ全候補を 1 周する
  ['', ...C.REGIONS].forEach(p => { let r = ''; const seen = []; for (let i = 0; i < C.REGIONS.length; i++) { r = C.nextRegion(r, p); seen.push(r); }
    assert.equal(new Set(seen).size, C.REGIONS.length); assert.equal(C.nextRegion(r, p), seen[0]); });
  const pd = [{ date: '2026-12-20', region: '東京→愛知' }, { date: '2026-12-18', region: '東京' }, { date: '2026-12-22', region: '東京' }];
  assert.equal(C.prevRegionOf(pd, '2026-12-21', ''), '東京→愛知');
  assert.equal(C.prevRegionOf(pd, '2026-12-20', ''), '東京'); // 間の日が未定なら、その前に決めた日
  assert.equal(C.prevRegionOf(pd, '2027-01-10', '愛知'), '愛知');
});

test('集計: 未記録は分母に入れない、休養日の運動も入れない', () => {
  const log = C.rowsToObjects([C.HEADERS.Daily_Log,
    ['2026-12-14', 'words', 'english', '', 'done', '{"words":100}', '{"words":100}', '', 'FALSE', ''],
    ['2026-12-14', 'listen', 'english', '', 'modified', '{"listen":11}', '{"listen":8}', '', 'FALSE', ''],
    ['2026-12-14', 'speak', 'english', '', 'pending', '{"speak":15}', '', '', 'FALSE', ''],
    ['2026-12-14', 'cardio', 'gym', '', 'missed', '{"minutes":40}', '{"minutes":0}', '', 'TRUE', ''],
    ['2026-12-15', 'cardio', 'gym', '', 'done', '{"minutes":40}', '{"minutes":40}', '上野', 'FALSE', ''],
    ['2026-12-16', 'words', 'english', '', 'pending', '{"words":100}', '', '', 'FALSE', '']]);
  const st = C.dayStats(log);
  assert.deepEqual([st['2026-12-14'].done, st['2026-12-14'].total], [1, 2]);
  assert.equal(st['2026-12-16'].total, 0);
  const r = C.rate(st, '2026-12-14', '2026-12-16');
  assert.deepEqual([r.done, r.total, r.days], [2, 3, 2]);
  const t = C.totals(log);
  assert.deepEqual([t.words, t.listen, t.cardio, t.trainingDays], [100, 8, 40, 1]);
});

test('記録日は 0:00 ではなく「寝る」で切り替わる', () => {
  const at = (d, h, m = 0) => { const [y, mo, dd] = d.split('-').map(Number); return new Date(y, mo - 1, dd, h, m); };
  // 1/1 の夜、まだ寝るを押していない（最後に締めたのは 12/31）
  assert.equal(C.recordDay('2026-12-31', at('2027-01-01', 23)), '2027-01-01');
  // 日付が変わって 1/2 の 1:30。寝るを押すまでは 1/1 のまま
  assert.equal(C.recordDay('2026-12-31', at('2027-01-02', 1, 30)), '2027-01-01');
  // 1/2 の 2:00 に寝るを押した（対象日 1/2 → 1/1 を締める）
  assert.equal(C.closingDay('2027-01-02'), '2027-01-01');
  assert.equal(C.recordDay('2027-01-01', at('2027-01-02', 2, 1)), '2027-01-02');
  // 1/1 の 23:30 に「明日」を対象に寝るを押した場合も、その時点で 1/2 に切り替わる
  assert.equal(C.recordDay(C.closingDay('2027-01-02'), at('2027-01-01', 23, 31)), '2027-01-02');
  // 押し忘れが続いても、前日より前にはさかのぼらない
  assert.equal(C.recordDay('2026-12-25', at('2027-01-03', 13)), '2027-01-02');
  // 寝るの記録がない: 5:00 前は前日、以降は今日
  assert.equal(C.recordDay(null, at('2027-01-02', 3)), '2027-01-01');
  assert.equal(C.recordDay(null, at('2027-01-02', 9)), '2027-01-02');
});

test('初期シートの見出しは VIVANT の既存シートと同じ', () => {
  assert.deepEqual(C.HEADERS.Daily_Log, ['date', 'task_id', 'category', 'name', 'status', 'target_json', 'actual_json', 'location', 'rest', 'updated_at']);
  assert.equal(C.seedTrainingMenu().filter(r => r[0] === 5).length, 5);
});

test('追加メニュー: id の振り方・選択肢・集計', () => {
  assert.equal(C.extraId('cardio', ['cardio']), 'x_cardio');
  assert.equal(C.extraId('cardio', ['x_cardio']), 'x_cardio_2');
  assert.equal(C.extraId('cardio', ['x_cardio', 'x_cardio_2']), 'x_cardio_3');
  assert.equal(C.baseId('x_cardio_2'), 'cardio');
  assert.equal(C.isExtra('cardio'), false);
  // 書き込んだ id がスプレッドシートで数式にならない（+chest は #NAME? になった）
  ['chest', 'leg', 'abs'].forEach(b => { const id = C.extraId(b, []); assert.equal(C.formulaLike(id), false); assert.equal(C.baseId(id), b); });
  assert.equal(C.formulaLike('+chest'), true);
  assert.equal(C.formulaLike('-5'), false);
  const menu = C.rowsToObjects([C.HEADERS.Training_Menu, ...C.seedTrainingMenu().map(r => r.map(String))]);
  const ch = C.extraChoices(menu, 'gym');
  assert.deepEqual(ch.find(c => c.id === 'cardio').weekdays, [2, 4, 6]);
  assert.equal(ch.filter(c => c.id === 'plank').length, 1);
  assert.equal(C.extraChoices(menu, 'english').length, 0); // 毎日の種目は追加の対象外
  const log = C.rowsToObjects([C.HEADERS.Daily_Log,
    ['2026-12-14', 'walk', 'gym', 'w', 'done', '{"minutes":20}', '{"minutes":20}', '', 'FALSE', ''],
    ['2026-12-14', 'x_cardio', 'gym', 'c', 'done', '{"minutes":40}', '{"minutes":40}', '', 'FALSE', ''],
    ['2026-12-14', 'x_leg', 'gym', 'l', 'pending', '{"reps":10}', '', '', 'FALSE', ''],
    ['2026-12-14', 'x_push', 'gym', 'p', 'removed', '{"reps":10}', '', '', 'FALSE', '']]);
  const st = C.dayStats(log)['2026-12-14'];
  assert.deepEqual([st.done, st.total, st.pending], [1, 1, 0]); // 追加分は分母にも未記録にも入れない
  assert.equal(C.totals(log).cardio, 60); // 累計には入れる
});

test('Daily_Log の書き込みは task_id で照合し、新しい行は末尾に足す', () => {
  const sheet = [C.HEADERS.Daily_Log,
    ['2026-12-14', 'walk'], ['2026-12-14', 'words'], ['2026-12-15', 'walk'], ['2026-12-14', 'x_cardio']];
  const rows = [['2026-12-14', 'walk', 'gym'], ['2026-12-14', 'x_cardio', 'gym'], ['2026-12-14', 'x_leg', 'gym'], ['2026-12-14', 'words', 'english']];
  const w = C.planLogWrites(sheet, '2026-12-14', rows);
  assert.deepEqual(w.updates.map(u => [u.start, u.values.map(v => v[1])]), [[2, ['walk', 'words']], [5, ['x_cardio']]]);
  assert.deepEqual(w.appends.map(v => v[1]), ['x_leg']);
  assert.deepEqual(w.orphans, []);
  assert.deepEqual(C.planLogWrites(sheet, '2026-12-16', rows).appends.length, 4);
});

test('追加専用の種目（weekday 7）は曜日の予定に入らず、追加の候補には出る', () => {
  const menu = C.rowsToObjects([C.HEADERS.Training_Menu, ...C.seedTrainingMenu().map(r => r.map(String))]);
  for (let d = 0; d < 7; d++) assert.equal(menu.filter(r => (+r.weekday === -1 || +r.weekday === d) && r.task_id === 'dips').length, 0);
  const ch = C.extraChoices(menu, 'gym');
  ['shoulder', 'dips', 'bike', 'bike_km', 'run', 'run_km'].forEach(id => assert.ok(ch.find(c => c.id === id && c.extraOnly), id));
  assert.equal(ch[ch.length - 1].extraOnly, true);
  assert.equal(ch[0].extraOnly, false);
  assert.equal(C.baseId(C.extraId('bike_km', [])), 'bike_km');
  assert.equal(C.baseId(C.extraId('bike_km', ['x_bike_km'])), 'bike_km');
  const log = C.rowsToObjects([C.HEADERS.Daily_Log,
    ['2026-12-14', 'x_bike', 'gym', 'b', 'modified', '{"minutes":30}', '{"minutes":25}', '', 'FALSE', ''],
    ['2026-12-14', 'x_run_km', 'gym', 'r', 'done', '{"km":3}', '{"km":3}', '', 'FALSE', ''],
    ['2026-12-14', 'x_bike_km', 'gym', 'b', 'modified', '{"km":10}', '{"km":12.5}', '', 'FALSE', '']]);
  const tt = C.totals(log);
  assert.deepEqual([tt.cardio, tt.km, tt.trainingDays], [25, 15.5, 1]);
});

test('サプリメントは毎日の項目。達成率に入れず、飲んだ日数だけ数える', () => {
  const m = C.seedTrainingMenu().filter(r => r[1] === C.SUPPLEMENT);
  assert.deepEqual(m.map(r => [r[0], r[2]]), [[-1, 'supplement']]);
  const row = (d, st, a) => [d, 'supplement', 'supplement', 's', st, '{"taken":1}', a, '', 'FALSE', ''];
  const log = C.rowsToObjects([C.HEADERS.Daily_Log,
    ['2026-12-21', 'words', 'english', 'w', 'done', '{"words":100}', '{"words":100}', '', 'FALSE', ''],
    row('2026-12-21', 'missed', '{"taken":0}'), row('2026-12-22', 'done', '{"taken":1}'), row('2026-12-23', 'pending', '')]);
  const st = C.dayStats(log);
  assert.deepEqual([st['2026-12-21'].done, st['2026-12-21'].total, st['2026-12-21'].missed], [1, 1, 0]);
  assert.equal(C.rate(st, '2026-12-01', '2026-12-31').pct, 100);
  assert.equal(C.rate(st, '2026-12-01', '2026-12-31').days, 1);
  const tt = C.totals(log); assert.deepEqual([tt.supplementDays, tt.trainingDays, tt.words], [1, 0, 100]);
});

test('宮崎: 候補・推定・ジム', () => {
  assert.deepEqual(C.regionOrder('宮崎').main, ['宮崎', '東京', '愛知']);
  assert.deepEqual(C.regionOrder('東京').main, ['東京', '東京→愛知']); // 東京・愛知の候補は変わらない
  assert.deepEqual(C.regionOrder('愛知').main, ['愛知', '愛知→東京']);
  const ev = (title, s = 0, e = 1) => [{ title, s, e }];
  assert.equal(C.guessRegion('宮崎', []), '宮崎');
  assert.equal(C.guessRegion('東京', ev('東京→宮崎')), '宮崎'); // 以前は 東京→愛知 と推定していた
  assert.equal(C.guessRegion('宮崎', ev('宮崎→羽田')), '東京');
  assert.equal(C.guessRegion('宮崎', ev('宮崎→名古屋')), '愛知');
  const gym = C.blocksForDay(2, blocksRows).slice(0, 1);
  const p = C.placeHabits({ wins: [[H(18), H(24)]], region: '宮崎', blocks: gym, durations, venues });
  assert.equal(p.placed.length, 0); assert.match(p.notes[0], /宮崎/);
  // 帰る日は、到着前の空き時間にジムを置かない
  const q = C.placeHabits({ wins: [[H(12), H(18)], [H(20), H(24)]], busy: ev('宮崎→東京', H(18), H(20)), region: '東京', blocks: gym, durations, venues });
  assert.equal(q.placed.length, 1); assert.ok(q.placed[0].s >= H(20));
});
