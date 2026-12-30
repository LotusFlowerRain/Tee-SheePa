# Server API

The server is optional. It keeps one course and shares it between the golf shop, the marshals' phones and the golfers who have checked in. [The shared server](#the-shared-server) does the same for many courses. The app speaks to it with the requests below. Anything else that speaks HTTP can do the same.

All bodies are JSON. Times are milliseconds since 1970. Days are `YYYY-MM-DD` on the course's own calendar. An error has a status of 400 or more and a body such as `{"error": "This link is no longer valid. Ask your manager for a new one."}`, a sentence that can be shown to people.

## Who may do what

A person opens a link that ends in `#k=<key>`. The part after `#` never leaves the browser in a request, the app sends the key in a header: `Authorization: Bearer <key>`. The server stores only a SHA-256 hash of it. After 30 wrong keys within ten minutes an address gets the answer 429 to further wrong ones. A right key always works.

| Role | Read | Write |
|---|---|---|
| `manager` | everything | everything |
| `shop` | the day, the course, golfers' phones | events, golfers' phones |
| `marshal` | the day, the course, golfers' phones | events of the types `seen`, `group.start`, `group.finish`, `group.leave`, `group.noshow`, `group.reopen`, `call.*`, `hold.*`, and `undo` of an event written with the same link |
| `display` | the day and the course | nothing |

Golfers' phones do not have a role. Each has a key of its own that opens nothing but its own round, see below.

## Requests

### `GET /api/hello` (no key)

`{"app": "tee-sheepa", "version": "1.0.0", "hosted": false, "claimed": true, "course": "Stanford Golf Course"}`

`course` is null until there is one. `hosted` is true on the shared server.

### `POST /api/claim` (no key)

Body `{"name": "Alex"}`, the name is optional. A new server belongs to the first person who claims it. Answers 201 with `{"key": "...", "role": "manager", "name": "Alex"}`, or 409 when somebody was earlier. A server of your own starts without a code for golfers. On the shared server it is there from the start.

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
  "phones": [{"id": "p1", "number": 23, "name": "Dana", "group": "g1a2b3", "joined": 1766429400000, "at": 1766429990000, "point": [-122.19, 37.42]}],
  "code": "Vb3kQ9xLr0TzYw2a",
  "me": {"role": "shop", "name": "Jo", "hosted": false}
}
```

* `events` holds the events with a sequence number above `since`, in the order they arrived. `seq` is the number to send next time.
* `gen` changes when a day was rewritten (names erased, a backup restored, the day deleted). When the `gen` in the request differs, or `since` is missing or too high, the answer holds the whole day and `full` is true: replace what you have.
* `course` is null when the `rev` in the request is still right. `rev` is 0 and `course` is null while there is no course.
* `live` says where each group is by its phones. `phones` are the golfers who have checked in. Both replace the earlier ones. For any other day than today `live` is empty, while `phones` are always those of today. For a `display`, `phones` is always an empty list and `live` has no `point`.
* `number` is what the phone shows. `name` can be empty. `group` is null until somebody has said who it is. `at` and `point` are null until the phone has sent a position. `denied` is true when the golfer has not allowed the location, otherwise it is missing.
* `code` is the counter code, or null while check-in is switched off. Only `manager` and `shop` get it here.

### `POST /api/events`

Body `{"day": "2026-12-22", "events": [...]}` with the events of [core/types.d.ts](../core/types.d.ts), 500 at most. Answers `{"seq": 58}`. Sending an event twice does no harm, its `id` is known. The server writes the name on the link into `by`, and pulls a time that lies in the future back to now. All events of a request are stored, or none. A day holds 5,000 events, after that the answer is 413. The shared server only takes days from 14 days back to 60 days ahead, the answer to others is 400.

### `PUT /api/course`

Body `{"course": {...}, "rev": 3}` with the revision you changed. Answers `{"rev": 4}`, or 409 when somebody else was faster.

### `GET /api/days`

`{"days": [{"day": "2026-12-22", "groups": 52}]}`, newest first.

### `DELETE /api/days/2026-12-22` (manager)

Erases the log of that day. This and the other deletes answer `{"ok": true}`.

### `GET /api/bell?since=5` (manager, shop)

Hear at once that somebody has checked in. Answers `{"rung": 1766430000006}`, a number that goes up when a golfer checks in, stops, allows the location or takes that back, is given a name or a group, or is disconnected by the golf shop, and when the code changes. Send the last number as `since`. While it is still right, the question stays open until something happens, 25 seconds at most, and then answers in any case. Without `since`, or with another number, the answer comes immediately. The number counts on from the moment the server started, so only look whether it is a different one. Then ask `sync` for what is new.

On the shared server the question does not stay open while no phone is checked in. The answer then comes at once and has a `pause` in milliseconds, `{"rung": 1766430000006, "pause": 4000}`: ask again after that. It is 4 seconds from 5 in the morning to 8 in the evening at the course, and a minute at night.

### `DELETE /api/course` (manager)

Only on the shared server: deletes the course with everything about it, the days, the links, the code and the phones. After that every request to it answers 404, and 410 to the key of a golfer's phone, so that the page ends the round. A server of your own answers 409.

### `GET /api/links`, `POST /api/links`, `DELETE /api/links/<id>` (manager)

`GET` answers `{"links": [{"id": "...", "role": "marshal", "name": "Sam", "createdAt": 1766430000000, "usedAt": null, "me": false}]}`. `POST` takes `{"role": "marshal", "name": "Sam"}` and answers 201 with the same fields plus `key`, the only time it is shown. The last manager link cannot be deleted.

### `GET /api/backup`, `POST /api/restore` (manager)

The backup is the same file the app makes on its own, see [core/backup.js](../core/backup.js). Links and secrets are not in it. Restoring replaces the course and all days. It answers `{"ok": true, "skipped": 0}` with the number of entries that could not be read, or 400 when there is no course in the file. A backup of a server without a course answers 409. A file of more than 20 MB answers 413, on the shared server one of more than 6 MB.

Entries that a newer version does not know any more, such as the hand out of a tracker in a backup of version 1.0, count as skipped.

## Golfers' phones

A golfer opens `round.html#<code>`. The code is the same for everybody. The phone gets a number and a key, and somebody with the role `shop` or `manager` says whose it is. See [server/phones.js](../server/phones.js).

### `GET /api/phones`, `POST /api/phones`, `DELETE /api/phones`

`GET` answers `{"code": "..."}`, or null while check-in is switched off (manager, shop, marshal). `POST` switches it on or makes a new code, and answers with it. The old code stops working, phones that are connected stay (manager). `DELETE` switches it off and disconnects every phone (manager).

### `PUT /api/phones/<id>` (manager, shop)

Says whose phone it is and who they play with, also to correct that later. Body `{"group": "g1a2b3", "name": "Dana"}`, the name can be empty and has 60 letters at most. Answers `{"ok": true}`. 409 when the group is not on the course today, when its round is over, or when it has eight phones and none of them [makes room](#post-apiround-no-key). 404 when the phone is no longer connected. A new group has to be written with `POST /api/events` first.

The name stays with the phone and goes with it. The server never writes it into the log. When a phone moves to another group, the `seen` events that came from it are undone in the first one, as long as the server has not been restarted since.

### `DELETE /api/phones/<id>` (manager, shop)

Disconnects one phone. With the id of a group it disconnects all phones of that group.

### `DELETE /api/phones/waiting` (manager, shop)

Disconnects all phones that nobody has given a group yet.

### `POST /api/round` (no key)

With `{"code": "..."}` it says which course this is: `{"course": "Stanford Golf Course", "color": "#8c1515", "logo": null, "tz": "America/Los_Angeles", "time": null}`. Nothing is stored. There are no other groups in it and no names.

With `"join": true` the phone checks in. `name` is optional. Answers 201 with

* `key`, for the requests below, and `number` and `name`,
* the round: `id` of the group, `course`, `color`, `logo`, `units`, `tz`, `tee`, `size`, `start`, `goal` (the time par) in minutes, `until`, `stopped`, `stop`, `mark`, and `holes` in the order the group plays them, each with `label`, `par`, `length`, `line` and `green`.

Until somebody has said who it is, `id` is an empty text, `mark` is `"loose"`, and the holes are those of the main round. Numbers go from 1 to 99 and then begin again, a number in use is left out.

With `"group": "g1a2b3"` beside the code it is about that group. This is what the code in the panel of a group does (`round.html#<code>.<group>`). Then `time` has its `id`, `tee`, `size`, `hole` and `holes`, and a phone that checks in belongs to it at once. That works from two hours before the tee time.

A code that is wrong or switched off answers 404, and 429 after 30 of them within ten minutes. 409 when the course has no map, when the group is not on the course today, or when it has eight phones and none of them makes room. That does one that has never sent a position two minutes after it checked in, or has sent none for twenty.

60 phones can wait for a group at the same time. When one more comes, it is let in all the same, and the oldest one goes from the internet address that has the most of them.

### `POST /api/round/here`, `GET /api/round`, `DELETE /api/round` (key of a phone)

`POST` takes `{"points": [{"ago": 0, "lon": -122.19, "lat": 37.42, "accuracy": 6}]}`, 20 at most. `ago` is how many milliseconds old a position is, because the clocks of phones can be wrong. Positions away from the course, and from before the phone was connected, are not used. An empty list only asks for the answer. With `"denied": true` beside it the page says that the golfer has not allowed the location, and the next request without it takes that back. The answer is `{"until": 1766447990000, "stop": null, "stopped": 0, "mark": "1766429400000.ab.0"}`. `until` says when it ends at the latest. `stop` is the reason when play is suspended, an empty text when no reason was entered, and null while play continues. `stopped` is how many milliseconds play was suspended since the start. When `mark` is new, the golf shop has said who they play with, or has changed the tee time or the holes, and `GET` gives the new round. The answer does not say where the group is.

`GET` gives `number`, `name` and the round again, after the page was closed or while it awaits confirmation. `DELETE` stops it.

When the round is over the answer is 410, and nothing of the phone is left on the server. The answer is the same when the golf shop has disconnected the phone, and when the course was taken off the shared server.

The server turns positions into the hole a group is on, writes a `seen` event when they reach the next hole, and keeps only the latest position of each phone, in memory.

## The shared server

Many courses at one address, see [server/host.js](../server/host.js). Everything above is the same there, behind `/c/<id>`: `GET /c/k7m2x9pq4r/api/sync`. The id has ten letters and digits. In links and codes it stands before the key, `#k=<id>/<key>` and `round.html#<id>/<code>`. A course that does not exist, or was deleted, answers 404, and 410 to the key of a golfer's phone.

### `GET /api/hello` (no key)

Without an id: `{"app": "tee-sheepa", "version": "1.0.0", "hosted": true, "claimed": true, "course": null}`. The app asks this to find out whether it can offer to put a board online.

### `POST /api/courses` (no key)

Makes a new course. Body `{"name": "Alex"}`, the name of the manager is optional. Answers 201 with `{"id": "k7m2x9pq4r", "key": "...", "role": "manager", "name": "Alex"}`. The course is empty, so `PUT /api/course` or `POST /api/restore` comes next. 429 when there were five from one address within the hour, or 100 from everybody. A course that nobody sets up is deleted after 7 days, one that nobody uses after 400.
