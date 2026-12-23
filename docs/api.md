# Server API

The server is optional. It keeps one course and shares it between the pro shop, the marshals' phones and the trackers. The app speaks to it with the requests below. Anything else that speaks HTTP can do the same.

All bodies are JSON. Times are milliseconds since 1970. Days are `YYYY-MM-DD` on the course's own calendar. An error has a status of 400 or more and a body such as `{"error": "This link no longer works. Ask the manager for a new one."}`, a sentence that can be shown to people.

## Who may do what

A person opens a link that ends in `#k=<key>`. The part after `#` never leaves the browser in a request, the app sends the key in a header: `Authorization: Bearer <key>`. The server stores only a SHA-256 hash of it. After 30 wrong keys within ten minutes an address has to wait, the answer is then 429.

| Role | Read | Write |
|---|---|---|
| `manager` | everything | everything |
| `shop` | the day, the course, trackers | events, trackers |
| `marshal` | the day, the course, trackers | events of the types `seen`, `group.start`, `group.finish`, `group.leave`, `group.noshow`, `group.reopen`, `call.*`, `hold.*`, and `undo` of an event written with the same link |
| `display` | the day and the course | nothing |

Trackers and golfers' phones do not have a role. Trackers share one address with a secret in it, and each phone has a key that can only say where it is, see below.

## Requests

### `GET /api/hello` (no key)

`{"app": "tee-sheepa", "version": "1.0.0", "claimed": true, "course": "Stanford Golf Course"}`

`course` is null until there is one.

### `POST /api/claim` (no key)

Body `{"name": "Alex"}`, the name is optional. A new server belongs to the first person who claims it. Answers 201 with `{"key": "...", "role": "manager", "name": "Alex"}`, or 409 when somebody was earlier.

### `GET /api/sync?day=2026-12-22&since=41&gen=1&rev=3`

What has changed since the last time. The app asks every 15 seconds while it is visible. Without `day` it is today at the course. A page from another site can send everything after the `?` in the header `X-Ask` instead. The address then stays the same, and the browser does not ask for permission before every request.

```json
{
  "now": 1766430000000,
  "day": "2026-12-22",
  "gen": 1,
  "seq": 57,
  "full": false,
  "events": [],
  "rev": 3,
  "course": null,
  "live": {"g1a2b3": {"at": 1766429990000, "i": 6, "part": 0.4, "point": [-122.19, 37.42]}},
  "phones": [{"id": "p1", "group": "g1a2b3", "at": 1766429990000, "point": [-122.19, 37.42]}],
  "trackers": [{"id": "CART07", "label": "Cart 7", "heardAt": 1766429990000, "battery": 87, "charging": false, "group": "g1a2b3"}],
  "me": {"role": "marshal", "name": "Sam"}
}
```

* `events` holds the events with a sequence number above `since`, in the order they arrived. `seq` is the number to send next time.
* `gen` changes when a day was rewritten (names erased, a backup restored, the day deleted). When the `gen` in the request differs, or `since` is missing or too high, the answer holds the whole day and `full` is true: replace what you have.
* `course` is null when the `rev` in the request is still right. `rev` is 0 and `course` is null while there is no course.
* `live`, `phones` and `trackers` replace the earlier ones. `phones` and `trackers` are empty lists for a `display`, and it gets no `point` in `live` when that comes from a golfer's phone.
* `at` and `point` of a phone are null until it has sent a position.

### `POST /api/events`

Body `{"day": "2026-12-22", "events": [...]}` with the events of [core/types.d.ts](../core/types.d.ts), 500 at most. Answers `{"seq": 58}`. Sending an event twice does no harm, its `id` is known. The server writes the name on the link into `by`, and pulls a time that lies in the future back to now. All events of a request are stored, or none. A day holds 5,000 events, after that the answer is 413.

### `PUT /api/course`

Body `{"course": {...}, "rev": 3}` with the revision you changed. Answers `{"rev": 4}`, or 409 when somebody else was faster.

### `GET /api/days`

`{"days": [{"day": "2026-12-22", "groups": 52}]}`, newest first.

### `DELETE /api/days/2026-12-22` (manager)

Erases the log of that day. This and the other deletes answer `{"ok": true}`.

### `GET /api/links`, `POST /api/links`, `DELETE /api/links/<id>` (manager)

`GET` answers `{"links": [{"id": "...", "role": "marshal", "name": "Sam", "createdAt": 1766430000000, "usedAt": null, "me": false}]}`. `POST` takes `{"role": "marshal", "name": "Sam"}` and answers 201 with the same fields plus `key`, the only time it is shown. The last manager link cannot be deleted.

### `PUT /api/trackers/<id>`, `DELETE /api/trackers/<id>` (manager, shop)

`PUT` takes `{"label": "Cart 7"}`, and adds the device when it is new. `DELETE` forgets a device until it reports again.

### `GET /api/track-address`, `POST /api/track-address` (manager)

`{"path": "/track/<secret>"}`. `POST` makes a new secret, the old one stops working.

### `GET /api/backup`, `POST /api/restore` (manager)

The backup is the same file the app makes on its own, see [core/backup.js](../core/backup.js). Links and secrets are not in it. Restoring replaces the course and all days. It answers `{"ok": true, "skipped": 0}` with the number of entries that could not be read, or 400 when there is no course in the file. A backup of a server without a course answers 409.

## Golfers' phones

A golfer opens `round.html#<code>`, says which tee time is theirs, and shares the position of the phone until the round is over. See [server/phones.js](../server/phones.js).

### `GET /api/phones`, `POST /api/phones`, `DELETE /api/phones`

`GET` answers `{"code": "..."}`, or null while sharing is switched off (manager, shop, marshal). `POST` switches it on or makes a new code (manager). `DELETE` switches it off and disconnects every phone (manager).

### `DELETE /api/phones/<group>` (manager, shop)

Disconnects the phones of one group.

### `POST /api/round` (no key)

With `{"code": "..."}` it answers with the name, the logo and the color of the course, and `times`: the groups that are out or start within two hours, each with `id`, `tee`, `size`, `hole` and `holes`. There are no names in it.

With `{"code": "...", "group": "..."}` it connects a phone. Answers 201 with a `key`, `tee`, `until`, `mark`, `stop`, and the holes in the order the group plays them, each with `label`, `par`, `length`, `line` and `green`. A group can have eight phones. When it is full, one that never sent a position, or none for twenty minutes, makes room.

### `POST /api/round/here`, `GET /api/round`, `DELETE /api/round` (key of a phone)

`POST` takes `{"points": [{"ago": 0, "lon": -122.19, "lat": 37.42, "accuracy": 6}]}`, 20 at most. `ago` is how many milliseconds old a position is, because the clocks of phones can be wrong. Positions away from the course, and from before the phone was connected, are not used. An empty list only asks for the answer, which is `{"until": 1766447990000, "stop": null, "stopped": 0, "mark": "1766429400000.ab.0"}`. `until` says when it ends at the latest. `stop` is the reason when play is stopped, an empty text when nobody said why, and null while it goes on. `stopped` is how many milliseconds it was stopped since the start. When `mark` is new, the pro shop has changed the tee time or the holes, and `GET` gives the new round. The answer does not say where the group is. `GET` gives the round again after the page was closed. `DELETE` stops it.

When the round is over the answer is 410, and nothing of the phone is left on the server.

## Trackers

### `GET` or `POST /track/<secret>`

Takes positions from phones with Traccar Client or OwnTracks, from a Traccar server that forwards positions, and from LoRaWAN networks. The formats are in [core/trackers.js](../core/trackers.js).

**It always answers 200 with the body `[]`**, also when a position is of no use. Phones send their positions in order and repeat one that was refused for ever, so a single error would silence them. Only a wrong secret gets a 404. (When the daily limit of a free Cloudflare plan is used up, Cloudflare itself answers 503. The phones then try again later, and nothing is lost.)

A device that nobody knows is added to the list. It does nothing until somebody gives it to a group.

The server turns positions into the hole a group is on, writes a `seen` event when they reach the next hole, and keeps only the latest position of each device.
