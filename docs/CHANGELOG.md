# Changes

## Unreleased

* **Interface wording revised.** The app now uses standard golf operations terms, such as golf shop, time par, out of position, held up, pace alert and dispatch marshal.
* **A page for course operators**, `pilot.html`, with a demo video. The video is `docs/video/tee-sheepa-demo.mp4`, made by `scripts/film.js`.
* **An issue form for pilot courses** and feedback from operators.
* **Where to go comes first.** On a phone the live board and the marshal's screen show one group: the number of its hole as large as the screen allows, the hole with the group on it, and one button above the menu. The other numbers of the day are one tap away. On a computer the same list stands at the left, and the numbers below the map.
* On a phone the map fills the screen, and the list of groups is a sheet over its lower edge. A group that is picked opens in it and stays in sight on the map.
* The page for golfers says in three lines what is shared, with every word of it one tap away, and then shows the yardage to the green as large as it fits.
* **Golfers check in with their own phone.** One printed code hangs on the counter, the same for every golfer and every day. It opens a page in the browser, without an app and without an account. The page shows a check-in number and the yardage to the green.
* **The golf shop confirms the name.** A card opens on every screen of the golf shop when a golfer has checked in, with a sound and, if you allow it, a message. Enter the name, assign a group from the tee sheet or create a new one, and the board follows that group. A group is only chosen beforehand when the name is on its booking. There is also a code for one group.
* **That name goes with the round.** It is never written into the tee sheet or the log. A group without a name on its booking is shown under the names of its golfers while they are out.
* The card says when a golfer has not allowed the location. When a phone moves to another group, its entries for the first one are undone.
* The import keeps the last names of everybody on a booking, so that each of them is found at the counter. They are erased together with the name of the booking.
* After setup the app opens the **Check-in** screen where golfers can check in at once or after one press.
* **A shared server.** Where the site has one, a button puts the board online with one press. There is nothing to install and no account. A course that nobody uses for 400 days is deleted there, one that was never set up after 7 days. A server of your own works as before.
* **Trackers removed.** The app no longer supports GPS devices that are handed out and collected, and the server no longer takes positions from Traccar Client, OwnTracks, Traccar or LoRaWAN. Old logs and backups still open. What a tracker saw counts like a phone. Which group had which tracker is left out.
* The simulation now asks how much is lost when golfers look at the page only now and then.

## 1.0.0

The first version that a course can use. Everything was written anew.

* A pace engine that tells slow play from waiting, and says where a visit would help.
* Live board, course map with aerial photo, marshal's screen for the phone, tee sheet with import, trackers, reports, player history, a board for the television.
* Golfers can share the position of their own phone for one round, in the browser, and see the distance to every green.
* A library with the holes of more than 15,000 real golf courses. The logo and the color come from the website of the course.
* English, Spanish and Chinese.
* Works without a server and without the internet. An optional server connects phones and trackers.
* Open source under the MIT licence.

## Before

Tee Sheet Pulse, a prototype with fixed data, made for the course CEE 250 / MS&E 265 (Feature Flow) at Stanford in spring 2026.
