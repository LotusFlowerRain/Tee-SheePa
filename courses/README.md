# Course library

The name, the place, the website and the lines of the holes of 15,352 golf courses, so that a manager finds their own course at the first start. Made on 2026-12-22 by [scripts/build-library.js](../scripts/build-library.js).

Contains information from [OpenStreetMap](https://www.openstreetmap.org/copyright), which is made available here under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). The MIT licence of the program does not cover the files in this folder.

A mistake on the map is best corrected at the source: [openstreetmap.org/fixthemap](https://www.openstreetmap.org/fixthemap).

* `index.json` has one row per site: name, place, id on OpenStreetMap, latitude, longitude, holes of each course on the site, and the city nearby when it is not in the place.
* The other files hold the courses of 4 by 4 degrees. `w` is the website, for some courses from [Wikidata](https://www.wikidata.org) (CC0). `h` is one list per hole: par, length in `u`, then longitude and latitude of the tee times 100,000, then the steps to the next points up to the green.
