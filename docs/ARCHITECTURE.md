# How it is built

Tee-SheePa has no build step. The files in this repository are the program: open them, read them, change them, reload.

```
index.html          the page for the course
round.html          the page for golfers who share their phone
app/                everything on the screen
  main.js             the frame: sidebar, top bar, which screen is open
  app.js              what belongs to the device: language, theme, which store is open
  round.js, walk.js   the page for golfers: consent, distance to the green, what is sent
  logo.js             finds the logo and the color on the website of the course
  views/              one file per screen
  stores/             where the data is: demo, this browser, or a server
  ui.js               the few parts every screen is made of
  words.js            sentences that explain the numbers
  lang.js, lang/      translations
  styles/             plain CSS, colours and sizes are variables in base.css
  vendor/             Preact and htm, the only libraries, unchanged
core/               the thinking, without a screen: runs in the browser, in Node and at Cloudflare
  types.d.ts          the shapes of all data, start here
  day.js              a day is a list of events
  queue.js, pace.js   the pace engine
  locate.js           from a GPS point to a hole
  round.js            what a golfer's phone may know
  teesheet.js         reads tee sheets of all kinds
  report.js, history.js
  osm.js, library.js, sketch.js   real course maps
  world.js            a simulated golf course, for the demo and the tests
server/             the optional server, one core with two adapters
demo/               the demo on the real Stanford Golf Course
courses/            holes of 15,000 courses, from OpenStreetMap
sw.js               keeps the app on the device
```

## A day is a list of events

Nothing is ever changed or deleted. Every action adds an event such as "group 12 was seen on hole 7 at 10:42". The state of the day is worked out from the list each time ([core/day.js](../core/day.js)).

That one decision gives us four things:

* **Undo** for everything: an undo is another event that takes one back.
* **Phones without a signal**: a marshal's notes wait on the phone and join the list later. The list is sorted by time, so everybody ends up with the same board.
* **Sending twice does no harm**: every event has its own id.
* **Reports** about any day, with rules that can get better later.

## From the list to the board

```mermaid
flowchart LR
  A[Tee sheet] --> L[(List of events)]
  B[Marshal's notes] --> L
  C[Starter and shop] --> L
  T[Trackers and golfers' phones] --> F[core/locate.js: which hole?]
  F -->|hole reached| L
  F -->|latest position, not in the list| Q
  L --> D[core/day.js: the state of the day]
  D --> Q[core/queue.js: play everybody forward]
  Q --> P[core/pace.js: who waits, who is slow, where would a visit help?]
  P --> S[Screens]
```

`readBoard(course, day, live, now)` turns the state of a day into everything a screen shows. It is a pure function: the same input gives the same board, on every device, in every test. A board with 50 groups takes a few milliseconds, so it is simply worked out again whenever something changes. [docs/pace-model.md](pace-model.md) explains the engine.

## Three places for the data

Every screen reads from a store and writes with `store.record(event)`. It does not know which kind of store it is ([app/stores/base.js](../app/stores/base.js)).

| Store | For | Keeps the data |
|---|---|---|
| `DemoStore` | trying it out | in memory, with its own clock |
| `LocalStore` | one computer in the shop | in IndexedDB, all windows stay in step, with a backup file |
| `ServerStore` | several devices | on your server. Asks for news every 15 seconds. What was recorded waits in an outbox until the server has it |

Asking every 15 seconds sounds old-fashioned next to a live connection. It works through every network and proxy, survives a phone that sleeps, and fits into the free plan of the host.

## The server

One course, one small database, no dependencies. [server/app.js](../server/app.js) is a function from a request to a response and knows nothing about where it runs. [server/follow.js](../server/follow.js) follows groups by their trackers and phones, [server/phones.js](../server/phones.js) looks after the phones of golfers. [server/node.js](../server/node.js) runs it with Node and SQLite, [server/worker.js](../server/worker.js) in a Durable Object at Cloudflare. The requests are in [docs/api.md](api.md).

People get a link with a random key after the `#`. The server stores only a hash of it. There are no passwords and no accounts. A golfer's phone gets a key that can only say where it is, and that is gone with the round. Those positions stay in memory and are never written to the database.

## Security

* A strict Content Security Policy: no code from anywhere else, no inline code.
* Everything that comes from outside goes through `checkEvent()` and `checkCourse()`, which copy the known fields and drop the rest.
* Text is always shown as text.
* The files that the server gives out are on a short list.

## Maps

Holes, greens and fairways come from OpenStreetMap. The app draws them itself, so there is no map service to pay for. The aerial photo comes from the US Geological Survey, which is why it exists only in the United States. The licence of the map data is not the licence of the program: see [courses/README.md](../courses/README.md) and [demo/README.md](../demo/README.md).

## Choices we would make again

* **No build step.** A course that wants to change a word can do it in a text editor. In ten years the program will still run.
* **Two libraries.** Preact and htm, less than 8 KB together when compressed, copied into the repository.
* **Types without TypeScript files.** Comments with types, checked by `npm run check`.
* **One font file.** Source Sans 3, stored here. No request to anybody else.
