// The page for golfers without a server and without going to California: a
// made-up walk along the real holes of the Stanford Golf Course.
// @ts-check
import { planAround, pointAlong } from '../core/geo.js';
import { foldDay } from '../core/day.js';
import { looseGroup, openTimes, roundFor } from '../core/round.js';
import { DEMO_DAY, DEMO_START, makeDemo } from './day.js';
import { atTime } from '../core/time.js';

/** Seconds the made-up golfer needs for a hole, and how much quicker that is than a real one. */
const A_HOLE = 75, QUICK = 10;

/** @param {string} [wanted] a group from a code of its own, which can be on the course already */
export function demoRound(wanted) {
  const demo = makeDemo(), { course } = demo, now = atTime(DEMO_DAY, DEMO_START, course.tz), day = foldDay(demo.at(now, []).events);
  return {
    course,
    time: openTimes(course, day, now).find(t => t.id === wanted) ?? null,
    /** First without a group, as after every scan. A moment later the made-up pro shop has typed the name. @param {string} name @param {boolean} known */
    round(name, known) {
      const next = openTimes(course, day, now).find(t => t.id === wanted) ?? openTimes(course, day, now).find(t => t.tee > now + 60_000);
      return { number: 23, name, ...roundFor(course, known && next ? day.groups[next.id] : looseGroup(course, now), [], now), start: Date.now() };
    },
    /** Walks from the first tee on, and stands still for a moment before each shot. @param {import('../core/types.d.ts').Round} round @param {(fix: {at: number, point: import('../core/types.d.ts').LonLat, accuracy: number|null}) => void} take */
    watch(round, take) {
      const start = Date.now();
      const step = () => {
        const t = (Date.now() - start) / 1000 / A_HOLE + 0.12, i = Math.floor(t) % round.holes.length, line = round.holes[i].line;
        if (!line) return;
        const plan = planAround(line[0]), s = (t % 1) * 4, part = Math.min(1, (Math.floor(s) + Math.min(1, (s % 1) * 1.6)) / 4);
        const { point, angle } = pointAlong(line.map(plan.xy), part), off = 9 * Math.sin(3 * t);
        // The clock runs as fast as this golfer, or core/locate.js could not believe the speed.
        take({ at: start + (Date.now() - start) * QUICK, point: plan.lonLat([point[0] - Math.sin(angle) * off, point[1] + Math.cos(angle) * off]), accuracy: 5 });
      };
      step();
      const timer = setInterval(step, 1000);
      return () => clearInterval(timer);
    },
  };
}
