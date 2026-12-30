# Contributing to Tee-SheePa

Thank you for your interest in the project. The most useful contributions do not require any code:

* **Report incorrect pace alerts.** An alert that names a group that was held up is the most serious error the board can make. Use the [incorrect alert form](https://github.com/LotusFlowerRain/Tee-SheePa/issues/new?template=wrong-call.yml).
* **Share the column headings of your tee sheet**, with invented names, if the import does not read it correctly. Use the [tee sheet form](https://github.com/LotusFlowerRain/Tee-SheePa/issues/new?template=tee-sheet.yml).
* **Translate the app.** Copy `app/lang/es.js`, translate the text on the right side, add your language to `LANGUAGES` and `FILES` at the top of `app/lang.js` (or ask us to do that), and open a pull request. `node scripts/words.js <code>` lists the missing entries. Missing entries are shown in English. In `Back|of the green`, the part after the vertical bar is a note for translators and is not displayed.
* **Correct your course on [OpenStreetMap](https://www.openstreetmap.org/fixthemap).** The correction reaches all users with the next version of the course library.

## Development

You need [Node.js](https://nodejs.org) 24.15 or newer.

```sh
git clone https://github.com/LotusFlowerRain/Tee-SheePa.git
cd Tee-SheePa
npm install          # development tools only, the app itself needs none of them
node scripts/serve.js
```

Open `http://localhost:4173`, change a file, and reload the page. The project has no build step, and none is planned.

To test golfer check-in, start the server with `node scripts/serve.js 4173 --shared`. It then also acts as a shared server that keeps its data in memory, and the app shows the button **Go online and create the check-in code**. All data on it is lost when it stops.

```sh
npm run check         # types
npm test              # the engine, the import, the server, the stores
npm run test:browser  # the app in Chrome. Set BROWSER=webkit or BROWSER=firefox to use the engine of Safari or Firefox
npm run simulate      # how often the engine identifies the right group
```

[ARCHITECTURE.md](../docs/ARCHITECTURE.md) describes the structure of the code and the reasons for it.

## Project principles

* **Never raise an alert for a group that is held up.** A change in `core/pace.js` or `core/queue.js` must include the results of `npm run simulate` before and after the change.
* **Staff can use it on the first day, without training.** Interface text is plain, factual and professional. Use short sentences and standard golf operations terms. Button labels state the action.
* **It works without an internet connection.** No core function may depend on another website.
* **Few dependencies.** The app has two small libraries, both in `app/vendor`. The server has none. Please ask before you add one.
* **No golfer data beyond what pace management requires.**
* **Tests.** Every change in behavior has a test.

Interface text goes through `t('A whole sentence with {values}', { values })`. Do not assemble sentences from fragments, because other languages cannot follow the same word order.

By submitting a pull request, you agree that your work is published under the [MIT license](../LICENSE).
