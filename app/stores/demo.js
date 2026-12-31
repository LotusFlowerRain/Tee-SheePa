// The demo: a made-up Saturday with its own clock. Nothing is saved.
// @ts-check
import { addDays, atTime } from '../../core/time.js';
import { ARRIVING, DEMO_DAY, DEMO_START, makeDemo, pastDay } from '../../demo/day.js';
import { Store } from './base.js';

/** Real milliseconds until the first golfer checks in, how long after the first thing somebody has done, and from one to the next. The card must not cover what the visitor wants to try first. */
const FIRST = 40_000, SOON = 6000, NEXT = 40_000;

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
  /** Golfers who check in while somebody is looking. @type {import('./base.js').PhoneDot[]} */
  #guests = [];
  #arrived = 0;
  #next = performance.now() + FIRST;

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
    // One at a time: the next one comes some time after the last one has a name.
    if (this.waiting.length) this.#next = Math.max(this.#next, real + NEXT);
    else if (real >= this.#next) this.arrive();
    this.#refresh();
  }
  /** A golfer scans the code on the counter. */
  arrive() {
    if (this.#arrived >= ARRIVING.length) return;
    const k = this.#arrived++;
    this.#next = performance.now() + NEXT;
    this.#guests.push({ id: `guest-${k}`, number: 71 + k, name: ARRIVING[k], group: null, joined: this.#clock, at: null, point: null });
    this.#refresh();
  }
  #refresh() {
    const { phones, ...rest } = this.#demo.at(this.#clock, this.#own);
    // Who has checked in here goes out with the group. From then on the made-up phones of the group show where it is.
    Object.assign(this, rest, { phones: [...phones, ...this.#guests] });
    this.changed();
  }
  /** @param {string} id @param {{group: string, name: string}} to */
  async placePhone(id, to) {
    this.#guests = this.#guests.map(p => (p.id === id ? { ...p, ...to } : p));
    this.#refresh();
  }
  /** @param {string} id */
  async dropPhone(id) { this.#guests = this.#guests.filter(p => p.id !== id); this.#refresh(); }
  /** @param {import('./base.js').DayEvent[]} events */
  async keep(events) {
    if (!this.#arrived) this.#next = Math.min(this.#next, performance.now() + SOON);
    this.#own.push(...events);
    this.#refresh();
  }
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
