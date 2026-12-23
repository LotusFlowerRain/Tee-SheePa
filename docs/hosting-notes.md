# Hosting notes

For whoever maintains the server. The guide for courses is somewhere else.

## Files

* `server/app.js`: one function from a `Request` to a `Response`. It knows no platform.
* `server/data.js`: tables and queries on three functions, `all`, `run` and `transaction`.
* `server/node.js`: Node, `node:sqlite` and the static files. Started with `npm start`.
* `server/worker.js` and `wrangler.jsonc`: Cloudflare, one Durable Object for the course.
* `Dockerfile`: the Node server in a container.

## Settings (Node and Docker)

| Name | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | |
| `HOST` | all addresses | `127.0.0.1` when a proxy on the same computer does HTTPS |
| `DATA_DIR` | `./data`, `/data` in the container | the database `tee-sheepa.db` and the folder `copies` |

* Phones need HTTPS for their location and for working offline, so a proxy or a host that adds HTTPS has to be in front. It must not redirect `/track/` from http to https: a redirected position is lost.
* Keep `DATA_DIR` on a local disk. SQLite in this mode does not work on network drives, and folders that sync to a cloud can damage it.
* Behind a proxy all clients share the proxy's address, and so the limit on wrong keys. Right keys are never limited, so nobody is locked out.
* The container does not run as root. On hosts that mount the volume for root only (Railway does), set the user the host asks for, on Railway with `RAILWAY_RUN_UID=0`. Not tried.

## Copies

* Once a day the server writes `copies/tee-sheepa-<day>.db` and keeps the last seven. To go back to one: stop the server, delete `tee-sheepa.db`, `tee-sheepa.db-wal` and `tee-sheepa.db-shm`, put the copy there under the name `tee-sheepa.db`, start again. Every device remembers how far it had read, so open the app on all of them before anybody enters something new. One that was off can miss new entries of that day.
* Names that should be gone are erased in the older copies too, within a day, also after you have chosen fewer days. A day that you delete stays in these copies for up to seven days.
* The copies are on the same disk. The backup in the app is the one that survives a broken computer.
* Cloudflare keeps 30 days of history for every Durable Object, for its own recovery. Erased names can be in there for that long. Say so in the privacy notes. The positions of golfers' phones are never written, see `server/data.js`: after a restart they are back with the next message, within a minute.

## Cloudflare's free plan

* 100,000 requests and 100,000 written rows a day, counted until midnight UTC, which is the afternoon in California. A position is one request and one written row. An event is two rows, plus one or two for the day.
* A golfer's phone sends one request a minute while its page is open, and nothing is written but the holes it reaches. 60 phones for four and a half hours are 16,200 requests.
* While such phones are connected the object stays awake, because their positions are only in memory. 14 hours of that are 6,500 of the 13,000 GB-s a day.
* 40 trackers every 30 seconds for 12 hours are 57,600 requests. One open screen adds 240 an hour. So 40 trackers every 30 seconds and 10 screens for 12 hours come to about 86,000. Trackers every 60 seconds are the safer advice.
* 5 million read rows a day. Trackers and phones are read once and then kept in memory, so a question from a screen reads about five rows. Keep it that way: 40 trackers read again for every question would use it up.
* When the limit is reached the Worker answers 503, also to trackers. That is on purpose: a phone repeats a position after a 503 and it is not lost.
* Restoring writes two rows for each event. A backup with more than about 45,000 events does not fit into one day of the free plan, then nothing is changed.
* `.assetsignore` has to list what may be served, because the folder with the app is the whole repository. Without it a deployment would publish everything, and fail on the large files in `node_modules`.
* `/index.html` redirects to `/`. A service worker has to store `./` and not `index.html`, since a stored redirect cannot open a page.

## Limits

* A backup of more than 20 MB cannot be restored. A busy day with trackers on every group is about 100 KB (measured: 760 events, 80 KB), so that is roughly 200 such days.
* A day holds 5,000 events. After that people get a message, and trackers go on moving on the map without writing.
