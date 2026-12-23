// The demo: a made-up Saturday with its own clock. Nothing is saved.
// @ts-check
import { addDays, atTime } from '../../core/time.js';
import { DEMO_DAY, DEMO_START, makeDemo, pastDay } from '../../demo/day.js';
import { Store } from './base.js';

export class DemoStore extends Store {
  kind = /** @type {const} */ ('demo');
  me = 'You';
  /** Demo seconds per real second. 0 is paused. */
  speed = 20;
  #demo = makeDemo();
  /** @type {import('./base.js').DayEvent[]} */
  #own = [];
  #clock;
  #real = performance.now();
  #timer;

  constructor() {
    super();
    this.course = this.#demo.course;
    this.day = DEMO_DAY;
    this.#clock = atTime(DEMO_DAY, DEMO_START, this.course.tz);
    this.last = atTime(DEMO_DAY, 18 * 60 + 30, this.course.tz);
    this.#refresh();
    this.#timer = setInterval(() => { if (this.speed && !document.hidden) this.#tick(); else this.#real = performance.now(); }, 250);
  }
  now() { return this.#clock; }

  /** @param {number} speed */
  setSpeed(speed) { this.#tick(); this.speed = speed; this.changed(); }
  #tick() {
    const real = performance.now();
    this.#clock = Math.min(this.last, this.#clock + (real - this.#real) * this.speed);
    this.#real = real;
    this.#refresh();
  }
  #refresh() {
    Object.assign(this, this.#demo.at(this.#clock, this.#own));
    this.changed();
  }
  /** @param {import('./base.js').DayEvent[]} events */
  async keep(events) { this.#own.push(...events); this.#refresh(); }
  /** The demo day and the fortnight before it. */
  async days() { return Array.from({ length: 15 }, (_, k) => addDays(DEMO_DAY, -k)); }
  /** @param {string} day */
  async read(day) {
    if (day === DEMO_DAY) return this.events;
    let log = this.#past.get(day);
    if (!log) this.#past.set(day, log = pastDay(day));
    return log;
  }
  /** @type {Map<string, import('./base.js').DayEvent[]>} */
  #past = new Map();
  close() { clearInterval(this.#timer); }
}
