/**
 * Shared shapes. The app has no build step: these types are only read by the
 * type checker (`npm run check`) and by people.
 *
 * Two units are used everywhere and never mixed:
 *   - `Ms`   wall-clock time, milliseconds since 1970 (what Date.now() returns)
 *   - `Min`  minutes on the play clock (weather holds taken out), see core/pace.js
 */
export type Ms = number;
export type Min = number;

/** [longitude, latitude], the order GeoJSON uses. */
export type LonLat = [number, number];

export type Mode = 'cart' | 'walk';

export interface Hole {
  /** What people call it: "7", or "R7" on a course with named nines. */
  label: string;
  par: number;
  /** Length in the course's unit (yards or metres). */
  length: number | null;
  /** Time par: minutes a group of four in carts should need, including the walk to the next tee. */
  mins: number;
  /** Fewest minutes that must pass before the next group can start this hole. */
  gap: number;
  /** Line of play from the tee to the green. Needed for the map and for trackers. */
  line?: LonLat[];
}

/** An order in which holes are played. A nine-hole course has "18 holes" as 1..9 twice. */
export interface Route {
  id: string;
  name: string;
  /** Indexes into Course.holes. The same hole may appear more than once. */
  holes: number[];
}

export interface MapFeature {
  kind: 'course' | 'fairway' | 'green' | 'tee' | 'bunker' | 'water' | 'rough' | 'trees' | 'path' | 'building';
  points: LonLat[];
}

export interface CourseMap {
  features: MapFeature[];
  /** Shown on the map. Required when the data came from OpenStreetMap. */
  credit: string;
  /** True when shapes were drawn from the hole lines and not surveyed. */
  sketched?: boolean;
  /** A photo from above that comes with the course: south west and north east corners. */
  photo?: { src: string; sw: LonLat; ne: LonLat; credit: string };
}

export interface Course {
  name: string;
  /** IANA time zone, for example "America/Los_Angeles". */
  tz: string;
  units: 'yd' | 'm';
  /** Minutes between tee times. 7.5 means 7 and 8 in turn. */
  interval: number;
  /** Goal for the main route, in minutes. */
  goal: { cart: number; walk: number };
  holes: Hole[];
  routes: Route[];
  /** Minutes over time par at which a group is worth watching, and worth a visit. */
  limits: { watch: number; act: number };
  /** Count groups as teed off at their tee time unless told otherwise. */
  assumeOnTime: boolean;
  /** Days a booking name is kept before it is erased. 0 means names are erased overnight. */
  keepNamesDays: number;
  map: CourseMap | null;
  /** Shown beside the name of the course. The logo is a data URL, or a file that comes with the app. */
  brand?: { color: string; logo: string | null };
  demo?: boolean;
}

/** How a position is known, best first. */
/** phone: a golfer who shares the position of their own phone. */
export type Source = 'tracker' | 'phone' | 'marshal' | 'shop';

export interface Sighting {
  at: Ms;
  /** Position along the group's own route, 0 for the first hole they play. */
  i: number;
  /** Share of the hole already played, 0 to 1. null when nobody said. */
  part: number | null;
  src: Source;
}

/**
 * talked: asked to catch up. helped: looked for a ball, raked a bunker, rode along.
 * reason: a lost ball, a ruling, somebody hurt. waved: let the next group through.
 * skipped: moved up a hole. missed: nobody found them.
 */
export type VisitOutcome = 'talked' | 'helped' | 'reason' | 'waved' | 'skipped' | 'missed';

export interface CallNote {
  at: Ms;
  kind: 'sent' | 'visit' | 'snooze';
  outcome?: VisitOutcome;
  until?: Ms;
  by?: string;
}

export interface Group {
  id: string;
  tee: Ms;
  name: string;
  size: number;
  mode: Mode;
  /** Route id. */
  route: string;
  /** Index on the route where they begin. Not 0 in a shotgun start. */
  from: number;
  /** Cart numbers as the staff write them, "12, 14". Marshals know groups by their carts. */
  carts: string;
  note: string;
  status: 'booked' | 'finished' | 'left' | 'noshow';
  startedAt: Ms | null;
  finishedAt: Ms | null;
  seen: Sighting[];
  calls: CallNote[];
  tracker: string | null;
}

export interface Hold {
  from: Ms;
  to: Ms | null;
  reason: string;
}

/** Everything that happened on one day, folded from its events. */
export interface Day {
  groups: Record<string, Group>;
  holds: Hold[];
  /** Carts have to stay on the paths now. */
  pathOnly: boolean;
  /** When they had to. The first period of a day counts from its beginning. */
  paths: { from: Ms; to: Ms | null }[];
}

/** One line in the day's log. Nothing is ever edited: a mistake is undone by a later event. */
export type DayEvent = {
  id: string;
  at: Ms;
  by?: string;
} & (
  | { type: 'group.add'; group: string; tee: Ms; name: string; size: number; mode: Mode; route: string; from?: number; carts?: string; note?: string }
  | { type: 'group.edit'; group: string; patch: Partial<Pick<Group, 'tee' | 'name' | 'size' | 'mode' | 'route' | 'from' | 'carts' | 'note'>> }
  | { type: 'group.remove'; group: string }
  | { type: 'group.start'; group: string }
  | { type: 'group.finish'; group: string }
  | { type: 'group.leave'; group: string }
  | { type: 'group.noshow'; group: string }
  | { type: 'group.reopen'; group: string }
  | { type: 'seen'; group: string; i: number; part?: number | null; src: Source }
  | { type: 'call.sent'; group: string }
  | { type: 'call.visit'; group: string; outcome: VisitOutcome }
  | { type: 'call.snooze'; group: string; until: Ms }
  | { type: 'tracker.give'; group: string; tracker: string }
  | { type: 'tracker.take'; tracker: string }
  | { type: 'hold.start'; reason?: string }
  | { type: 'hold.end' }
  | { type: 'paths'; only: boolean }
  | { type: 'undo'; ref: string }
);

/** Latest reading from a tracker, kept out of the log. */
export interface LiveFix {
  at: Ms;
  i: number;
  part: number;
  point?: LonLat;
  /** It comes from a golfer's own phone. */
  phone?: boolean;
}

/** The phone of a golfer who shares its position for one round. Only the latest position is kept, null until there is one. */
export interface PhoneDot {
  id: string;
  group: string;
  at: Ms | null;
  point: LonLat | null;
}

/** What a golfer's phone may know: their own round, no names and nothing about others. */
export interface Round {
  /** Of the group. */
  id: string;
  course: string;
  color: string;
  logo: string | null;
  units: 'yd' | 'm';
  tz: string;
  tee: Ms;
  size: number;
  /** When they teed off, or should. */
  start: Ms;
  /** Minutes the round should take. */
  goal: number;
  /** The phone stops sharing then at the latest. */
  until: Ms;
  /** Milliseconds for which play was stopped since the start. */
  stopped: Ms;
  /** Why play is stopped at the moment, an empty text when nobody said why. Null while it goes on. */
  stop: string | null;
  /** Another text here means that the pro shop has changed the tee time or the holes of the group. */
  mark: string;
  /** In the order the group plays them. `green` is null when the map only has a line. */
  holes: { label: string; par: number; length: number | null; line?: LonLat[]; green: LonLat[] | null }[];
}
/** A group that golfers can say they are in. `hole` is where it starts. */
export interface OpenTime {
  id: string;
  tee: Ms;
  size: number;
  hole: string;
  holes: number;
}

/** A device that reports positions. It belongs to the course, not to a golfer. */
export interface TrackerInfo {
  /** The name the device sends, for example "CART07" or an IMEI. */
  id: string;
  /** What people call it. */
  label: string;
  heardAt: Ms | null;
  /** Percent. */
  battery: number | null;
  charging: boolean | null;
  /** The group that carries it today. */
  group: string | null;
}

/** One position sent by a device, whatever format it came in. */
export interface Reading {
  device: string;
  /** Time on the device, or the time of arrival when the device clock is wrong. */
  at: Ms;
  /** null when the device only said that it is alive. */
  point: LonLat | null;
  /** Metres, when the device says so. */
  accuracy: number | null;
  battery: number | null;
  charging: boolean | null;
}

export type GroupState =
  | 'booked'
  | 'late'
  | 'ok'
  | 'watch'
  | 'slow'
  | 'held'
  | 'finished'
  | 'left'
  | 'noshow';

export type Trust = 'live' | 'seen' | 'guess';

export interface HoleTime {
  /** Minutes spent on the hole. */
  mins: Min;
  /** Minutes over (+) or under (-) time par. */
  over: Min;
  /** The part of `over` spent waiting for the group in front. */
  held: Min;
  /** False when this was worked out from the tee time and never observed. */
  known: boolean;
}

export interface GroupView {
  id: string;
  group: Group;
  state: GroupState;
  /** Holes on this group's route, as indexes into Course.holes, beginning where they begin. */
  path: number[];
  startAt: Ms;
  finishAt: Ms;
  /** Position on `path`: 6.4 is four tenths of the way down their seventh hole. */
  pos: number;
  /** Index into Course.holes of the hole they are on, or null when not on the course. */
  hole: number | null;
  trust: Trust;
  /** The position comes from a golfer's own phone. */
  phone: boolean;
  /** Minutes since somebody or something last confirmed the position. null when nobody has. */
  seenAgo: Min | null;
  /** Time par for what they have played so far. */
  due: Min;
  /** Minutes over time par now. Always own + held. */
  over: Min;
  /** Lost through their own play. */
  own: Min;
  /** Lost waiting for the group in front. */
  held: Min;
  /** Own playing speed: 1 is time par, 1.2 is 20 percent slower. */
  speed: number;
  /** One entry per completed hole on `path`. */
  times: HoleTime[];
  /** Minutes spent on the current hole so far. */
  onHole: Min;
  /** The group directly in front on the course. */
  ahead: string | null;
  /** Minutes that group is in front, measured at this group's position. */
  gapAhead: Min | null;
  /** Holes standing empty between that group and this one, as indexes into Course.holes. */
  open: number[];
  /** They are right behind the group in front and could not play faster. */
  stuck: boolean;
  /** The group at the head of the line they are stuck in. */
  heldBy: string | null;
  /** A group in front that nobody has seen, so the blame is not certain. */
  doubt: string | null;
}

/** A place where sending somebody would help. */
export interface Call {
  /** slow: one group with room in front. backup: a line with nobody to blame. */
  kind: 'slow' | 'backup';
  /** The group at the head of the line. */
  group: string;
  /** Index into Course.holes. */
  hole: number;
  /** Groups standing in line behind them now. */
  waiting: string[];
  /** Groups that will finish later because of it, counting those not there yet. */
  affected: string[];
  /** Minutes those groups lose in total if nothing changes, compared with the group picking up the pace now. */
  lost: Min;
  /** The same in hours of golfers' time. */
  golferHours: number;
  stage: 'new' | 'sent' | 'visited' | 'snoozed';
  /** Time of the last action on this call. */
  since: Ms | null;
  visits: number;
  /** Minutes won back since the last visit, below 0 when they lost more. null without a visit, or before they have played a hole. */
  gained: Min | null;
}

export interface Board {
  now: Ms;
  groups: GroupView[];
  byId: Record<string, GroupView>;
  /** Most costly first. */
  calls: Call[];
  onCourse: number;
  finished: number;
  /** Minutes the first tee is running late for the next group. */
  teeLate: Min;
  /** Last confirmed position of any group now on the course. */
  lastSeenAt: Ms | null;
  hold: Hold | null;
  pathOnly: boolean;
  /** How fast the whole field plays compared with the goal: 1.06 is 6 percent slower. 1 until enough groups are out. */
  field: number;
  sunset: Ms | null;
  /** Groups that will not finish in daylight. */
  dark: string[];
}
