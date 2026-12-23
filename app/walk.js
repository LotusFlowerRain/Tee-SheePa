// Follows a golfer's own phone: which hole they are on, how far it is to the
// green, and which positions the pro shop gets. Away from the course no
// position leaves the phone.
// @ts-check
import { distance, toGreen } from '../core/geo.js';
import { around, follow, lineOf, restart } from '../core/locate.js';
import { isOnCourse } from '../core/round.js';
import { HOUR, MINUTE } from '../core/time.js';

/** @typedef {import('../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('../core/types.d.ts').Round} Round */
/** @typedef {{at: number, point: LonLat, accuracy: number|null}} Fix */
/** Where the golfer was when the page was last open. `at` is on a clock that stands still while play is stopped. @typedef {{at: number, hole: number, part: number}} Place */
/** What the pro shop says to every position. @typedef {Pick<Round, 'until'|'stopped'|'stop'>} Answer */

/** Milliseconds between two positions for the pro shop. A new hole is told at once. */
const EVERY = 60_000;
/** Milliseconds after which the place for the next time is brought up to date. */
const KEEP = 20_000;
/** Positions kept while there is no signal. */
const MOST = 20;
/** Metres. A vague position says nothing about a hole. */
const VAGUE = 60;
/** Metres. From further away the distance to a green is of no use. */
const FAR = 650;
/** A place from longer ago says less than the time of day. */
const OLD = HOUR;
/** Milliseconds until the next try while something waits, and after which a distance is not shown as if it were new. */
const AGAIN = 8000, STALE = 20_000;
/** How sure it has to be that they are on the next hole to say so after one position. */
const SURE = 0.8;

export class Walk {
  /** @type {Fix|null} */
  fix = null;
  /** The hole of the last good position, as a step on the round. */
  hole = 0;
  /** Not on the course at the moment. */
  away = false;
  /** The phone only gives a rough position: in a building, or because its owner allowed no more. */
  vague = false;
  /** When the pro shop last got a position. @type {number|null} */
  sentAt = null;
  /** The last delivery did not arrive. */
  lost = false;
  /** For the next time the page is opened. @type {Place|null} */
  place = null;
  /** Why play is stopped, an empty text when nobody said why. Null while it goes on. @type {string|null} */
  stop;
  /** When sharing ends at the latest. @type {number} */
  until;
  /** Milliseconds for which play was stopped since the start. */
  #stopped;
  #round;
  #line;
  #send;
  /** @type {import('../core/locate.js').State|null} */
  #state = null;
  /** @type {{at: number, lon: number, lat: number, accuracy: number|null}[]} */
  #waiting = [];
  #last = { at: 0, hole: -1 };
  #tried = 0;
  #busy = false;
  /** A hole that one position spoke for. @type {number|null} */
  #doubt = null;

  /**
   * @param {Round} round @param {(points: object[]) => Promise<Answer|null|void>} send  throws when it did not arrive. Without points it only asks for the answer
   * @param {Place|null} [before] @param {number} [now]
   */
  constructor(round, send, before = null, now = Date.now()) {
    this.#round = round;
    this.#send = send;
    this.stop = round.stop;
    this.until = round.until;
    this.#stopped = round.stopped;
    this.#line = lineOf(/** @type {any} */ (round), round.holes.map((_, i) => i));
    // Many open the page in the middle of a round. Then the first position alone does not say which hole it is.
    const n = round.holes.length, at = now - round.stopped, played = Math.min(n - 0.5, ((at - round.start) / (round.goal * MINUTE)) * n), known = before && at - before.at < OLD && before.hole < n ? before : null;
    if (known || played > 0.7) this.hole = known ? known.hole : Math.floor(played);
    if (this.#line && this.hole) this.#state = known ? restart(this.#line, known.at, known.hole, known.part) : around(this.#line, at, played);
  }

  /** The next position of the phone. @param {Fix} fix */
  async take(fix) {
    this.vague = fix.accuracy !== null && fix.accuracy > VAGUE;
    if (this.vague) return;
    const first = this.fix === null || fix.at - this.fix.at > MINUTE;
    this.fix = fix;
    this.away = !isOnCourse(this.#round.holes, fix.point);
    if (this.away) {
      // Whoever waits in the car park for the end of a storm wants to hear of it. This asks without a position.
      if (this.stop !== null && fix.at - this.#tried >= EVERY) { this.#tried = fix.at; const answer = await this.#send([]); if (answer) this.hear(answer); }
      return;
    }
    // While play is stopped they are on the way to the clubhouse or in it. Their hole is the one they left.
    if (this.stop === null) this.#locate(fix, first);
    if (fix.at - this.#last.at < EVERY && this.#last.hole === this.hole) {
      if (this.lost && fix.at - this.#tried > AGAIN) { this.#tried = fix.at; await this.deliver(); }
      return;
    }
    this.#tried = fix.at;
    this.#last = { at: fix.at, hole: this.hole };
    this.#waiting = [...this.#waiting, { at: fix.at, lon: fix.point[0], lat: fix.point[1], accuracy: fix.accuracy }].slice(-MOST);
    await this.deliver();
  }

  /** Which hole is this? @param {Fix} fix @param {boolean} first  after a pause, or ever */
  #locate(fix, first) {
    if (!this.#line) return;
    const at = fix.at - this.#stopped, place = follow(this.#line, this.#state, { ...fix, at });
    this.#state = place.state;
    if (place.off) { this.#doubt = null; return; }
    if (place.i !== this.hole) {
      // One bad position must not turn the page to another hole. A second one has to agree.
      if (first || this.#doubt === place.i || (place.i === this.hole + 1 && place.sure > SURE)) this.hole = place.i;
      this.#doubt = place.i;
    } else this.#doubt = null;
    if (this.hole === place.i && !(this.place?.hole === place.i && at - this.place.at < KEEP)) this.place = { at, hole: place.i, part: place.part };
  }

  /** Send what is waiting. What does not arrive is tried again with the next position. */
  async deliver() {
    if (this.#busy || !this.#waiting.length) return;
    this.#busy = true;
    const parcel = this.#waiting;
    try {
      // How long ago, because the clock of a phone can be wrong.
      const answer = await this.#send(parcel.map(({ at, ...p }) => ({ ...p, ago: Math.max(0, Date.now() - at) })));
      if (answer) this.hear(answer);
      this.#waiting = this.#waiting.filter(p => !parcel.includes(p));
      this.sentAt = Date.now();
      this.lost = false;
    } catch (error) {
      this.lost = true;
      throw error;
    } finally { this.#busy = false; }
  }

  /** What the pro shop says about the end and about a stop. @param {Answer} answer */
  hear({ until, stopped, stop }) {
    const goesOn = this.stop !== null && stop === null;
    Object.assign(this, { until, stop });
    this.#stopped = stopped;
    if (goesOn && this.fix && !this.away) this.#locate(this.fix, true);
  }

  /** The page comes to the front again. The distance from the last look would be wrong. */
  wake(now = Date.now()) { if (this.fix && now - this.fix.at > STALE) this.fix = null; }

  /** Metres to the green of a hole, null when they are too far away to care. @param {number} i @returns {{front: number|null, middle: number, back: number|null}|null} */
  toGreen(i) {
    const hole = this.#round.holes[i], end = hole?.line?.at(-1);
    if (!this.fix || this.away || !end) return null;
    const far = hole.green ? toGreen(this.fix.point, hole.green) : { front: null, middle: distance(this.fix.point, end), back: null };
    return far.middle < FAR ? far : null;
  }
}
