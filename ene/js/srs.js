/* Eñe 西语单词 —— 复习安排（间隔重复，类似 Leitner 盒子）
 *
 * 现在的学法是“只看不考”：App 只调用 view()。
 * 每个词有一个“盒子号” box：
 *   box 1..8   = 下次间隔 1、3、7、14、30、60、120、240 天
 *   每看一次（按“下一个”）：box + 1，到期日 = 今天 + 新盒子的间隔；没有降级
 *   box 0      = 旧版留下的“看过还没测”（今天到期）
 *   easy=true  = 旧版的“太简单”，不再复习（算已掌握）
 * 已掌握 = box ≥ 4（间隔 ≥ 14 天），或者 easy
 * answer()/markSeen() 是旧版自测用的，保留着以免旧数据出问题，现在页面不再调用。
 */
(function () {
  'use strict';
  var Ene = (window.Ene = window.Ene || {});
  var Store = Ene.Store, T = Ene.time, Data = Ene.Data;

  var INTERVALS = [1, 3, 7, 14, 30, 60, 120, 240];
  var MAX_BOX = INTERVALS.length;
  var MASTER_BOX = 4;

  function rec(id) { return Store.getWord(id); }

  function isSeen(r) { return !!r; }
  function isMastered(r) { return !!r && (r.easy === true || (r.box || 0) >= MASTER_BOX); }
  function isDue(r, today) {
    return !!r && !r.easy && typeof r.due === 'string' && r.due <= (today || T.today());
  }

  function newRec() {
    return { box: 0, due: T.today(), seen: T.now(), lastReview: null, reps: 0, lapses: 0, easy: false };
  }

  // 第一次看到新词时调用
  function markSeen(id) {
    if (rec(id)) return false;
    Store.setWord(id, newRec());
    Store.logStudy(0, 1);
    return true;
  }

  /* grade: 'again' 还不熟 | 'good' 记住了 | 'easy' 太简单
   * opts.retry = 这个词本轮已经答错过（这次“记住了”不再升级，保持明天复习） */
  function answer(id, grade, opts) {
    opts = opts || {};
    var today = T.today();
    var r = rec(id);
    var isNew = false;
    if (!r) { r = newRec(); isNew = true; }
    r = JSON.parse(JSON.stringify(r));

    if (grade === 'easy') {
      r.easy = true;
      r.box = MAX_BOX;
      r.due = null;
    } else if (grade === 'again') {
      if ((r.box || 0) > 0) r.lapses = (r.lapses || 0) + 1;
      r.easy = false;
      r.box = 1;
      r.due = T.addDays(today, 1);
    } else { // good
      r.easy = false;
      if (opts.retry) {
        r.box = 1;
        r.due = T.addDays(today, INTERVALS[0]);
      } else {
        r.box = Math.min((r.box || 0) + 1, MAX_BOX);
        r.due = T.addDays(today, INTERVALS[r.box - 1]);
      }
    }
    r.reps = (r.reps || 0) + 1;
    r.lastReview = T.now();
    Store.setWord(id, r);
    Store.logStudy(1, isNew ? 1 : 0);
    return r;
  }

  /* 只看不考：每看一次（按“下一个”）就升一格。
   * 新词第一次看 → 盒子 1，明天；之后 3、7、14、30、60、120、240 天。没有降级。 */
  function view(id) {
    var today = T.today();
    var r = rec(id);
    var isNew = !r;
    r = r ? JSON.parse(JSON.stringify(r)) : newRec();
    if (!r.easy) {
      r.box = Math.min((r.box || 0) + 1, MAX_BOX);
      r.due = T.addDays(today, INTERVALS[r.box - 1]);
    }
    r.reps = (r.reps || 0) + 1;
    r.lastReview = T.now();
    Store.setWord(id, r);
    Store.logStudy(1, isNew ? 1 : 0);
    return r;
  }

  /* 扇贝式：一个词在这一轮“完成”时调用一次
   *   'up'        复习词，第一次就认识（没看提示）→ 升一格
   *   'again'     复习词，这一轮不熟过 → 回到盒子 1（明天），lapses + 1
   *   'new'       新词（第一次没认出来，但后来没再错）→ 盒子 1（明天）
   *   'newMissed' 新词，这一轮不熟过 → 盒子 1（明天），lapses + 1
   *   'newKnown'  新词，第一次就认识（本来就会）→ 盒子 3（7 天后）
   *   'keep'      还没到期、被每日混合复习抽到的词，答对了 → 盒子和到期日都不变（不提前升格） */
  function grade(id, outcome) {
    var today = T.today();
    var r = rec(id);
    var isNew = !r;
    r = r ? JSON.parse(JSON.stringify(r)) : newRec();
    if (outcome === 'again' || outcome === 'newMissed') {
      r.easy = false;
      r.box = 1;
      r.lapses = (r.lapses || 0) + 1;
    } else if (outcome === 'newKnown') {
      r.box = 3;
    } else if (outcome === 'new') {
      r.box = 1;
    } else if (outcome === 'keep') {
      // 不动盒子和到期日
    } else if (!r.easy) {
      r.box = Math.min((r.box || 0) + 1, MAX_BOX);
    }
    if (!r.easy && outcome !== 'keep') r.due = T.addDays(today, INTERVALS[Math.max(1, r.box) - 1]);
    r.reps = (r.reps || 0) + 1;
    r.lastReview = T.now();
    Store.setWord(id, r);
    Store.logStudy(1, isNew ? 1 : 0);
    return r;
  }

  // 不熟的词：错过至少一次，而且还在盒子 1–2
  function weakCount() {
    var n = 0;
    Data.order.forEach(function (id) {
      var r = rec(id);
      if (r && !r.easy && (r.lapses || 0) >= 1 && (r.box || 0) <= 2) n++;
    });
    return n;
  }

  // 今天到期的词（只算现在有数据的词），最早到期的排前面
  function dueIds(today, unitId) {
    today = today || T.today();
    var list = [];
    var ids = unitId ? (Data.unit(unitId) || { words: [] }).words.map(function (w) { return w.id; }) : Data.order;
    for (var i = 0; i < ids.length; i++) {
      var r = rec(ids[i]);
      if (isDue(r, today)) list.push({ id: ids[i], due: r.due, i: i });
    }
    list.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : a.i - b.i; });
    return list.map(function (x) { return x.id; });
  }

  // 还没学过的词，按单元顺序
  // 不指定单元时（每天的“开始学习”）：只从现在选的课本里拿，跳过专业场景单元
  // （别的书里已经学过的同一个词不会再当新词）
  function currentBook() { return Data.book(Store.settings().book); }
  function newIds(limit, unitId) {
    var out = [];
    var ids = unitId ? (Data.unit(unitId) || { words: [] }).words.map(function (w) { return w.id; }) : currentBook().order;
    for (var i = 0; i < ids.length && out.length < limit; i++) {
      if (rec(ids[i])) continue;
      if (!unitId) { var w = Data.word(ids[i]); if (w && w.unit && w.unit.pro) continue; }
      out.push(ids[i]);
    }
    return out;
  }

  /* ---------- 每日混合复习（2026-11-29 用户：复习要混在一起，一天复习词库里的几个词） ----------
   * 每天固定一组 DAILY_N 个，从学过的词里挑：
   *   1. 先放到期的词（最早到期的先放）；
   *   2. 不够就从学过的词里随机补（越不熟越容易抽到；今天刚学 / 刚复习过的不抽）；
   *   3. 全部打乱顺序（不同单元、不同课本混在一起）。
   * 这一组当天不变（存在 localStorage，中途退出下次接着做），做完的记在 done 里。 */
  var DAILY_N = 20, DAY_KEY = 'ene-review-day';
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  // 按权重随机挑 n 个（不重复）
  function pickWeighted(cands, n) {
    var out = [], c = cands.slice();
    while (out.length < n && c.length) {
      var sum = 0, k;
      for (k = 0; k < c.length; k++) sum += c[k].w;
      var x = Math.random() * sum;
      for (k = 0; k < c.length - 1; k++) { x -= c[k].w; if (x < 0) break; }
      out.push(c[k].id); c.splice(k, 1);
    }
    return out;
  }
  // 混合一组：n 个，exclude = 不要的词 { id: 1 }
  function buildMix(n, exclude) {
    var today = T.today();
    exclude = exclude || {};
    var due = dueIds(today).filter(function (id) { return !exclude[id] && Data.word(id); }).slice(0, n);
    var taken = {}; due.forEach(function (id) { taken[id] = 1; });
    var cands = [];
    Data.order.forEach(function (id) {
      if (taken[id] || exclude[id] || !Data.word(id)) return;
      var r = rec(id);
      if (!r || r.easy) return;
      if (r.lastReview && T.dayKey(r.lastReview) === today) return; // 今天刚学 / 刚复习过
      cands.push({ id: id, w: (1 + (r.lapses || 0)) / ((r.box || 0) + 1) });
    });
    return shuffle(due.concat(pickWeighted(cands, n - due.length)));
  }
  function readDay() {
    try { var d = JSON.parse(localStorage.getItem(DAY_KEY) || 'null'); if (d && d.date === T.today() && Array.isArray(d.ids)) return d; } catch (e) {}
    return null;
  }
  function saveDay(d) { try { localStorage.setItem(DAY_KEY, JSON.stringify(d)); } catch (e) {} }
  // 今天这一组：{ ids, total, done, left: [还没做的 id] }
  function daily() {
    var d = readDay();
    if (!d) {
      d = { date: T.today(), ids: buildMix(DAILY_N), done: [] };
      if (d.ids.length) saveDay(d); // 还没学过词时不存，学了以后再生成
    }
    var ids = d.ids.filter(function (id) { return !!Data.word(id); });
    var left = ids.filter(function (id) { return d.done.indexOf(id) < 0; });
    return { ids: ids, total: ids.length, done: ids.length - left.length, left: left };
  }
  // 今天这一组里的某个词做完了
  function dailyDone(id) {
    var d = readDay();
    if (d && d.ids.indexOf(id) >= 0 && d.done.indexOf(id) < 0) { d.done.push(id); saveDay(d); }
  }
  // 今天这一组做完以后“再来一组”：另外混合 DAILY_N 个（不和今天这一组重复）
  function extraMix() {
    var d = readDay(), ex = {};
    if (d) d.ids.forEach(function (id) { ex[id] = 1; });
    return buildMix(DAILY_N, ex);
  }
  function learnedCount() {
    var n = 0;
    Data.order.forEach(function (id) { var r = rec(id); if (r && !r.easy) n++; });
    return n;
  }

  function newToday() { return Store.getLog().newWords; }
  function newLeftToday() { return Math.max(0, Store.settings().newPerDay - newToday()); }

  function unitStats(unit) {
    var s = { total: unit.words.length, seen: 0, mastered: 0, due: 0 };
    var today = T.today();
    unit.words.forEach(function (w) {
      var r = rec(w.id);
      if (!r) return;
      s.seen++;
      if (isMastered(r)) s.mastered++;
      if (isDue(r, today)) s.due++;
    });
    return s;
  }

  function totals() {
    var t = { seen: 0, mastered: 0 };
    Data.order.forEach(function (id) {
      var r = rec(id);
      if (!r) return;
      t.seen++;
      if (isMastered(r)) t.mastered++;
    });
    return t;
  }

  // 每个盒子里有几个词（复习页用）
  function boxCounts() {
    var c = { learning: 0, easy: 0, boxes: [] };
    for (var b = 0; b < MAX_BOX; b++) c.boxes.push(0);
    Data.order.forEach(function (id) {
      var r = rec(id);
      if (!r) return;
      if (r.easy) c.easy++;
      else if (!r.box) c.learning++;
      else c.boxes[Math.min(r.box, MAX_BOX) - 1]++;
    });
    return c;
  }

  // 0 新词 / 1 学习中 / 2 记得一些 / 3 已掌握（单词列表里的小圆点）
  function level(id) {
    var r = rec(id);
    if (!r) return 0;
    if (isMastered(r)) return 3;
    if ((r.box || 0) >= 2) return 2;
    return 1;
  }

  Ene.SRS = {
    INTERVALS: INTERVALS,
    MASTER_BOX: MASTER_BOX,
    isSeen: isSeen,
    isMastered: isMastered,
    isDue: isDue,
    view: view,
    grade: grade,
    weakCount: weakCount,
    markSeen: markSeen,
    answer: answer,
    dueIds: dueIds,
    newIds: newIds,
    DAILY_N: DAILY_N,
    daily: daily,
    dailyDone: dailyDone,
    extraMix: extraMix,
    learnedCount: learnedCount,
    currentBook: currentBook,
    // 一本书的进度：总词数、学过、掌握
    bookStats: function (b) {
      var s = { total: b.order.length, seen: 0, mastered: 0 };
      b.order.forEach(function (id) { var r = rec(id); if (!r) return; s.seen++; if (isMastered(r)) s.mastered++; });
      return s;
    },
    newToday: newToday,
    newLeftToday: newLeftToday,
    unitStats: unitStats,
    totals: totals,
    boxCounts: boxCounts,
    level: level
  };
})();
