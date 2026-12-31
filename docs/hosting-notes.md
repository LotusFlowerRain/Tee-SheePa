# Hosting notes

For whoever maintains the server. The guide for courses is somewhere else.

## Files

* `server/app.js`: one function from a `Request` to a `Response`. It knows no platform.
* `server/data.js`: tables and queries on three functions, `all`, `run` and `transaction`.
* `server/node.js`: Node, `node:sqlite` and the static files. Started with `npm start`.
* `server/phones.js` and `server/follow.js`: golfers who check in, and the groups they belong to.
* `server/worker.js` and `wrangler.jsonc`: Cloudflare, one Durable Object for the course.
* `server/host.js` and `wrangler.host.jsonc`: the shared server, one Durable Object for each of many courses. See [below](#the-shared-server).
* `Dockerfile`: the Node server in a container.

## Settings (Node and Docker)

| Name | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | |
| `HOST` | all addresses | `127.0.0.1` when a proxy on the same computer does HTTPS |
| `DATA_DIR` | `./data`, `/data` in the container | the database `tee-sheepa.db` and the folder `copies` |

* Phones need HTTPS for their location and for working offline, so a proxy or a host that adds HTTPS has to be in front. It has to let a request stay open for 25 seconds, because that is how the golf shop hears of a golfer at once.
* Keep `DATA_DIR` on a local disk. SQLite in this mode does not work on network drives, and folders that sync to a cloud can damage it.
* Behind a proxy all clients share the proxy's address, and so the limit on wrong keys. Right keys are never limited, so nobody is locked out.
* The container does not run as root. On hosts that mount the volume for root only (Railway does), set the user the host asks for, on Railway with `RAILWAY_RUN_UID=0`. Not tried.

## Copies

* Once a day the server writes `copies/tee-sheepa-<day>.db` and keeps the last seven. To go back to one: stop the server, delete `tee-sheepa.db`, `tee-sheepa.db-wal` and `tee-sheepa.db-shm`, put the copy there under the name `tee-sheepa.db`, start again. Every device remembers how far it had read, so open the app on all of them before anybody enters something new. One that was off can miss new entries of that day.
* Names that should be gone are erased in the older copies too, within a day, also after you have chosen fewer days. A day that you delete stays in these copies for up to seven days.
* The copies are on the same disk. The backup in the app is the one that survives a broken computer.
* Cloudflare keeps 30 days of history for every Durable Object, for its own recovery. Erased names can be in there for that long, those on bookings and those of golfers who had checked in. Say so in the privacy notes. The names of golfers who are checked in are taken out of the daily copies of the Node server. The positions of golfers' phones are never written, see `server/data.js`. After a restart they are back when a golfer looks at the page again.

## Cloudflare's free plan

* 100,000 requests and 100,000 written rows a day, counted until midnight UTC, which is the afternoon in California. An event is two rows, plus one or two for the day. A golfer who checks in is a handful of rows. A position writes nothing but the holes it reaches.
* One open screen asks every 15 seconds, that is 240 requests an hour, and only while it is visible.
* The screens of managers and the golf shop also ask **the bell** (`GET /api/bell`). That question stays open until somebody checks in, 25 seconds at most. So such a screen asks about 2.4 times a minute more, 144 an hour. It goes on while the window is behind others, because that is what it is for. The shared server does it differently while no phone is checked in, see [below](#what-it-costs).
* A golfer's phone sends one position a minute and one at each new hole while its page is open. 60 phones for four and a half hours are 16,200 requests. Until the golf shop has confirmed the check-in, the page also asks every 4 seconds, and after five minutes every 30 seconds.
* When the page comes from another address than the server, the browser asks for permission first (`OPTIONS`) and remembers the answer for two hours at most. Those are requests too.
* **Time.** A Durable Object counts 128 MB for as long as it is awake, and the plan has 13,000 GB-s a day. An open bell keeps it awake. So does a phone that has sent a position, for five minutes after the last request, because positions are only in memory. On a server of your own the bell is open whenever a screen of the golf shop is. For 14 hours that is about 6,500 GB-s, and for a board that stays open day and night about 11,000.
* 5 million read rows a day. Phones are read once and then kept in memory, so a question from a screen reads about five rows. Keep it that way.
* When the limit is reached the Worker answers 503. That is on purpose: a phone repeats a position after a 503 and it is not lost.
* Restoring writes two rows for each event. A backup with more than about 45,000 events does not fit into one day of the free plan, then nothing is changed.
* `.assetsignore` has to list what may be served, because the folder with the app is the whole repository. Without it a deployment would publish everything, and fail on the large files in `node_modules`.
* `/index.html` redirects to `/`. A service worker has to store `./` and not `index.html`, since a stored redirect cannot open a page.

## Limits

* A backup of more than 20 MB cannot be restored, on the shared server one of more than 6 MB. A busy day on which every group is noted on every hole is about 100 KB (measured: 760 events, 80 KB), so that is roughly 200 such days, or 60.
* A day holds 5,000 events. After that people get a message, and golfers' phones go on moving on the map without writing.
* A group takes eight phones. When it is full, one makes room that has never sent a position two minutes after it checked in, or none for 20 minutes.
* 60 phones can await confirmation at the same time. When one more comes, the oldest one goes from the internet address that has the most of them, so that one person who misuses the code cannot keep others out. The address of a phone is only in memory. One that nobody has given a group is forgotten after three hours of silence, counted from the last start of the server.
* Phones whose round is over are looked for with every request, once a minute at most. When nobody asks, a timer does it: once an hour with Node, every six hours at Cloudflare.

## The shared server

For whoever offers it. It lets a manager who only has a browser put a course online with one press. Every course lives behind `/c/<id>/` in a Durable Object of its own, with its own database, links and code. `server/host.js` sends each request to its course and cannot look into it.

### Start it

1. `npm install`, then `npx wrangler deploy --config wrangler.host.jsonc`. Wrangler asks you to sign in to Cloudflare and prints the address at the end.
2. Write that address into the line `<meta name="tee-sheepa-host" content="">` of `index.html` **and** `round.html`, for example `content="https://tee-sheepa-courses.example.workers.dev"`, and publish the site. While the line is empty, the site has no shared server and the app offers the way to a server of one's own.
3. Open the site, set up a course, open **Check-in** and press **Go online and create the check-in code**. Scan the code with a real phone. Then delete the course again (**Settings, Backup**, **Delete all data**).

The same deployment serves the app as well. Whoever opens it at its own address does not need the line.

**Choose both addresses for good.** The printed codes contain the address of the site, and the site finds the server through that line. When one of them changes, every printed code and every link stops working. A domain of your own is safer than one that belongs to a host.

Never rename the classes `CourseServer` and `Desk` in `wrangler.host.jsonc`. The data of every course belongs to the first one.

To work on it: `node scripts/serve.js 4173 --shared` runs the same thing in memory. Everything is gone when it stops.

### Limits

The first four are at the top of `server/host.js`, the others at the top of `server/app.js`.

| Name | Value | Meaning |
|---|---|---|
| `PER_ADDRESS` | 5 | new courses from one internet address in an hour |
| `PER_HOUR` | 100 | new courses from everybody in an hour |
| `UNUSED` | 400 days | a course is deleted when none of its links was used for so long. Many close for the winter |
| `NEVER_USED` | 7 days | the same for one that was never set up |
| `HOSTED_BACK`, `HOSTED_AHEAD` | 14 and 60 days | how far back and ahead people can write into the log. A backup may have older days |
| `HOSTED_RESTORE` | 6 MB | the largest backup, also when a board is put online |

The first two are counted by the object `Desk`, in its storage. So the count survives when Cloudflare empties the memory, and an alarm deletes the internet addresses after an hour. Of an IPv6 address it keeps the first half, because one home has a whole block of them. They slow down abuse and do not rule it out.

Every course looks after itself with a timer, every six hours, and deletes itself when its time has come.

An address with an id that does not exist answers 404 and does not make a course. The key of a golfer's phone gets 410 there, so that the page ends and forgets it.

### What it costs

**The limits of the free plan are for all courses together**: 100,000 requests, 100,000 written rows and 13,000 GB-s a day.

* **Time.** Only a course with golfers out on their phones keeps its object awake, about 6,500 GB-s for 14 hours. So the free plan carries about **two such courses**. While no phone is checked in, the bell answers at once with `pause`, nothing keeps the object awake between two questions, and an open board costs next to nothing, also at night.
* **Requests.** These short questions are requests all the same. A screen of the golf shop asks every 4 seconds from 5 in the morning to 8 in the evening, at most 900 times an hour, and once a minute at night. With the usual question every 15 seconds that is about 16,000 for 14 hours, a sixth of the plan, while nobody is out with a phone. As soon as somebody is, it is 384 an hour. Ten open screens and 60 phones on the page for a whole round are about half of the plan.
* **Written rows.** Putting a board online writes two rows for each entry in its log. A log near 6 MB can have more entries than a whole day of the free plan takes. Then nothing is stored, and the manager can try again with fewer days.

When it has run out, all courses get a 503 until midnight UTC. Boards that are open go on and keep their entries, but nobody can check in. Change to the paid plan of Cloudflare before more than two courses let golfers check in.

### What you are responsible for

* You can technically read the data of every course: tee sheets with names, and the names of golfers who are checked in. The object `Desk` has the internet addresses that opened a new course within the last hour. Say who you are on the site, and read [Privacy](privacy.md#if-you-use-the-shared-server).
* You cannot shorten the 30 days of history that Cloudflare keeps.
* You cannot give a lost link back. Only a hash of it is stored.
* `observability` is off, so there is no list of who asked when. Leave it off.
