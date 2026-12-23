<div align="center">

<img src="assets/icons/icon.svg" width="84" alt="">

# Tee-SheePa

**A free pace-of-play board for golf courses.<br>It finds the group that holds everybody up, not the groups stuck behind it.**

[**Try the demo**](https://lotusflowerrain.github.io/Tee-SheePa/) &nbsp;&nbsp; [Set up your course](https://lotusflowerrain.github.io/Tee-SheePa/#/start) &nbsp;&nbsp; [Guide for courses](docs/guide.md) &nbsp;&nbsp; [How it is built](#how-it-works)

[![Checks](https://github.com/LotusFlowerRain/Tee-SheePa/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/LotusFlowerRain/Tee-SheePa/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-1b6b50)](LICENSE)
![No build step](https://img.shields.io/badge/build_step-none-1b6b50)
![English, Spanish, Chinese](https://img.shields.io/badge/languages-EN_ES_%E4%B8%AD%E6%96%87-1b6b50)

</div>

![The live board in the pro shop, with every group on the real course and the one place where a visit helps. In front of it a golfer's phone with the distance to the green.](docs/images/hero.webp)

## Late is not the same as slow

On a busy day many groups are late. Most of them are late only because somebody in front of them is slow. Send a marshal to the wrong one, and you annoy people who have been waiting all morning, and nothing gets faster.

A golf course is a one-lane road: nobody overtakes. So Tee-SheePa treats it as a queue. For every group it separates the minutes lost through **slow play** from the minutes lost **waiting**, and points at the one place where a visit helps.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/late-or-slow-dark.webp">
  <img src="docs/images/late-or-slow.webp" alt="Left: the way of every group down the course over the morning. Davis Corp moves slowly, three groups are stuck right behind it, and the holes in front of it are open. Right: Davis Corp lost 23 minutes through slow play. Johnson lost 18, Park family 17 and Williams 9 minutes, all of them waiting.">
</picture>

<sub>Not a sketch: this is what the engine says about the demo at 10:18. Tee-SheePa is new. It is tested on [simulated days](#how-good-is-it), not yet on a real course.</sub>

Send somebody there, and the group wins time back. About an hour of the demo in eleven seconds: the line behind it takes a while to dissolve, and the expected round falls from 4 h 27 min to 4 h 9 min.

![A marshal is sent to hole 9, the group wins time back, and the expected round gets shorter](docs/images/send-a-marshal.webp)

## A look around

### Your real course, and everybody on it

Click a group to see how it lost its time, who is in front, and when it will finish. More than 15,000 courses are built in, with their holes. In the United States there is an aerial photo as well.

![The course map with the details of one group beside it: 23 minutes over, all of it slow play, none of it waiting](docs/images/course-map.webp)

### Phones instead of GPS hardware

The marshal sees where to go and what to say. Golfers scan a code in the pro shop, agree to share their position for one round, and get the distance to every green in return. No app, no account, no name. The position is deleted with the round.

A phone sends its position only while the page is open, so one look per hole is what you can expect. The board works out the rest. This part needs [a small server of your own](docs/hosting.md): free, about ten minutes, with an account at GitHub and one at Cloudflare.

![Three phones: the marshal's screen, the page that asks a golfer for permission, and the distance to the green](docs/images/phones.webp)

### Reports that say what to change

![A day in a report: average round, waiting per group, two things to change, and the way of every group over the day](docs/images/reports.webp)

### The rest of the day

| Tee sheet from any program: paste, Excel or CSV | A board for the television in the bar, without names |
|---|---|
| ![Tee sheet with the status of every group](docs/images/tee-sheet.webp) | ![The board for guests on a television](docs/images/television.webp) |

There is also a **radio line** (somebody calls "fourteen is on seven green", you type `14 7 g`), a stop button for lightning, a printed sheet for the clipboard, and support for [trackers](docs/trackers.md) if you want them. Your logo and your color come from your own website. You only say yes.

## Start in three minutes

1. Open **[the app](https://lotusflowerrain.github.io/Tee-SheePa/#/start)** on the computer in the pro shop.
2. Type the name of your course.
3. Paste today's tee sheet.

![Setup: the holes, pars and lengths of a real course were found by its name](docs/images/setup.webp)

No account, no contract, no hardware, nothing to install. Your tee sheet and your groups stay in the browser of that computer, and the board works when the internet does not. Choose a file for the [backup](docs/guide.md#backups) on the first day, because whoever clears the browser clears the board. The [guide](docs/guide.md) shows a normal day, and [Privacy](docs/privacy.md) says what the setup looks up on the internet.

Marshals on their own phones, golfers who share their position, or a second screen need [a small server](docs/hosting.md). It belongs to you, and it is free as well.

## How good is it?

On a real course nobody knows the true reason for a delay. So [a simulator](scripts/simulate.js), which works differently from the engine on purpose, makes up busy days with one or two slow groups hidden in them. These are 140 days for each line, with tee times 8 minutes apart, the harder case:

| What the board knows | Waiting groups blamed per day, usual rule "10 minutes over" | The same with Tee-SheePa | Slow groups found | Called after |
|---|:---:|:---:|:---:|:---:|
| Every group has a tracker | 19.0 | **0.7** | 97% | 57 min |
| Three groups in four have one, one marshal | 19.0 | **1.1** | 93% | 64 min |
| In every second group a golfer looks at the page once per hole, one marshal | 18.9 | **0.7** | 94% | 85 min |
| One marshal who rides round, nothing else | 18.9 | **0.2** | 87% | 109 min |

The usual rule finds every slow group, together with everybody behind it. Tee-SheePa misses a few, and the price is patience. The last column says how long a slow group has been slow before half of the calls have come. That is 21 to 54 minutes later than with the simple rule, because the engine waits until it is sure. More sightings make it faster. Not counted are calls that come with a doubt ("Check Johnson first"), about 0.2 waiting groups a day in the cases with a marshal. You can run the same days yourself with `npm run simulate`.

**It has not been used on a real course yet.** If you try it on yours, [tell us how it went](https://github.com/LotusFlowerRain/Tee-SheePa/issues), above all when it blamed the wrong group.

## What it does not do

It takes no bookings and no payments, it does not stop carts or guard the greens, and golfers do not have to install anything. It knows nothing about golfers that pace does not need.

## How it works

This section is for programmers. The heart of it is about 800 lines of plain JavaScript in [core/queue.js](core/queue.js) and [core/pace.js](core/pace.js). Everything else feeds them or draws what they say.

```mermaid
flowchart LR
  A[Tee sheet] --> L[(List of events)]
  B[Marshal, starter,<br>radio line] --> L
  C[Golfers' phones,<br>trackers] --> G[Which hole<br>is this point on?]
  G -->|hole reached| L
  G -->|latest position,<br>not in the list| Q
  L --> D[State of the day]
  D --> Q[Queue model:<br>play everybody forward]
  Q --> P[Slow play or waiting?]
  P --> W[What if they<br>sped up now?]
  W --> S[Board, map, marshal,<br>television, reports]
```

### 1. The course is a queue

Every hole has a goal time and a **gap**, the fewest minutes before the next group can start it. As long as nobody has seen it, group *g* is expected to start hole *h* when it is ready and the group in front is out of range:

```math
\mathrm{start}(g,h) = \max\bigl(\,\mathrm{ready}(g,h),\;\; \mathrm{start}(g-1,h) + \mathrm{gap}(g-1,h)\,\bigr)
```

The gap is that of the hole, stretched by how slowly the group in front plays it. That is how one slow group delays everybody behind it. What somebody saw is a fact. What nobody saw is worked out from the facts around it, and no group ever drives through the one in front. So a course with one marshal and no GPS still gets a complete board.

### 2. Every lost minute has a cause

If a group started a hole as soon as there was room, its delay was **waiting**. If there was room and the time was lost anyway, it was **slow play**. Only slow play gets a group called slow. When a line forms and nobody in it is slow, the board says that instead.

Observations are never exact, so the engine keeps track of how uncertain each time is. The uncertainty grows with the square root of the minutes since the last sighting, and the benefit of the doubt goes to the group. When the whole field is slow, because of wind or fast greens, groups are measured against the field and not only against the goal.

### 3. Is a visit worth it?

Before the board names a group, it plays the rest of the day twice: once as it is, and once with that group picking up the pace. The difference is the sentence on the screen, "If nothing changes, 32 groups finish about 19 min later". If nobody is waiting behind them and nobody would finish earlier, there is no call.

### 4. A day is a list of events

Events are added, not changed. (Names are the exception: they are erased after a day.) "Group 12 was seen on hole 7 at 10:42" is an event, and the board is a pure function of the list, the latest positions, the course and the time. Working it out for the 41 groups of the demo takes about a millisecond, so it is simply done again after every change. That one decision gives undo for everything, marshals who can work without a signal, and reports about any past day.

### 5. Your data stays with you

By default everything lives in the browser (IndexedDB, with a service worker for the time without internet). The optional server is one function from a request to a response, with no dependencies, and runs on Node with SQLite or on Cloudflare. It keeps the latest position of a golfer's phone in memory only and never writes it to the database. What stays is when the group was on which hole, and how far along it. See [Privacy](docs/privacy.md).

### 6. No build step

The files in this repository are the program. Two tiny libraries, Preact and htm, are copied in. Types are checked in comments. A course that wants to change a word can do it in a text editor.

[ARCHITECTURE.md](ARCHITECTURE.md) goes through the code, and [How it finds the group](docs/pace-model.md) through the model, its numbers and their sources.

## Help

You do not have to be a programmer. [CONTRIBUTING.md](CONTRIBUTING.md) lists what helps most. For the code you need Node 24.15 or newer:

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
* The name and the logo of Stanford in the demo are trademarks of Stanford University. This project is not affiliated with Stanford University or endorsed by it.

The first version was made for the course CEE 250 / MS&E 265 (Feature Flow) at Stanford in spring 2026.
