![The live board in the golf shop with one group out of position on hole 9, and a golfer's phone with the yardage to the green](docs/images/hero.webp)

<div align="center">

# Tee-SheePa

**Pace of play management for golf operations.<br>See which group is out of position, which groups are held up behind it, and where to send your marshal.**

[**Overview and pilot**](https://lotusflowerrain.github.io/Tee-SheePa/pilot.html) &nbsp;&nbsp; [Live demo](https://lotusflowerrain.github.io/Tee-SheePa/) &nbsp;&nbsp; [Operator guide](docs/guide.md) &nbsp;&nbsp; [Engineering](#how-it-works)

[![Checks](https://github.com/LotusFlowerRain/Tee-SheePa/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/LotusFlowerRain/Tee-SheePa/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-1b6b50)](LICENSE)
![English, Spanish, Chinese](https://img.shields.io/badge/languages-EN_ES_%E4%B8%AD%E6%96%87-1b6b50)

</div>

## Looking for pilot courses

I am a Stanford student and I play a lot of golf. I have spent many rounds waiting on the tee with no idea where the delay was, so I built a simpler, lower-cost way for a golf shop to see it.

If your course has slow play and you would consider a trial, or if you can tell me why this would not work for you, please write to [lizeyu@stanford.edu](mailto:lizeyu@stanford.edu) or use the [feedback form](https://github.com/LotusFlowerRain/Tee-SheePa/issues/new?template=pilot.yml). I will help pilot courses with setup. The pilot is free, and the software will stay free for golf courses afterward.

[![Watch the demo video](docs/images/video-poster.jpg)](https://lotusflowerrain.github.io/Tee-SheePa/pilot.html#video)

## Late groups are not always slow groups

On a full tee sheet, one group out of position can put every group behind it over time par. A marshal who works from the clock alone often contacts golfers who are already waiting, and the open hole stays open.

Tee-SheePa treats the course as a queue. It divides each group's time over par into **slow play** and **time held up**, and points to the group with open holes ahead.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/late-or-slow-dark.webp">
  <img src="docs/images/late-or-slow.webp" alt="Left: the progress of every group over the morning. Davis Corp moves slowly, three groups are held up behind it, and the holes ahead are open. Right: Davis Corp lost 23 minutes through slow play. Johnson was held up 18, Park family 17 and Williams 9 minutes.">
</picture>

<sub>Computed by the pace engine from the demo tee sheet at 10:18 AM. Tee-SheePa has been tested on [simulated days](#pace-engine-accuracy), not yet at a golf course.</sub>

## Features

### Live board and course map

Every group on your own course map, with status, time over par and projected finish. More than 15,000 courses are included with holes, pars and yardages. Aerial imagery is available in the United States.

![Course map with one group selected: 23 minutes over time par, all of it slow play](docs/images/course-map.webp)

### Golfer check-in by phone

1. The golfer scans the printed code at the counter. The same code is used for every golfer, every day.
2. A check-in card opens on the golf shop screen.
3. Staff confirm the name and assign the tee time.

![A golfer check-in card on the golf shop screen](docs/images/check-in.webp)

Golfers need no app and no account, and the course has no GPS units to hand out or collect. In return, golfers get yardages to every green.

**Limitation:** a web page can read a phone's location only while the page is open and the screen is on. This applies to every phone and browser. The group's position updates each time a golfer checks a yardage, and is estimated in between. One look per hole by one golfer in the group is enough ([see accuracy](#pace-engine-accuracy)). Location is shared on the course only and is deleted, with the name, when the round ends.

![Three phones: marshal alert, golfer check-in, and yardage to the green](docs/images/phones.webp)

### Pace alerts and marshal dispatch

Each alert shows the hole, the minutes lost, the groups held up and the projected effect on the rest of the tee sheet. The marshal gets the alert on a phone with a suggested approach, and the board tracks whether the group recovers.

### Reports

Average round time, first tee performance, wait time by hole and marshal results, with recommendations on tee time intervals and bottleneck holes.

![Daily pace report with recommendations and group progress](docs/images/reports.webp)

### Also included

| Tee sheet import (paste, Excel, CSV) | TV display for the grill or clubhouse, without names |
|---|---|
| ![Tee sheet with the status of every group](docs/images/tee-sheet.webp) | ![TV display](docs/images/television.webp) |

Radio entry (`14 7 g` for cart 14 on the 7th green), suspension of play, printable marshal sheet, and your course logo and colors.

## Getting started

1. Open **[course setup](https://lotusflowerrain.github.io/Tee-SheePa/#/start)** on the golf shop computer.
2. Find your course and confirm the scorecard.
3. Import today's tee sheet.

![Course setup with holes, pars and yardages filled in](docs/images/setup.webp)

Data stays in the browser of that computer until you go online, and the board works without an internet connection. Set up an [automatic backup](docs/guide.md#backups) on the first day. See the [operator guide](docs/guide.md) and [Privacy](docs/privacy.md).

Golfer check-in, marshal phones and additional screens need a server. See [Putting the board online](docs/hosting.md).

Tee-SheePa works alongside your booking system. It does not take reservations or payments, and it does not control carts.

## Pace engine accuracy

These results come from [a simulator](scripts/simulate.js) that uses a different model from the engine and places one or two slow groups in each busy day. Each row covers 140 days with 8 minute tee time intervals.

| Position data available | Held-up groups flagged by mistake per day, "10 minutes over" rule | Same, Tee-SheePa | Slow groups found | Median time to alert |
|---|:---:|:---:|:---:|:---:|
| One golfer in every group checks a yardage once per hole | 18.9 | **0.6** | 97% | 74 min |
| One golfer in every group checks on every third hole | 18.8 | **0.3** | 89% | 95 min |
| One golfer in every second group, once per hole, plus one marshal | 18.9 | **0.7** | 94% | 85 min |
| One marshal only, no phones | 18.9 | **0.2** | 87% | 109 min |

The "10 minutes over" rule finds every slow group, along with every group behind it. Tee-SheePa misses a few, and alerts 33 to 54 minutes later, because it waits until the cause is clear. More position updates shorten that time. Time to alert is measured from when the group starts to play slowly. Alerts marked as unconfirmed are not counted (at most 0.2 held-up groups per day). To reproduce: `npm run simulate`.

## How it works

This section is for engineers. The core is about 800 lines of plain JavaScript in [core/queue.js](core/queue.js) and [core/pace.js](core/pace.js). The rest supplies their input or displays their output.

```mermaid
flowchart TD
  A[Tee sheet] --> L[(List of events)]
  B[Marshal, starter,<br>radio line] --> L
  C[Golfers' phones] --> G[Which hole<br>is this point on?]
  G -->|hole reached| L
  G -->|latest position,<br>not in the list| Q
  L --> D[State of the day]
  D --> Q[Queue model:<br>play everybody forward]
  Q --> P[Slow play or held up?]
  P --> W[What if they<br>sped up now?]
  W --> S[Board, map, marshal,<br>television, reports]
```

### 1. The course is a queue

Every hole has a time par and a **gap**, the fewest minutes before the next group can start it. As long as nobody has seen it, group *g* is expected to start hole *h* when it is ready and the group in front is out of range:

```math
\mathrm{start}(g,h) = \max\bigl(\,\mathrm{ready}(g,h),\;\; \mathrm{start}(g-1,h) + \mathrm{gap}(g-1,h)\,\bigr)
```

The gap is that of the hole, stretched by how slowly the group in front plays it. That is how one slow group delays every group behind it. What somebody saw is a fact. What nobody saw is worked out from the facts around it, and no group ever drives through the one in front. So a course with one marshal and no phones still gets a complete board.

### 2. Every lost minute has a cause

If a group started a hole as soon as there was room, its delay was **time held up**. If there was room and the time was lost anyway, it was **slow play**. Only slow play gets a group called slow. When a line forms and nobody in it is slow, the board says that instead.

Observations are never exact, so the engine keeps track of how uncertain each time is. The uncertainty grows with the square root of the minutes since the last sighting, and the benefit of the doubt goes to the group. When the whole field is slow, because of wind or fast greens, groups are measured against the field and not only against time par.

### 3. Will an intervention help?

Before the board raises an alert, it plays the rest of the day twice: once as it is, and once with that group picking up the pace. The difference is the sentence on the screen, "Projected impact: 32 groups finish about 19 min later". If nobody is waiting behind them and nobody would finish earlier, there is no alert.

### 4. A day is a list of events

Events are added, not changed. (Names are the exception: they are erased after a day.) "Group 12 was seen on hole 7 at 10:42" is an event, and the board is a pure function of the list, the latest positions, the course and the time. Working it out for the 41 groups of the demo takes a few milliseconds, so it is simply done again after every change. That one decision gives undo for everything, marshals who can work without a signal, and reports about any past day.

### 5. Your data stays with you

By default everything lives in the browser (IndexedDB, with a service worker for the time without internet). The server is one function from a request to a response, with no dependencies, and runs on Node with SQLite or on Cloudflare, for one course or for many. It keeps the latest position of a golfer's phone in memory only and never writes it to the database. The name goes with the round. What stays is when the group was on which hole, and how far along it. See [Privacy](docs/privacy.md).

### 6. No build step

The files in this repository are the program. Two tiny libraries, Preact and htm, are copied in. Types are checked in comments. A course that wants to change a word can do it in a text editor.

[ARCHITECTURE.md](docs/ARCHITECTURE.md) goes through the code, and [How it finds the group](docs/pace-model.md) through the model, its numbers and their sources.

## Help

No programming experience is needed. [CONTRIBUTING.md](.github/CONTRIBUTING.md) lists what helps most. For the code you need Node 24.15 or newer:

```sh
npm install
npm test
node scripts/serve.js   # http://localhost:4173
```

## License

The program is free under the [MIT license](LICENSE). You may use it, change it and sell it.

Not covered by it:

* Map data in [courses/](courses/README.md) and [demo/course.js](demo/README.md): © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database License.
* Aerial photos: US Department of Agriculture and US Geological Survey, public domain.
* The font [Source Sans 3](assets/fonts/OFL.txt): SIL Open Font License. [Preact and htm](app/vendor/LICENSES.txt): their own licenses.
* Course photographs: Carol M. Highsmith Archive, Library of Congress ([green](https://commons.wikimedia.org/wiki/File:Grand_National_Golf_Course,_part_of_the_Robert_Trent_Jones_Trail,_Opelika,_Alabama_LCCN2010639222.tif), [fairway](https://commons.wikimedia.org/wiki/File:Magnolia_Grove_Golf_Course_located_in_Mobile,_Alabama_LCCN2010638041.tif), [cart path](https://commons.wikimedia.org/wiki/File:Magnolia_Grove_Golf_Course_located_in_Mobile,_Alabama_LCCN2010638036.tif)), public domain. The courses shown do not use or endorse Tee-SheePa.
* The name and the logo of Stanford in the demo are trademarks of Stanford University. This project is not affiliated with Stanford University or endorsed by it.

The first version was made for the course CEE 250 / MS&E 265 (Feature Flow) at Stanford in spring 2026.
