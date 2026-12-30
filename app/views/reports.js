// What happened on a day, and whether the weeks get better. For somebody who
// has to explain it to a boss, a council or a member: sentences first, then the
// numbers, then the pictures, then every round. Nothing sounds more certain
// than the records behind it.
// @ts-check
import { pathOf } from '../../core/course.js';
import { toCsv } from '../../core/csv.js';
import { foldDay, inOrder } from '../../core/day.js';
import { trend } from '../../core/history.js';
import { dayReport, lines } from '../../core/report.js';
import { MINUTE, addDays, atTime } from '../../core/time.js';
import { alone, clock, flow, listed, n, t } from '../lang.js';
import { Choice, Icon, cx, html, useCallback, useEffect, useMemo, useState } from '../ui.js';
import { download } from '../stores/backup-file.js';
import { bookingName, signed, span } from '../words.js';
import { DayChart, Legend, LostByHole, SHORT, StringLines, dayText, hoursText } from './charts.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').Day} Day */
/** @typedef {import('../../core/types.d.ts').Group} Group */
/** @typedef {import('../../core/report.js').Report} Report */
/** @typedef {import('../../core/report.js').Round} Round */
/** @typedef {import('../../core/report.js').Advice} Advice */
/** @typedef {import('../../core/history.js').DayLog} DayLog */
/** @typedef {import('../stores/base.js').Store} Store */
/** @typedef {import('./live.js').ViewProps} ViewProps */

/* ---------- Reading days ---------- */

/** Days with something in the log up to today, newest first. null while they are looked up. @param {Store} store */
export function useDays(store) {
  const [state, set] = useState({ days: /** @type {string[]|null} */ (null), failed: false });
  const [again, retry] = useState(0);
  const some = store.events.length > 0;
  useEffect(() => {
    let open = true;
    store.days().then(
      list => { if (open) set({ days: list.filter(d => d <= store.today).sort().reverse(), failed: false }); },
      () => { if (open) set({ days: [], failed: true }); });
    return () => { open = false; };
  }, [store, store.today, some, again]);
  return { ...state, retry: () => retry(k => k + 1) };
}

/**
 * The logs of many days, a few at a time, so the page stays quick while they come in.
 * @param {Store} store @param {string[]} days
 */
export function useLogs(store, days) {
  const key = days.join();
  const [state, set] = useState({ key: '', logs: /** @type {DayLog[]} */ ([]), done: false, failed: false });
  const [again, retry] = useState(0);
  useEffect(() => {
    let open = true;
    (async () => {
      /** @type {DayLog[]} */
      const logs = [];
      for (let i = 0; i < days.length && open; i += 6) {
        logs.push(...await Promise.all(days.slice(i, i + 6).map(async day => ({ day, events: await store.read(day) }))));
        await new Promise(r => setTimeout(r)); // let the page answer to a click or a key in between
        if (open) set({ key, logs: [...logs], done: false, failed: false });
      }
      if (open) set({ key, logs, done: true, failed: false });
    })().catch(() => { if (open) set({ key, logs: [], done: true, failed: true }); });
    return () => { open = false; };
  }, [store, key, again]);
  const current = state.key === key;
  return { logs: current ? state.logs : [], done: current && state.done, failed: current && state.failed, retry: () => retry(k => k + 1) };
}

/** @param {{onRetry: () => void}} p */
export const ReadError = ({ onRetry }) => html`<div class="note bad row spread" role="alert"><span>${t('Records could not be loaded. Check the connection and try again.')}</span>
  <button class="btn small" type="button" onClick=${onRetry}>${t('Try again')}</button></div>`;

/** The end of a day, or now while it is still going on. @param {string} day @param {Course} course @param {number} now */
const endOf = (day, course, now) => Math.min(now, atTime(addDays(day, 1), 0, course.tz));

const mean = (/** @type {number[]} */ a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const percent = (/** @type {number|null} */ share) => (share === null ? t('Not known') : t('{p}%', { p: Math.round(share * 100) }));
const minutes = (/** @type {number|null} */ m) => (m === null ? t('Not known') : t('{m} min', { m: Math.round(m) }));

/**
 * Minutes a group lost through slow play on the whole round. A quick group counts as 0,
 * otherwise it would hide the minutes another group lost.
 * @param {Round[]} counted
 */
const slowPerGroup = counted => mean(counted.map(r => Math.max(0, r.own)));

/* ---------- The screen ---------- */

/** @param {ViewProps} p */
export function ReportsView(p) {
  const { store, board, sub } = p;
  const { days, failed, retry } = useDays(store);
  const over = sub === 'time';
  const asked = /^\d{4}-\d\d-\d\d$/.test(sub) ? sub : '';
  // Today is only worth a report once everybody is in, or when there is nothing else.
  const underway = store.isToday && board.groups.some(v => v.hole !== null || v.state === 'booked' || v.state === 'late');
  const usual = days?.find(d => d === store.day && !underway) ?? days?.find(d => d < store.today) ?? days?.[0] ?? '';
  const day = asked || usual;
  const views = html`<${Choice} label=${t('Report type')} value=${over} options=${[[false, t('Daily')], [true, t('Trends')]]}
    onChange=${(/** @type {boolean} */ v) => { location.hash = v ? '#/reports/time' : `#/reports/${usual}`; }} />`;
  if (failed) return html`<div class="toolbar">${views}</div><${ReadError} onRetry=${retry} />`;
  if (days && !days.length) return html`<div class="toolbar">${views}</div><${NoDays} />`;
  return over ? html`<${OverTime} store=${store} course=${p.course} days=${days} views=${views} />`
    : html`<${OneDay} store=${store} course=${p.course} days=${days} day=${day} usual=${usual} views=${views} />`;
}

const NoDays = () => html`<div class="panel"><div class="empty"><h2>${t('No reports yet')}</h2>
  <p>${t('Reports need at least one day with groups. Add today’s bookings to the tee sheet to begin.')}</p><a class="btn main" href="#/sheet">${t('Open tee sheet')}</a></div></div>`;

/** On paper this takes the place of the sidebar and the toolbar. @param {{course: Course, title: string}} p */
export const PrintHead = ({ course, title }) => html`<header class="reports-print">${course.brand?.logo && html`<img src=${course.brand.logo} alt="" />`}<div><strong>${course.name}</strong><span>${title}</span></div></header>`;

const PrintButton = () => html`<button class="btn" type="button" onClick=${() => print()}><${Icon} name="print" size=${16} />${t('Print')}</button>`;

/* ---------- One day ---------- */

/** @param {{store: Store, course: Course, days: string[]|null, day: string, usual: string, views: any}} p */
function OneDay({ store, course, days, day, usual, views }) {
  const known = !!days?.includes(day);
  const { logs, failed, retry } = useLogs(store, useMemo(() => (known ? [day] : []), [known, day]));
  // The day on screen is still being written.
  const events = day === store.day ? store.events : logs[0]?.events;
  const now = endOf(day || store.today, course, store.now());
  const data = useMemo(() => {
    if (!events || !known) return null;
    const folded = foldDay(inOrder(events));
    return { day, folded, report: dayReport(course, folded, now), strings: lines(course, folded, now) };
  }, [known && day, events?.length, Math.floor(now / MINUTE), course]);
  const [shown, keep] = useState(data);
  useEffect(() => { if (data) keep(data); }, [data]);
  const view = data ?? (known ? shown : null); // the last day stays until the next one is there

  const go = (/** @type {string} */ d) => { location.hash = `#/reports/${d}`; };
  const k = days?.indexOf(day) ?? -1;
  const older = k < 0 ? days?.find(d => d < day) : days?.[k + 1];
  const newer = k < 0 ? days?.filter(d => d > day).pop() : days?.[k - 1];
  const long = /** @type {const} */ ({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const body = useMemo(() => view && html`<${DayBody} key=${view.day} ...${view} course=${course} />`, [view, course]);
  return html`
    ${day && html`<${PrintHead} course=${course} title=${t('Pace of play, {day}', { day: dayText(day, long) })} />`}
    <div class="toolbar reports-tools">
      ${views}
      <div class="reports-day">
        <button class="btn icon" type="button" disabled=${!older} aria-label=${t('Previous day')} title=${t('Previous day')} onClick=${() => older && go(older)}><${Icon} name="left" size=${16} /></button>
        <select aria-label=${t('Report date')} value=${day} disabled=${!days} onChange=${(/** @type {any} */ e) => go(e.target.value)}>
          ${k < 0 && day && html`<option value=${day}>${alone(dayText(day, long))}</option>`}
          ${days?.map(d => html`<option key=${d} value=${d}>${d === store.today ? t('Today, {date}', { date: dayText(d) }) : alone(dayText(d, long))}</option>`)}
        </select>
        <button class="btn icon" type="button" disabled=${!newer} aria-label=${t('Next day')} title=${t('Next day')} onClick=${() => newer && go(newer)}><${Icon} name="right" size=${16} /></button>
      </div>
      ${view && view.report.counts.played > 0 && html`<div class="end">
        <button class="btn" type="button" onClick=${() => download(`tee-sheepa-${day}.csv`, roundsCsv(view, course), 'text/csv;charset=utf-8')}><${Icon} name="download" size=${16} />${t('Export CSV')}</button>
        <${PrintButton} /></div>`}
    </div>
    ${failed ? html`<${ReadError} onRetry=${retry} />`
      : days && !known ? html`<div class="panel"><div class="empty"><h2>${t('Nothing was recorded on {day}', { day: dayText(day) })}</h2>
        <p>${t('Select another date or open the most recent report.')}</p><a class="btn" href=${`#/reports/${usual}`}>${t('Open {day}', { day: dayText(usual) })}</a></div></div>`
      : view ? html`<div class=${cx('reports', view !== data && 'reports-old')} aria-busy=${view !== data}>${body}</div>`
      : html`<${Waiting} />`}`;
}

/** The frame of the page while the first day is read. */
const Waiting = () => html`<div class="reports" aria-busy="true"><p class="muted" role="status">${t('Loading records.')}</p><div class="panel reports-blank"></div><div class="panel reports-blank tall"></div></div>`;

/** @typedef {{day: string, folded: Day, report: Report, strings: ReturnType<typeof lines>}} DayData */

/** @param {DayData & {course: Course}} p */
function DayBody(p) {
  const { report, course } = p;
  if (!report.counts.played) return html`<div class="panel"><div class="empty"><h2>${t('Nobody teed off on this day')}</h2>
    <p>${n(report.counts.booked, '1 group was booked.', '{n} groups were booked.')}</p></div></div>`;
  const red = useMemo(() => new Set(mainCauses(report).map(c => c.id)), [report]);
  return html`
    <p class="reports-lead">${flow(summary(p))}</p>
    <${KeyNumbers} report=${report} course=${course} />
    <${WhatToChange} report=${report} course=${course} />
    <${Strings} ...${p} red=${red} />
    <div class="reports-pair">
      <${ByHole} report=${report} course=${course} />
      <${Causes} ...${p} red=${red} />
    </div>
    <${RoundsTable} ...${p} red=${red} />
    ${report.visits.length > 0 && html`<${Visits} ...${p} />`}`;
}

/** Enough hole times were seen to say who waited for whom. @param {Report} report */
const isSeen = ({ trust }) => trust !== null && trust >= 0.25;
/** Groups behind which at least a tenth of all the waiting happened. @param {Report} report */
const mainCauses = report => (isSeen(report) ? namedCauses(report) : []);
/** @param {Report} report */
const namedCauses = ({ causes }) => causes.groups.filter(c => c.caused >= 10 && c.caused >= causes.waited / 10);

/** Groups are still out or have yet to start. @param {Report} report */
const isOpen = ({ counts }) => counts.stillOut + counts.notStarted > 0;

/** What happened, in a few sentences. @param {DayData} data @returns {string[]} */
function summary({ report, folded }) {
  const { counts, rounds, causes } = report;
  const open = isOpen(report);
  const out = [open ? t('{played} groups have teed off, {out} still on the course.', { played: counts.played, out: counts.stillOut }) : n(counts.played, '1 group played.', '{n} groups played.')];
  const counted = rounds.groups.filter(r => r.counted);
  const over = Math.round(mean(counted.map(r => r.over)) ?? 0);
  if (open && counted.length && counted.length < 5) out.push(n(counted.length, 'Only 1 completed round. Not enough for an average.', 'Only {n} completed rounds. Not enough for an average.'));
  else if (rounds.average === null) out.push(open ? t('No completed rounds yet.') : t('No finishes recorded, so average round time is unavailable.'));
  else {
    const time = span(rounds.average);
    out.push(over > 0 ? t('Average round {time}, {m} min over time par.', { time, m: over })
      : over < 0 ? t('Average round {time}, {m} min under time par.', { time, m: -over })
      : t('Average round {time}, on time par.', { time }));
    if (counted.length < counts.played) out.push(n(counted.length, 'Based on 1 round with a recorded finish.', 'Based on {n} rounds with a recorded finish.'));
  }
  const main = mainCauses(report), share = main.reduce((s, c) => s + c.caused, 0) / (causes.waited || 1);
  if (!isSeen(report)) out.push(t('Not enough data to attribute delays.'));
  else if (causes.waited / counts.played < 3) out.push(t('Groups were rarely held up.'));
  else if (main.length && share >= 0.5) out.push(n(main.length, 'Most wait time was caused by one group.', 'Most wait time was caused by {n} groups.'));
  else if (main.length) out.push(n(main.length, 'One group caused about {p} percent of wait time. The rest was spread across the day.', '{n} groups caused about {p} percent of wait time. The rest was spread across the day.', { p: Math.round(share * 20) * 5 }));
  else out.push(t('Wait time was spread across the day with no single cause.'));
  if (counts.noShows) out.push(n(counts.noShows, '1 no show recorded.', '{n} no shows recorded.'));
  if (counts.leftEarly) out.push(n(counts.leftEarly, '1 group left early.', '{n} groups left early.'));
  const stopped = folded.holds.reduce((s, h) => s + (h.to === null ? 0 : (h.to - h.from) / MINUTE), 0);
  if (stopped >= 1) out.push(t('Play was suspended for {time}. This is excluded from pace figures.', { time: span(stopped) }));
  return out;
}

/** Minutes of slow play in a round that are worth counting. */
const LONG = 15;
/** Why the two parts do not add up. */
const SUM = () => t('Wait time and slow play can total more than minutes over time par, because groups under time par count as 0.');

/** @param {{report: Report, course: Course}} p */
function KeyNumbers({ report, course }) {
  const { rounds, starts, visits } = report;
  const counted = rounds.groups.filter(r => r.counted);
  // While groups are out, what they have lost so far says more than the few who are in.
  const open = isOpen(report), early = open && counted.length < 5;
  const played = open ? rounds.groups : counted;
  const over = early ? null : mean(counted.map(r => r.over));
  const goal = mean(counted.map(r => r.goal)) ?? course.goal.cart;
  const held = mean(played.map(r => r.held)), own = slowPerGroup(played);
  const met = Math.round((rounds.onGoal ?? 0) * rounds.counted), prompt = Math.round((starts.onTime ?? 0) * starts.recorded);
  const visited = new Set(visits.map(v => v.group)).size, slow = played.filter(r => r.own > LONG).length;
  const min = (/** @type {number|null} */ m) => (m === null ? t('Not known') : html`${Math.round(m)}<small>${t('min')}</small>`);
  return html`
    <dl class="stats panel reports-stats">
      <div><dt>${t('Average round')}</dt><dd>${early ? t('Not yet available') : rounds.average === null ? t('Not known') : span(rounds.average)}</dd><p>${over === null ? t('Time par {time}', { time: span(goal) }) : t('Time par {time}, {m} min', { time: span(goal), m: signed(over) })}</p></div>
      <div><dt>${t('Within time par')}</dt><dd>${early ? t('Not yet available') : percent(rounds.onGoal)}</dd><p>${early ? n(counted.length, '1 round is finished', '{n} rounds are finished') : n(rounds.counted, '{met} of 1 round', '{met} of {n} rounds', { met })}</p></div>
      <div><dt>${t('Started on time')}</dt><dd>${percent(starts.onTime)}</dd><p title=${t('Within 5 min of tee time')}>${starts.recorded ? t('{a} of {b}, within 5 min', { a: prompt, b: starts.recorded }) : t('No start recorded')}</p></div>
      <div><dt>${t('Wait time per group')}</dt><dd>${min(held)}</dd><p>${played.length ? t('{m} min maximum', { m: Math.round(Math.max(...played.map(r => r.held))) }) : ''}</p></div>
      <div><dt>${t('Slow play per group')}</dt><dd>${min(own)}</dd><p>${played.length ? n(slow, '1 group lost over {m} min', '{n} groups lost over {m} min', { m: LONG }) : ''}</p></div>
      <div><dt>${t('Marshal visits')}</dt><dd>${visits.length}</dd><p>${visits.length ? n(visited, 'to 1 group', 'to {n} groups') : t('None recorded')}</p></div>
    </dl>
`;
}

/** Common intervals. */
const INTERVALS = [8, 9, 10, 11, 12, 15, 20];

/** One piece of advice and the reason for it. @param {Advice} a @param {Course} course @returns {{title: string, text: string}} */
function adviceText(a, course) {
  const tidy = (/** @type {number} */ x) => String(Math.round(x * 10) / 10);
  if (a.kind === 'interval') {
    const values = { planned: tidy(a.planned), gap: tidy(a.gap), hole: course.holes[a.hole].label, next: INTERVALS.find(m => m >= a.needs) ?? Math.ceil(a.needs) };
    return {
      title: t('Widen the tee time interval'),
      text: flow([a.planned < a.gap
        ? t('Your interval is {planned} min, but hole {hole} can only take a group every {gap} min. On a full tee sheet, delays build with each group. Consider {next} min.', values)
        : t('Your {planned} min interval leaves no margin on hole {hole}, which takes a group every {gap} min. {next} min would add a buffer.', values),
      t('Based on hole lengths, not on observations from this day.')]),
    };
  }
  if (a.kind === 'starts') return {
    title: t('Improve first tee starts'),
    text: t('Recorded starts averaged {late} min late, and each late start carries through to the groups behind. Call groups to the tee 10 min before their time.', { late: Math.round(a.late) }),
  };
  if (a.kind === 'records') return {
    title: t('Collect more observations'),
    text: t('Only {p} percent of hole times were observed. The rest are estimated from tee times, which is not enough to identify a hole or group. Recording each group at the turn and the finish makes a significant difference.', { p: Math.round(a.share * 100) }),
  };
  const { label } = course.holes[a.hole], next = course.holes[(a.hole + 1) % course.holes.length];
  const values = { hole: label, m: Math.round(a.minutes), held: Math.round(a.held), next: next.label };
  const waiting = a.held / a.minutes;
  return {
    title: t('Review hole {hole}', { hole: label }),
    text: waiting < 0.4
      ? t('Largest source of delay: {m} min across all groups, mostly slow play on the hole itself. Review rough height, hole location and tee placement.', values)
      : waiting < 0.6
        ? t('Largest source of delay: {m} min across all groups, about half of it wait time. Observe the hole at peak times to see where groups stop.', values)
        : next.par <= 3
          ? t('Largest source of delay: {m} min across all groups, {held} of it wait time. This includes waits on the next tee, and hole {next} is a par 3. Have groups on that green wave up the group behind.', values)
          : t('Largest source of delay: {m} min across all groups, {held} of it wait time. This includes waits on the tee of hole {next}. Station a marshal there at peak times.', values),
  };
}

/** @param {{report: Report, course: Course}} p */
function WhatToChange({ report, course }) {
  const { advice, starts, counts, trust } = report;
  const few = counts.played < 5;
  const quiet = few ? t('Fewer than 5 groups played. Not enough data for recommendations.')
    : t('No recommendations for this day.');
  /** What the records cannot tell. @type {string[]} */
  const limits = isOpen(report) ? [t('The day is still in progress. Figures may change.')] : [];
  if (!few && starts.recorded < 5) limits.push(t('Not enough recorded starts to report on-time tee offs.'));
  if (!few && trust !== null && trust >= 0.25 && trust < 0.7) limits.push(t('About {p} percent of hole times were observed. Treat figures by hole as estimates.', { p: Math.round(trust * 100) }));
  return html`
    <section class="panel" aria-labelledby="change-title">
      <div class="panel-head"><h2 id="change-title">${t('Recommendations')}</h2></div>
      <div class="panel-body reports-advice">
        ${advice.map(a => { const { title, text } = adviceText(a, course); return html`<div><h3>${title}</h3><p>${text}</p></div>`; })}
        ${!advice.length && html`<p>${quiet}</p>`}
        ${limits.length > 0 && html`<p class="muted small">${flow(limits)}</p>`}
      </div>
    </section>`;
}

/** @param {DayData & {course: Course, red: Set<string>}} p */
function Strings({ report, folded, strings, course, red }) {
  const [picked, pick] = useState('');
  const rounds = useMemo(() => new Map(report.rounds.groups.map(r => [r.id, r])), [report]);
  const caused = useMemo(() => new Map(report.causes.groups.map(c => [c.id, c.caused])), [report]);
  const tell = (/** @type {string} */ id) => {
    const r = /** @type {Round} */ (rounds.get(id));
    const others = isSeen(report) ? caused.get(id) ?? 0 : 0;
    return {
      title: listed([bookingName(folded.groups[id], id), clock(r.tee, course.tz)]),
      rows: [
        ...(r.minutes === null ? [] : [{ key: '', label: t('Round|time'), text: span(r.minutes) }]),
        { key: 'bad', label: t('Slow play'), text: minutes(Math.max(0, r.own)) }, { key: 'info', label: t('Held up|minutes'), text: minutes(r.held) },
      ],
      note: others >= 1 ? t('Groups behind were held up {m} min.', { m: Math.round(others) }) : undefined,
    };
  };
  const guessed = strings.some(l => l.points.some((p, i) => i > 0 && !p.known));
  const holes = course.routes[0].holes.map(h => course.holes[h].label);
  if (!strings.length) return null;
  return html`
    <section class="panel" aria-labelledby="strings-title">
      <div class="panel-head"><h2 id="strings-title">${t('Group progress')}</h2>
        <label class="reports-find"><span>${t('Highlight')}</span><select value=${picked} onChange=${(/** @type {any} */ e) => pick(e.target.value)}>
          <option value="">${t('No group')}</option>${report.rounds.groups.map(r => html`<option key=${r.id} value=${r.id}>${clock(r.tee, course.tz)} ${bookingName(folded.groups[r.id], r.id)}</option>`)}</select></label></div>
      <div class="panel-body">
        <p class="muted reports-how">${t('Each line is one group, from the first hole at the top to the last at the bottom. A flat line means the group was not moving. Lines close together mean groups were held up.')}</p>
        <${Legend} items=${[...(red.size ? [['bad line', t('Caused delay')]] : []), ['quiet line', t('All other groups')], ...(guessed ? [['guess line', t('Estimated, not observed')]] : [])]} />
        <div class="scroll-x"><${StringLines} lines=${strings} holes=${holes} course=${course} holds=${folded.holds} red=${red} nameOf=${(/** @type {string} */ id) => bookingName(folded.groups[id], id)} picked=${picked} onPick=${pick} tell=${tell} /></div>
      </div>
    </section>`;
}

/** @param {{report: Report, course: Course}} p */
function ByHole({ report, course }) {
  const [table, setTable] = useState(false);
  const holes = report.holes.map(h => {
    const held = Math.min(h.lost, h.held * h.groups);
    return { label: course.holes[h.hole].label, par: course.holes[h.hole].par, own: h.lost - held, held, groups: h.groups };
  });
  return html`
    <section class="panel" aria-labelledby="holes-title">
      <div class="panel-head"><h2 id="holes-title">${t('Minutes lost by hole')}</h2>
        ${holes.length > 0 && html`<${Choice} label=${t('Show as')} value=${table} onChange=${setTable} options=${[[false, t('Chart')], [true, t('Table')]]} />`}</div>
      ${!holes.length ? html`<p class="panel-body muted">${t('No hole times recorded.')}</p>`
        : table ? html`<div class="scroll-x"><table class="table reports-tight"><thead><tr><th scope="col">${t('Hole')}</th><th scope="col" class="num">${t('Par')}</th><th scope="col" class="num">${t('Groups timed')}</th><th scope="col" class="num">${t('Slow play')}</th><th scope="col" class="num">${t('Held up|minutes')}</th><th scope="col" class="num">${t('All groups')}</th></tr></thead>
          <tbody>${holes.map(h => html`<tr><th scope="row">${h.label}</th><td class="num">${h.par}</td><td class="num">${h.groups}</td><td class="num">${Math.round(h.own)}</td><td class="num">${Math.round(h.held)}</td><td class="num strong">${Math.round(h.own + h.held)}</td></tr>`)}</tbody></table></div>`
        : html`<div class="panel-body reports-holes">
          <${Legend} items=${[['bad', t('Slow play')], ['info', t('Held up|minutes')]]} />
          <${LostByHole} holes=${holes} />
          <p class="muted small">${flow([t('Totals for all groups, with par below the hole. Waits on a tee count toward the previous hole.'), SUM()])}</p></div>`}
    </section>`;
}

const CAUSES = 7;

/** @param {DayData & {course: Course, red: Set<string>}} p */
function Causes({ report, folded, course, red }) {
  const { causes, rounds } = report;
  const doubt = new Set(rounds.groups.filter(r => r.doubt).map(r => r.id));
  const all = causes.groups.filter(c => c.caused >= 1);
  const top = all.slice(0, CAUSES), rest = all.slice(CAUSES);
  const others = causes.waited - top.reduce((s, c) => s + c.caused, 0) - causes.nobody;
  return html`
    <section class="panel" aria-labelledby="causes-title">
      <div class="panel-head"><h2 id="causes-title">${t('Delay by group')}</h2></div>
      ${!isSeen(report) ? html`<p class="panel-body muted">${t('Not enough observations to attribute delay. Record groups at the turn and the finish, or use golfer check-in.')}</p>`
        : !top.length ? html`<p class="panel-body muted">${t('No delay attributed to a specific group.')}</p>` : html`
        <table class="table reports-causes"><thead><tr><th scope="col">${t('Group')}</th><th scope="col" class="num">${t('Own slow play')}</th><th scope="col" class="num">${t('Delay caused')}</th><th scope="col" class="num">${t('Groups held up')}</th></tr></thead>
        <tbody>${top.map(c => html`<tr key=${c.id}><th scope="row"><i class=${cx('chart-key', 'line', red.has(c.id) ? 'bad' : 'quiet')}></i>${bookingName(folded.groups[c.id], c.id)} <small>${clock(folded.groups[c.id].tee, course.tz)}${doubt.has(c.id) ? `, ${t('unconfirmed')}` : ''}</small></th>
            <td class="num">${minutes(Math.max(0, c.own))}</td><td class="num strong">${minutes(c.caused)}</td><td class="num">${c.groups}</td></tr>`)}
          ${rest.length > 0 && html`<tr class="muted"><td>${n(rest.length, '1 more group', '{n} more groups')}</td><td></td><td class="num">${minutes(others)}</td><td></td></tr>`}
          ${causes.nobody >= 1 && html`<tr class="muted"><td>${t('Not attributed')}</td><td></td><td class="num">${minutes(causes.nobody)}</td><td></td></tr>`}</tbody></table>
        <p class="panel-body muted small">${t('Delays can have many causes, such as a lost ball or an injury. Groups that were held up themselves are not counted.')}${doubt.size ? ` ${t('Unconfirmed means the group ahead was not observed.')}` : ''}</p>`}
    </section>`;
}

/** Rounds in the order of the tee sheet, with the minutes since the group before on the same tee. @param {Report} report @param {Day} folded @param {Course} course */
function sheetRows(report, folded, course) {
  /** @type {Map<number, number>} */
  const last = new Map();
  return [...report.rounds.groups].sort((a, b) => a.tee - b.tee || a.start - b.start).map(r => {
    const g = folded.groups[r.id];
    const tee = pathOf(course, g.route, g.from)[0], before = last.get(tee);
    last.set(tee, r.start);
    return { r, g, gap: before === undefined ? null : (r.start - before) / MINUTE };
  });
}

/** @param {DayData & {course: Course, red: Set<string>}} p */
function RoundsTable({ report, folded, course, red }) {
  const rows = sheetRows(report, folded, course);
  const time = (/** @type {number|null} */ ms, /** @type {boolean} */ seen) => (ms === null ? '' : html`<span class=${cx(!seen && 'reports-guess')}>${clock(ms, course.tz)}${!seen && html`<sup aria-label=${t('estimated')}>e</sup>`}</span>`);
  const guessed = rows.some(({ r }) => !r.observed.start || (r.finish !== null && !r.observed.finish));
  const word = (/** @type {Round} */ r) => (r.state === 'left' ? t('Left early') : t('On the course now'));
  return html`
    <section class="panel" aria-labelledby="rounds-title">
      <div class="panel-head"><h2 id="rounds-title">${t('All rounds')}</h2><span class="muted small">${n(rows.length, '1 round', '{n} rounds')}</span></div>
      <div class="scroll-x"><table class="table reports-tight reports-rounds"><thead><tr><th scope="col">${t('Group')}</th><th scope="col" class="wide">${t('Carts')}</th><th scope="col" class="num wide">${t('Booked|time')}</th><th scope="col" class="num">${t('Started')}</th>
          <th scope="col" class="num wide">${t('Interval')}</th><th scope="col" class="num wide">${t('Finished|time')}</th><th scope="col" class="num">${t('Round|time')}</th><th scope="col" class="num">${t('Vs. time par')}</th></tr></thead>
        <tbody>${rows.map(({ r, g, gap }) => html`<tr key=${r.id}><th scope="row">${red.has(r.id) && html`<i class="chart-key line bad" title=${t('Caused delay')}></i>`}${bookingName(g, r.id)}</th><td class="muted wide">${r.carts || (r.mode === 'walk' ? t('Walking') : t('Not recorded'))}</td>
          <td class="num wide">${clock(r.tee, course.tz)}</td><td class="num">${time(r.start, r.observed.start)}</td><td class="num wide">${gap === null ? '' : minutes(gap)}</td>
          <td class="num wide">${r.finish === null ? html`<span class="muted">${word(r)}</span>` : time(r.finish, r.observed.finish)}</td><td class="num">${r.minutes === null ? '' : span(r.minutes)}</td><td class="num strong">${r.minutes === null ? '' : t('{m} min', { m: signed(r.over) })}</td></tr>`)}</tbody></table></div>
      ${guessed && html`<p class="panel-body muted small">${t('Times marked e are estimated from the tee time and last sighting.')}</p>`}
    </section>`;
}

/** @param {DayData & {course: Course}} p */
function Visits({ report, folded, course }) {
  const words = /** @type {Record<string, string>} */ ({ talked: t('Pace warning'), helped: t('Assisted'), reason: t('Excused'), waved: t('Played through'), skipped: t('Moved up'), missed: t('Not located') });
  const after = (/** @type {import('../../core/report.js').Visit} */ v) => {
    if (!v.later || v.over === null) return t('Not known');
    const more = Math.round(v.later.over) - Math.round(v.over);
    return more <= -2 ? t('Recovered {m} min', { m: -more }) : more >= 2 ? t('Lost another {m} min', { m: more }) : t('Held steady');
  };
  return html`
    <section class="panel" aria-labelledby="visits-title">
      <div class="panel-head"><h2 id="visits-title">${t('Marshal visits')}</h2></div>
      <div class="scroll-x"><table class="table reports-tight reports-visits"><thead><tr><th scope="col">${t('Time')}</th><th scope="col">${t('Group')}</th><th scope="col" class="num">${t('Hole')}</th><th scope="col">${t('Outcome')}</th>
          <th scope="col" class="num">${t('Over time par at contact')}</th><th scope="col" class="num">${t('Over time par after')}</th><th scope="col">${t('Change')}</th></tr></thead>
        <tbody>${report.visits.map(v => html`<tr><td>${clock(v.at, course.tz)}</td><th scope="row">${bookingName(folded.groups[v.group], v.group)}</th><td class="num">${v.hole === null ? '' : course.holes[v.hole].label}</td><td>${words[v.outcome]}</td>
          <td class="num">${v.over === null ? t('Not known') : t('{m} min', { m: signed(v.over) })}</td><td class="num">${v.later ? t('{m} min', { m: signed(v.later.over) }) : t('Not known')}</td><td>${after(v)}</td></tr>`)}</tbody></table></div>
      <p class="panel-body muted small">${t('After is measured at the first tee reached 30 to 60 min later. Changes may have causes other than the contact.')}</p>
    </section>`;
}

/** The table of rounds for a spreadsheet, with what the page leaves out. @param {DayData} data @param {Course} course */
function roundsCsv({ day, report, folded }, course) {
  const time = (/** @type {number|null} */ ms) => (ms === null ? null : clock(ms, course.tz, true));
  const seen = (/** @type {boolean} */ yes) => (yes ? t('observed') : t('estimated'));
  const min = (/** @type {number|null} */ m) => (m === null ? null : Math.round(m * 10) / 10);
  const states = /** @type {Record<string, string>} */ ({ finished: t('Finished'), left: t('Left early') });
  return toCsv([
    [t('Day'), t('Group'), t('Players|number'), t('Cart or walking'), t('Carts'), t('Booked start'), t('Actual start'), t('Start observed or estimated'), t('Interval, minutes'), t('Turn'), t('Turn observed or estimated'), t('Finish|time'), t('Finish observed or estimated'),
      t('Holes|number'), t('Round, minutes'), t('Time par, minutes'), t('Vs. time par, minutes'), t('Slow play, minutes'), t('Held up, minutes'), t('Play suspended, minutes'), t('Status')],
    ...sheetRows(report, folded, course).map(({ r, g, gap }) => [day, bookingName(g, r.id), r.size, r.mode === 'walk' ? t('Walking') : t('Riding'), r.carts, time(r.tee), time(r.start), seen(r.observed.start), min(gap),
      time(r.turn), r.turn === null ? null : seen(r.observed.turn), time(r.finish), r.finish === null ? null : seen(r.observed.finish), r.holes, min(r.minutes), min(r.goal), min(r.over), min(r.own), min(r.held), r.stopped, states[r.state] ?? t('On the course now')]),
  ]);
}

/* ---------- Over time ---------- */

/** @typedef {import('../../core/history.js').TrendRow & {slow: number|null, goal: number|null, over: number|null}} Row  slow: minutes lost through slow play per group, a quick group counts as 0 */

/** @param {Course} course @param {DayLog} log @param {number} now @returns {Row} */
function rowOf(course, log, now) {
  const [row] = trend(course, [log], now);
  const counted = dayReport(course, foldDay(inOrder(log.events)), endOf(log.day, course, now)).rounds.groups.filter(r => r.counted);
  return { ...row, slow: slowPerGroup(counted), goal: mean(counted.map(r => r.goal)), over: mean(counted.map(r => r.over)) };
}

/** Average over days, every round counts the same. @param {Row[]} rows @param {(r: Row) => number|null} value @param {'rounds'|'starts'} [weight] */
function across(rows, value, weight = 'rounds') {
  const known = rows.filter(r => value(r) !== null && r[weight] > 0), all = known.reduce((s, r) => s + r[weight], 0);
  return all ? known.reduce((s, r) => s + Number(value(r)) * r[weight], 0) / all : null;
}

/** @param {{store: Store, course: Course, days: string[]|null, views: any}} p */
function OverTime({ store, course, days, views }) {
  const [reach, setReach] = useState(30);
  const past = useMemo(() => (days ?? []).filter(d => d < store.today), [days, store.today]);
  const picked = useMemo(() => past.filter(d => reach === 0 || d >= addDays(store.today, -reach)), [past, reach, store.today]);
  const { logs, done, failed, retry } = useLogs(store, picked);
  // Each day is worked out once, however many follow.
  const cache = useMemo(() => /** @type {Map<string, Row>} */ (new Map()), [store, course]);
  const now = store.now();
  const rows = useMemo(() => logs.map(l => {
    let row = cache.get(l.day);
    if (!row) cache.set(l.day, row = rowOf(course, l, now));
    return row;
  }).filter(r => r.groups > 0).sort((a, b) => (a.day < b.day ? -1 : 1)), [logs, cache]);
  const save = useCallback(() => download(`tee-sheepa-${rows[0].day}-${rows[rows.length - 1].day}.csv`, trendCsv(rows), 'text/csv;charset=utf-8'), [rows]);
  const body = useMemo(() => rows.length > 0 && html`<${TimeBody} rows=${rows} course=${course} />`, [rows, course]);
  const title = rows.length ? t('Pace of play, {from} to {to}', { from: dayText(rows[0].day, { ...SHORT, year: 'numeric' }), to: dayText(rows[rows.length - 1].day, { ...SHORT, year: 'numeric' }) }) : '';
  return html`
    <${PrintHead} course=${course} title=${title} />
    <div class="toolbar reports-tools">
      ${views}
      ${past.length > 0 && past[past.length - 1] < addDays(store.today, -30) && html`<${Choice} label=${t('Period')} value=${reach} onChange=${setReach} options=${[[30, t('30 days')], [90, t('90 days')], [0, t('All days')]]} />`}
      ${rows.length > 0 && done && html`<div class="end"><button class="btn" type="button" onClick=${save}><${Icon} name="download" size=${16} />${t('Export CSV')}</button><${PrintButton} /></div>`}
    </div>
    ${failed ? html`<${ReadError} onRetry=${retry} />`
      : rows.length ? html`<div class=${cx('reports', !done && 'reports-old')} aria-busy=${!done}>${body}</div>`
      : !days || !done ? html`<${Waiting} />`
      : html`<div class="panel"><div class="empty"><h2>${t('No trend data yet')}</h2><p>${t('Trends include completed days only. Check back tomorrow or open a daily report.')}</p><a class="btn" href="#/reports">${t('Open daily report')}</a></div></div>`}`;
}

/** @param {{rows: Row[], course: Course}} p */
function TimeBody({ rows, course }) {
  const days = rows.map(r => r.day);
  const goal = across(rows, r => r.goal) ?? course.goal.cart;
  const week = weekdays(rows);
  const share = (/** @type {number} */ v) => t('{p}%', { p: Math.round(v) });
  const played = (/** @type {number} */ k) => n(rows[k].groups, '1 group', '{n} groups');
  const min = (/** @type {number} */ m) => t('{m} min', { m: Math.round(m) });
  return html`
    <p class="reports-lead">${flow(timeSummary(rows, week))}</p>
    <section class="panel" aria-labelledby="average-title">
      <div class="panel-head"><h2 id="average-title">${t('Average round')}</h2></div>
      <div class="panel-body"><${DayChart} days=${days} label=${t('Average round by day')} format=${span} axis=${hoursText} steps=${[5, 10, 15, 30, 60]} note=${played}
        goal=${{ value: goal, label: t('Time par {time}', { time: span(goal) }) }} series=${[{ key: 'ink', label: t('Average round'), values: rows.map(r => r.average) }]} /></div>
    </section>
    <div class="reports-pair even">
      <section class="panel" aria-labelledby="share-title">
        <div class="panel-head"><h2 id="share-title">${t('Time par and start performance')}</h2></div>
        <div class="panel-body"><${Legend} items=${[['ok line', t('Rounds within time par')], ['ink line', t('Starts within 5 min of tee time')]]} />
          <${DayChart} days=${days} label=${t('Percentages by day')} format=${share} range=${[0, 100]} steps=${[25]} note=${played}
            series=${[{ key: 'ink', label: t('Starts on time'), values: rows.map(r => r.onTime === null ? null : r.onTime * 100) }, { key: 'ok', label: t('Within time par'), values: rows.map(r => r.onGoal === null ? null : r.onGoal * 100) }]} /></div>
      </section>
      <section class="panel" aria-labelledby="lost-title">
        <div class="panel-head"><h2 id="lost-title">${t('Minutes lost per group')}</h2></div>
        <div class="panel-body"><${Legend} items=${[['bad', t('Slow play')], ['info', t('Held up|minutes')]]} />
          <${DayChart} bars days=${days} label=${t('Minutes lost per group by day')} format=${min} axis=${String} note=${played}
            series=${[{ key: 'bad', label: t('Slow play'), values: rows.map(r => r.slow) }, { key: 'info', label: t('Held up|minutes'), values: rows.map(r => r.held) }]} />
          <p class="muted small reports-under">${SUM()}</p></div>
      </section>
    </div>
    ${week && html`<${Weekdays} week=${week} />`}
    <section class="panel" aria-labelledby="days-title">
      <div class="panel-head"><h2 id="days-title">${t('Day by day')}</h2><span class="muted small">${n(rows.length, '1 day', '{n} days')}</span></div>
      <div class="scroll-x"><table class="table reports-tight reports-days"><thead><tr><th scope="col">${t('Day')}</th><th scope="col" class="num">${t('Groups')}</th><th scope="col" class="num">${t('Average round')}</th><th scope="col" class="num">${t('Vs. time par')}</th><th scope="col" class="num">${t('Within time par')}</th>
          <th scope="col" class="num">${t('Started on time')}</th><th scope="col" class="num">${t('Slow play per group')}</th><th scope="col" class="num">${t('Wait time per group')}</th></tr></thead>
        <tbody>${[...rows].reverse().map(r => html`<tr key=${r.day}><th scope="row"><a href=${`#/reports/${r.day}`}>${alone(dayText(r.day, { weekday: 'short', day: 'numeric', month: 'long' }))}</a></th><td class="num">${r.groups}</td><td class="num strong">${r.average === null ? t('Not known') : span(r.average)}</td>
          <td class="num">${r.over === null ? '' : t('{m} min', { m: signed(r.over) })}</td><td class="num">${percent(r.onGoal)}</td><td class="num">${percent(r.onTime)}</td><td class="num">${minutes(r.slow)}</td><td class="num">${minutes(r.held)}</td></tr>`)}</tbody></table></div>
    </section>`;
}

/** @typedef {{name: string, days: number, average: number, over: number}} Weekday */

/** Monday to Sunday, once every weekday that was played has come round at least twice. @param {Row[]} rows @returns {Weekday[]|null} */
function weekdays(rows) {
  /** @type {Row[][]} */
  const sets = Array.from({ length: 7 }, () => []);
  for (const r of rows) if (r.average !== null) sets[(new Date(`${r.day}T12:00:00Z`).getUTCDay() + 6) % 7].push(r);
  const some = sets.filter(s => s.length);
  if (some.length < 2 || some.some(s => s.length < 2)) return null;
  return some.map(s => ({ name: dayText(s[0].day, { weekday: 'long' }), days: s.length, average: Number(across(s, r => r.average)), over: Number(across(s, r => r.over)) }));
}

/** The slowest weekday, or several when they are level. @param {Weekday[]} week */
const slowest = week => { const most = Math.max(...week.map(w => Math.round(w.average))); return week.filter(w => Math.round(w.average) === most); };

/** @param {Row[]} rows @param {Weekday[]|null} week @returns {string[]} */
function timeSummary(rows, week) {
  const groups = rows.reduce((s, r) => s + r.groups, 0), average = across(rows, r => r.average), over = Math.round(across(rows, r => r.over) ?? 0);
  const out = [t('{groups} groups on {days} days.', { groups, days: rows.length })];
  if (average === null) return [...out, t('No finishes recorded, so average round time is unavailable.')];
  const time = span(average);
  out.push(over > 0 ? t('Average round {time}, {m} min over time par.', { time, m: over }) : over < 0 ? t('Average round {time}, {m} min under time par.', { time, m: -over }) : t('Average round {time}, on time par.', { time }));
  const last = rows[rows.length - 1].day, recent = rows.filter(r => r.day > addDays(last, -7)), before = rows.filter(r => r.day <= addDays(last, -7) && r.day > addDays(last, -14));
  const [a, b] = [across(recent, r => r.over), across(before, r => r.over)];
  if (recent.length >= 4 && before.length >= 4 && a !== null && b !== null) {
    const m = Math.round(a - b);
    out.push(m > 1 ? t('The last 7 days averaged {m} min slower than the previous 7.', { m }) : m < -1 ? t('The last 7 days averaged {m} min faster than the previous 7.', { m: -m }) : t('The last 7 days were in line with the previous 7.'));
  }
  const [first, second, ...more] = week ? slowest(week) : [];
  if (first && !second) out.push(t('Slowest weekday to date: {day}, averaging {time}.', { day: first.name, time: span(first.average) }));
  else if (first && !more.length) out.push(t('Slowest weekdays to date: {a} and {b}, averaging {time}.', { a: first.name, b: second.name, time: span(first.average) }));
  return out;
}

/** @param {{week: Weekday[]}} p */
function Weekdays({ week }) {
  const most = Math.max(1, ...week.map(w => w.over)), slow = slowest(week), fewest = Math.min(...week.map(w => w.days));
  return html`
    <section class="panel" aria-labelledby="week-title">
      <div class="panel-head"><h2 id="week-title">${t('By weekday')}</h2></div>
      <table class="table reports-tight reports-week"><thead><tr><th scope="col">${t('Weekday')}</th><th scope="col" class="num wide">${t('Days')}</th><th scope="col" class="num">${t('Average round')}</th><th scope="col">${t('Minutes over time par')}</th></tr></thead>
        <tbody>${week.map(w => html`<tr><th scope="row">${w.name}${slow.includes(w) && html` <small>${t('slowest')}</small>`}</th><td class="num wide">${w.days}</td><td class="num strong">${span(w.average)}</td>
          <td><span class="reports-bar"><i class=${cx(slow.includes(w) && 'on')} style=${{ width: `${(Math.max(0, w.over) / most) * 100}%` }}></i></span><b>${signed(w.over)}</b></td></tr>`)}</tbody></table>
      ${fewest < 5 && html`<p class="panel-body muted small">${t('Some weekdays have only {n} days of data. Treat as an indication.', { n: fewest })}</p>`}
    </section>`;
}

/** @param {Row[]} rows */
const trendCsv = rows => {
  const min = (/** @type {number|null} */ m) => (m === null ? null : Math.round(m * 10) / 10), share = (/** @type {number|null} */ s) => (s === null ? null : Math.round(s * 1000) / 10);
  return toCsv([
    [t('Day'), t('Groups'), t('Rounds with a recorded finish'), t('Average round, minutes'), t('Vs. time par, minutes'), t('Within time par, percent'), t('Starts recorded'), t('Started on time, percent'), t('Slow play per group, minutes'), t('Wait time per group, minutes')],
    ...rows.map(r => [r.day, r.groups, r.rounds, min(r.average), min(r.over), share(r.onGoal), r.starts, share(r.onTime), min(r.slow), min(r.held)]),
  ]);
};
