# Tee-SheePa

**A free pace-of-play board for golf courses. It finds the group that holds everybody up, not the groups stuck behind it.**

**[Try the demo](https://lotusflowerrain.github.io/Tee-SheePa/)**, [set up your course](https://lotusflowerrain.github.io/Tee-SheePa/#/start), or read the [guide for courses](docs/guide.md).

![The live board: key numbers, the course from above with every group on it, and where to send a marshal](docs/images/live-board.webp)

On a busy day half of the groups are late. Most of them are late because somebody in front of them is slow. If you send a marshal to the wrong one, you annoy the people who have been waiting all morning, and nothing gets faster.

Tee-SheePa treats the course as what it is, a queue. For every group it separates the minutes lost through **slow play** from the minutes lost **waiting**, and tells you the one place where a visit helps:

> **Hole 9. Davis Corp is holding up play.** 23 min behind through slow play. Holes 10 and 11 are open in front of them. 3 groups are waiting behind. If nothing changes, 32 groups finish about 19 min later.

Send somebody there, and the line clears. An hour of the demo in eleven seconds:

![A marshal is sent to hole 9, the group catches up, and the waiting groups behind it start to move](docs/images/send-a-marshal.webp)

## What you get

* **Live board.** Who is where, who waits, who is slow, when everybody will finish.
* **Your real course.** More than 15,000 courses are built in, with their holes. In the United States with an aerial photo. Your logo and your color come from your own website, you only say yes.
* **Golfers' own phones as GPS.** They scan a code in the pro shop, choose their tee time, and see how far it is to every green. You see each of them on the map. It ends with the round, and the position is deleted. No app, no account, no name.
* **A screen for the marshal's phone.** Where to go, what to say, and one tap for each group on the way.
* **Tee sheet.** Paste it from any program, or drop an Excel or CSV file. Print it for the clipboard.
* **Radio line.** Somebody calls "fourteen is on seven green". You type `14 7 g`.
* **Reports** that explain a day to a boss, a council or a member, and show what to change.
* **A board for the television** in the bar, without names.
* **Trackers, if you want them.** Old phones in the carts will do.
* **English, Spanish and Chinese.**

| | |
|---|---|
| ![Course map, with the details of a group beside it](docs/images/course-map.webp) | ![Reports](docs/images/reports.webp) |
| ![Tee sheet](docs/images/tee-sheet.webp) | ![The board for guests on a television](docs/images/television.webp) |

On phones: the marshal sees where to go and what to say. Golfers say yes for one round, and see how far it is to the green.

<img src="docs/images/marshal.webp" width="250" alt="The marshal's screen: where to go, what to say, and one tap for each group"> <img src="docs/images/golfer-1.webp" width="250" alt="The page for golfers says what is shared, with whom and until when"> <img src="docs/images/golfer-2.webp" width="250" alt="The page for golfers shows the distance to the front, the middle and the back of the green">

## Start in three minutes

1. Open **[the app](https://lotusflowerrain.github.io/Tee-SheePa/#/start)** on the computer in the pro shop.
2. Type the name of your course.
3. Paste today's tee sheet.

That is all. No account, no contract, no hardware, nothing to install. Everything stays in your browser, and it works when the internet does not. The [guide](docs/guide.md) shows a normal day.

Marshals on their own phones, golfers who share their position, or a second screen need [a small server](docs/hosting.md). It belongs to you, and it is free as well.

## What it does not do

It takes no bookings and no payments, it does not stop carts or guard the greens, and golfers do not have to install anything. It knows nothing about golfers that pace does not need, see [Privacy](docs/privacy.md).

## How good is it?

In 140 simulated days for each of eight cases, the usual rule "everybody who is 10 minutes over" blamed 14 to 19 waiting groups a day. Tee-SheePa blamed 0.1 to 1.1, and still found 87 to 97 percent of the slow ones. You can run the same days yourself with `npm run simulate`. How that was measured, where the numbers come from and where the engine can be wrong is in [How it finds the group](docs/pace-model.md).

It has not been used on a real course yet. If you try it on yours, [tell us how it went](https://github.com/LotusFlowerRain/Tee-SheePa/issues). Above all when it blamed the wrong group.

## Help

You do not have to be a programmer. [CONTRIBUTING.md](CONTRIBUTING.md) lists what helps most. For the code, start with [ARCHITECTURE.md](ARCHITECTURE.md): plain JavaScript, no build step, two tiny libraries.

```sh
npm install
npm test
node scripts/serve.js   # http://localhost:4173
```

## Licence

The program is free under the [MIT licence](LICENSE). You may use it, change it and sell it.

Not covered by it:

* Map data in [courses/](courses/README.md) and [demo/course.js](demo/README.md): © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database License.
* Aerial photos: US Department of Agriculture and US Geological Survey, public domain.
* The font [Source Sans 3](assets/fonts/OFL.txt): SIL Open Font License. [Preact and htm](app/vendor/LICENSES.txt): their own licences.
* The name and the logo of Stanford in the demo are trademarks of Stanford University. This project is not affiliated with Stanford University or endorsed by it.

The first version was made for the course CEE 250 / MS&E 265 (Feature Flow) at Stanford in spring 2026.
