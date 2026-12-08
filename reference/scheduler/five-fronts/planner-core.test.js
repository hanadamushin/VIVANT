// 実行: TZ=Asia/Tokyo node reference/scheduler/five-fronts/planner-core.test.js
// 架空の予定で planner-core.js の主要な挙動を確かめる（本人の実データは使わない）。
'use strict';
const assert = require('node:assert/strict');
const P = require('./planner-core.js');

const projects = [
  { id: 'projA', name: 'PJ-A', short: 'PJ-A', weeklyTarget: 20, place: '' },
  { id: 'eiken', name: '英語（英検準1級）', short: '英語', weeklyTarget: 3, place: '' },
  { id: 'gym', name: '運動', short: '運動', weeklyTarget: 3, place: 'chocoZAP' }
];
const day = new Date(2030, 0, 9); // 2030-01-09（水）
const ev = (summary, s, e, description) => ({ summary, description, start: { dateTime: `2030-01-09T${s}:00+09:00` }, end: { dateTime: `2030-01-09T${e}:00+09:00` } });

// カテゴリの読み取り
assert.equal(P.plannerFrontOfSummary('[暫定][英語] 音読25分', projects), 'eiken');
assert.equal(P.plannerFrontOfSummary('[確定][PJ-A] 作業枠', projects), 'projA');
assert.equal(P.plannerFrontOfSummary('[英検] 単語', projects), 'eiken'); // 別名
assert.equal(P.plannerFrontOfSummary('打ち合わせ', projects), null);

// 自動配置は「埋まっている時間」に数えない
const events = [
  ev('MTG', '13:00', '14:00'),
  ev('[暫定][英語] 音読25分', '15:00', '15:25', 'LifeManager自動配置'),
  { summary: '祝日', start: { date: '2030-01-09' } }
];
assert.deepEqual(P.plannerBusy(day, events).map(b => [b.s, b.e]), [[780, 840]]);

// 空き枠: 起床 9:00 + 準備45分 = 9:45 から、MTG の前後15分を空けて 0:30 まで
assert.deepEqual(P.plannerWindows(day, events, 9 * 60), [[585, 765], [855, 1470]]);

// 暫定枠の読み取り
assert.deepEqual(P.plannerDrafts(day, events, projects).map(d => [d.s, d.e, d.front]), [[900, 925, 'eiken']]);

// 検証: 空き枠に切り詰め、存在しない前線と短すぎるものを捨てる
const wins = P.plannerWindows(day, events, 9 * 60);
const v = P.plannerValidate({ blocks: [
  { start: '09:30', end: '11:00', front: 'projA', title: 'A' }, // 9:45 に切り詰め
  { start: '10:30', end: '12:00', front: 'eiken', title: 'B' },  // 前と重なる分をずらす
  { start: '12:40', end: '12:50', front: 'eiken', title: 'C' },  // 12:45 までに切って 5 分 → 捨てる
  { start: '16:00', end: '17:00', front: 'nope', title: 'D' }    // 存在しない前線 → 捨てる
] }, wins, projects);
assert.deepEqual(v.map(b => [b.s, b.e, b.front]), [[585, 660, 'projA'], [660, 720, 'eiken']]);

// 週の残り: 前日までの [確定] だけを数える
const weekEvents = [
  { summary: '[確定][PJ-A] 作業枠', description: 'LifeManager自動配置', start: { dateTime: '2030-01-07T10:00:00+09:00' }, end: { dateTime: '2030-01-07T12:00:00+09:00' } },
  { summary: '[暫定][PJ-A] 作業枠', description: 'LifeManager自動配置', start: { dateTime: '2030-01-08T10:00:00+09:00' }, end: { dateTime: '2030-01-08T12:00:00+09:00' } }
];
const rem = P.plannerWeekRemain(day, weekEvents, projects);
assert.deepEqual(rem.projA, { remainMin: 1080, usedMin: 120, perDayMin: 216 }); // 水曜は残り5日

// fallback: 場所の制約がある前線（gym）には置かない
const fb = P.plannerFallback([[600, 780]], rem, projects);
assert.ok(fb.blocks.length > 0 && fb.blocks.every(b => b.front !== 'gym'));

// 置き換え対象: 当日 0:00〜翌 0:30 に始まる自動配置のみ
assert.equal(P.plannerReplaceTargets(day, events).length, 1);

// 24 時を過ぎるブロックの日付
const ce = P.plannerToCreateEvent(day, { s: 1440, e: 1470, title: '読書' }, projects[1], '', '9');
assert.equal(ce.startTime, '2030-01-10T00:00:00');
assert.equal(ce.summary, '[確定][英語] 読書');

console.log('planner-core: all tests passed');
