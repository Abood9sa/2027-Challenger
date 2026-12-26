/* Challenger logic: pure functions only (no DOM). Loaded before app.js; also testable in Node.
 * @typedef {{id:string,weight:number,tag:string,kind:string}} Task
 * @typedef {{id:string,i:number,mi:number,hours:number,end:string,tasks:Task[]}} Week
 * @typedef {'standby'|'normal'|'drift'|'alarm'} TankState */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.ChallengerLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 864e5;
  const KEY_RE = /^(task|hours|note|cert|skill|field|review|resource|future|story)\.[a-zA-Z0-9_.-]{1,100}$/;
  const SKILL_RE = /^skill\.\d+\.\d+$/;
  const CERT_TAGS = ['N', 'H', 'S', 'C', 'T'];       // tasks that study for an exam
  const KEEP_TAGS = ['U', 'W'];                      // diploma and field training
  const THRESH = { low: 0.85, alarm: 0.5, overload: 1.4 };
  const STATE_LABEL = { standby: 'STANDBY', normal: 'NORMAL', drift: 'DRIFT LOW', alarm: 'ALARM' };
  const STAR = [
    ['situation', 'Situation', 'The generic context. What was happening?'],
    ['task', 'Task', 'What were you responsible for?'],
    ['action', 'Action', 'What did you do, step by step?'],
    ['result', 'Result', 'What changed? Add a number if you can.']];

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const isoMs = (d) => Date.parse(d + 'T00:00:00Z');
  const r1 = (x) => Math.round(x * 10) / 10;

  /* ---------- weeks, hours, TK-101 ---------- */
  const weekStart = (w) => new Date(isoMs(w.end) - 6 * DAY).toISOString().slice(0, 10);
  const phase = (w, t) => (t < weekStart(w) ? 'future' : t > w.end ? 'past' : 'current');
  const elapsed = (w, t) => clamp((isoMs(t) - isoMs(weekStart(w))) / DAY + 1, 1, 7) / 7;

  /** Achievement of one finished week: hours ratio when hours were logged, otherwise task completion. */
  function achievement(w, logged, isDone) {
    if (logged !== null && w.hours > 0) return { ratio: logged / w.hours, basis: 'hours' };
    const d = w.tasks.reduce((s, t) => s + t.weight, 0);
    if (d > 0) return { ratio: w.tasks.reduce((s, t) => s + (isDone(t) ? t.weight : 0), 0) / d, basis: 'tasks' };
    return { ratio: null, basis: 'none' };
  }

  /** TK-101: logged hours versus planned hours for the current month (week shown as a second reading). */
  function commitment(o) {
    const { weeks, getHours, todayISO: t } = o, isDone = o.isDone || (() => false);
    const empty = (reason, short) => ({ state: 'standby', loop: 0, pct: 0, reason, short, week: { a: 0, p: 0 }, month: { a: 0, p: 0 } });
    if (!weeks.length || t < weekStart(weeks[0])) return empty('The plan starts on ' + (weeks.length ? weekStart(weeks[0]) : 'a later date') + '.', 'PLAN NOT STARTED');
    const ref = weeks.find((w) => phase(w, t) === 'current') || weeks[weeks.length - 1];
    const mw = weeks.filter((w) => w.mi === ref.mi && w.i <= ref.i);
    const planned = (w) => w.hours * (phase(w, t) === 'current' ? elapsed(w, t) : 1);
    const sum = (f) => mw.reduce((s, w) => s + f(w), 0);
    const mP = sum(planned), mA = sum((w) => getHours(w) || 0);
    const wk = { a: r1(getHours(ref) || 0), p: r1(planned(ref)) }, mo = { a: r1(mA), p: r1(mP) };
    if (!(mP > 0)) return Object.assign(empty('No planned hours this month.', 'NO PLANNED HOURS'), { week: wk, month: mo });
    if (!mw.some((w) => getHours(w) !== null)) return Object.assign(empty('Log your hours to activate monitoring.', 'NO HOURS LOGGED'), { week: wk, month: mo });
    const ratio = mA / mP, pct = Math.round(ratio * 100), low2 = twoLow(weeks, getHours, isDone, t, THRESH.alarm);
    let state = ratio >= THRESH.low ? 'normal' : ratio >= THRESH.alarm ? 'drift' : 'alarm', reason, short;
    if (low2 && state !== 'alarm') state = 'alarm';
    if (state === 'normal') { reason = 'Logged ' + mo.a + ' of ' + mo.p + ' h this month (' + pct + '%).'; short = 'HOURS ON TRACK'; }
    else if (low2 && ratio >= THRESH.alarm) { reason = 'Two finished weeks in a row were below 50% of plan.'; short = 'TWO WEEKS <50%'; }
    else if (state === 'drift') { reason = 'Hours are low: ' + mo.a + ' of ' + mo.p + ' h this month (' + pct + '%).'; short = 'HOURS LOW'; }
    else { reason = 'Hours are far below plan: ' + mo.a + ' of ' + mo.p + ' h this month (' + pct + '%).'; short = 'LOW HOURS ALARM'; }
    return { state, loop: clamp(ratio, 0, 1), pct, reason, short, week: wk, month: mo };
  }

  function twoLow(weeks, getHours, isDone, t, limit, high) {
    const past = weeks.filter((w) => w.end < t && (w.hours > 0 || w.tasks.some((x) => x.weight > 0))).slice(-2);
    if (past.length < 2) return false;
    const a = past.map((w) => achievement(w, getHours(w), isDone));
    return high ? a.every((x) => x.basis === 'hours' && x.ratio > limit) : a.every((x) => x.ratio !== null && x.ratio < limit);
  }

  /** One actionable alert at most. Returns null when nothing needs attention. */
  function detectDrift(o) {
    const { weeks, getHours, isDone, todayISO: t } = o, exams = o.exams || [];
    const past = weeks.filter((w) => w.end < t && (w.hours > 0 || w.tasks.some((x) => x.weight > 0))).slice(-2);
    if (past.length < 2) return null;
    const a = past.map((w) => achievement(w, getHours(w), isDone)), ids = past.map((w) => w.id);
    const label = (w) => 'W' + String(w.i + 1).padStart(2, '0'), pc = (x) => Math.round(x.ratio * 100) + '%';
    const nextWeek = weeks.find((w) => w.end >= t);
    const key = (type) => type + ':' + past[1].id;
    if (a.every((x) => x.ratio !== null && x.ratio < THRESH.alarm)) {
      const soon = exams.filter((e) => !e.passed && e.end >= t && (isoMs(e.end) - isoMs(t)) / DAY <= 14).sort((x, y) => x.end.localeCompare(y.end))[0];
      const up = weeks.filter((w) => w.end >= t).slice(0, 2).flatMap((w) => w.tasks).filter((x) => !isDone(x));
      const pausable = up.filter((x) => (CERT_TAGS.includes(x.tag) || x.weight === 0) && x.kind !== 'milestone' && !(soon && x.tag === soon.tag)).length;
      const keep = up.filter((x) => KEEP_TAGS.includes(x.tag)).length;
      const bullets = ['Put diploma and training first (' + keep + ' open tasks in the next two weeks).',
        'Pause ' + pausable + ' certificate-study or optional tasks for two weeks.',
        soon ? 'Your ' + soon.name + ' exam ends on ' + soon.end + '. Keep studying for it and pause the others.' : 'Keep milestones and any exam due within 14 days.'];
      return { type: 'drift', key: key('drift'), title: 'Your plan is drifting', body: label(past[0]) + ' reached ' + pc(a[0]) + ' and ' + label(past[1]) + ' reached ' + pc(a[1]) + ' of plan. A smaller plan you finish beats a big plan you miss.', bullets, weekIds: ids, nextWeekId: nextWeek && nextWeek.id, pausable, keep };
    }
    if (a.every((x) => x.basis === 'hours' && x.ratio > THRESH.overload)) {
      return { type: 'overload', key: key('overload'), title: 'You are over your planned hours', body: label(past[0]) + ' and ' + label(past[1]) + ' were above 140% of plan. Protect sleep and your rest day.', bullets: ['Move one optional task to next month.', 'Keep one full rest day each week.'], weekIds: ids, nextWeekId: nextWeek && nextWeek.id };
    }
    return null;
  }

  /* ---------- interview stories (STAR) ---------- */
  const PRIVACY = [
    ['email', /[\w.+-]+@[\w-]+\.[\w.-]+/, 'error', 'an email address'],
    ['ip', /\b(?:\d{1,3}\.){3}\d{1,3}\b/, 'error', 'an IP address'],
    ['phone', /\+?\d[\d\s-]{8,}\d/, 'error', 'a phone number'],
    ['secret', /\b(password|passwd|passcode|token|secret|api[_ -]?key)\b/i, 'error', 'a credential word'],
    ['link', /https?:\/\/\S+/i, 'warn', 'a link'],
    ['site', /\b(sabic|aramco|sadara|ma['’]?aden|sharq|yansab|kemya|petro\s*rabigh|tasnee|sipchem|jubail|yanbu|ras\s*tanura|neom)\b/i, 'warn', 'a company or site name'],
    ['tag', /\b[A-Z]{1,4}-?\d{3,5}[A-Z]?\b/, 'warn', 'an equipment tag number']];
  const privacyScan = (text) => PRIVACY.filter((r) => r[1].test(String(text || ''))).map((r) => ({ id: r[0], severity: r[2], label: r[3] }));
  const newStory = (p) => Object.assign({ id: '', title: '', situation: '', task: '', action: '', result: '', skills: [], ack: false, created: '', updated: '' }, p || {});

  /** Safe parse of a stored story (JSON string or object). Returns null when unusable; never throws. */
  function sanitizeStory(raw) {
    let o = raw;
    if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (e) { return null; } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const s = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
    const skills = Array.isArray(o.skills) ? Array.from(new Set(o.skills.filter((k) => typeof k === 'string' && SKILL_RE.test(k)))).slice(0, 12) : [];
    return { title: s(o.title, 120), situation: s(o.situation, 1200), task: s(o.task, 1200), action: s(o.action, 1800), result: s(o.result, 1200), skills, ack: o.ack === true, created: s(o.created, 10), updated: s(o.updated, 10) };
  }

  function validateStory(d) {
    const errors = [], warnings = [], text = [d.title, d.situation, d.task, d.action, d.result].join(' ');
    if (String(d.title || '').trim().length < 4) errors.push('Add a short title.');
    STAR.forEach(([k, l]) => { if (String(d[k] || '').trim().length < 20) errors.push(l + ' needs at least 20 characters.'); });
    if (!Array.isArray(d.skills) || !d.skills.length) errors.push('Link the story to at least one competency.');
    if (d.ack !== true) errors.push('Confirm that you removed names, tag numbers, addresses and confidential details.');
    privacyScan(text).forEach((h) => (h.severity === 'error' ? errors : warnings).push((h.severity === 'error' ? 'Remove ' : 'Check ') + h.label + '.'));
    return { ok: errors.length === 0, errors, warnings };
  }

  /** Map of skill key to the number of stories linked to it. */
  function storyCounts(stories) {
    const out = {};
    stories.forEach((s) => (s.skills || []).forEach((k) => { out[k] = (out[k] || 0) + 1; }));
    return out;
  }

  /* ---------- backups: migration and diff ---------- */
  /** Accepts V4 (task map), V5/V6 ({version,data}) or a bare data object. Throws a readable Error. */
  function normalizeBackup(json, ctx) {
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('This is not a Challenger backup.');
    const warnings = [];
    if (json.version === 5 || json.version === 6) return { version: json.version, data: ctx.parse(json.data), warnings };
    if (json.version === 4 && json.state && typeof json.state === 'object') {
      const ids = new Set(ctx.taskIds || []), data = {};
      Object.keys(json.state).forEach((id) => { if (json.state[id] === true && ids.has(id)) data['task.' + id] = true; });
      warnings.push('V4 backups only contain completed tasks. Hours, notes and skills are not in this file.');
      return { version: 4, data, warnings };
    }
    if (json.version === undefined && Object.keys(json).some((k) => KEY_RE.test(k))) {
      warnings.push('No version field. Treated as a bare data export.');
      return { version: 0, data: ctx.parse(json), warnings };
    }
    throw new Error(json.version === undefined ? 'Unrecognized file.' : 'Backup version ' + json.version + ' is not supported (V4, V5 and V6 are).');
  }

  const prefixOf = (k) => k.slice(0, k.indexOf('.'));
  const eq = (a, b) => String(a) === String(b);

  /** Differences between current data and an incoming backup that would replace it. */
  function diffData(cur, inc, ctx) {
    const c = ctx || {}, keys = Array.from(new Set(Object.keys(cur).concat(Object.keys(inc))));
    const hoursOf = (o) => Object.keys(o).filter((k) => k.startsWith('hours.')).reduce((s, k) => s + (Number(o[k]) || 0), 0);
    const doneOf = (o) => Object.keys(o).filter((k) => k.startsWith('task.') && o[k] === true).length;
    const out = { hours: { cur: r1(hoursOf(cur)), inc: r1(hoursOf(inc)), changed: [] }, tasks: { curDone: doneOf(cur), incDone: doneOf(inc), toDone: 0, toUndone: 0 }, skills: { changed: [] }, groups: {}, risks: [], changes: 0 };
    keys.forEach((k) => {
      const a = cur[k], b = inc[k];
      if (a !== undefined && b !== undefined && eq(a, b)) return;
      const p = prefixOf(k), g = out.groups[p] || (out.groups[p] = { added: 0, removed: 0, changed: 0 });
      if (a === undefined) g.added++; else if (b === undefined) g.removed++; else g.changed++;
      out.changes++;
      if (p === 'hours') out.hours.changed.push({ id: k.slice(6), from: Number(a) || 0, to: Number(b) || 0 });
      if (p === 'task') { const was = a === true, will = b === true; if (!was && will) out.tasks.toDone++; if (was && !will) out.tasks.toUndone++; }
      if (p === 'skill') out.skills.changed.push({ key: k, name: c.skillName ? c.skillName(k) : k, from: a === undefined ? 0 : Number(a), to: b === undefined ? 0 : Number(b) });
    });
    if (out.tasks.incDone < out.tasks.curDone) out.risks.push('The backup has ' + (out.tasks.curDone - out.tasks.incDone) + ' fewer completed tasks than your current data.');
    if (out.hours.inc < out.hours.cur) out.risks.push('The backup has fewer logged hours (' + out.hours.inc + ' h) than your current data (' + out.hours.cur + ' h).');
    Object.keys(out.groups).forEach((p) => { if (out.groups[p].removed && p !== 'task' && p !== 'hours') out.risks.push(out.groups[p].removed + ' ' + p + ' item(s) in your current data are not in the backup and would be deleted.'); });
    return out;
  }

  return { KEY_RE, STAR, STATE_LABEL, CERT_TAGS, THRESH, commitment, detectDrift, achievement, newStory, sanitizeStory, validateStory, privacyScan, storyCounts, normalizeBackup, diffData };
});
