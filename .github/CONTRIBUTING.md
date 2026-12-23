# Helping with Tee-SheePa

Thank you for having a look. The most useful help does not need any code:

* **Tell us when the board blames the wrong group.** That is the one thing it must not do.
* **Show us the headings of your tee sheet**, with invented names, when the import does not read it.
* **Translate it.** Copy `app/lang/es.js`, translate the sentences on the right side, add your language to `LANGUAGES` and `FILES` at the top of `app/lang.js` (or ask us to do that), and open a pull request. `node scripts/words.js <code>` lists what is missing. What is missing stays English. In `Back|of the green` the part after the line is a hint for you and is not shown.
* **Correct your course on [OpenStreetMap](https://www.openstreetmap.org/fixthemap).** Everybody gets it with the next version of the library.

## Working on the code

You need [Node.js](https://nodejs.org) 24.15 or newer.

```sh
git clone https://github.com/LotusFlowerRain/Tee-SheePa.git
cd Tee-SheePa
npm install          # only tools for checking, the app itself needs none of it
node scripts/serve.js
```

Open `http://localhost:4173`, change a file, reload. There is no build step, and there will not be one.

```sh
npm run check         # types
npm test              # the engine, the import, the server, the stores
npm run test:browser  # the app in Chrome. With BROWSER=webkit or BROWSER=firefox in the engine of Safari or Firefox
npm run simulate      # how often the engine points at the right group
```

[ARCHITECTURE.md](../docs/ARCHITECTURE.md) shows where things are and why.

## What we care about

* **Never blame a waiting group.** A change in `core/pace.js` or `core/queue.js` comes with the result of `npm run simulate` before and after.
* **It works on the first day, without a course in computers.** Whole sentences, plain words, no jargon. A button says what happens.
* **It works without the internet.** Nothing in the app may depend on another website to do its job.
* **Few dependencies.** The app has two small libraries, both in `app/vendor`. The server has none. Please ask before you add one.
* **No data about golfers that pace does not need.**
* Every change of behaviour has a test.

Texts in the app go through `t('A whole sentence with {values}', { values })`. Please do not glue sentences together from pieces, other languages cannot do that.

By sending a pull request you agree that your work is published under the [MIT licence](../LICENSE).
