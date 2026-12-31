# Privacy

Tee-SheePa tracks the pace of groups, not individual golfers. This page describes what data is stored, how long it is kept, and what to tell your golfers. It is not legal advice.

## What is stored, and where

| Data | Location | Retention |
|---|---|---|
| Course, holes and pace settings | This browser, or your server | Until you delete it |
| Tee times, number of players, carts, start and finish, the time each group reached a hole, marshal contacts | Same as above | Until you delete the day |
| Names on a booking, and notes. When a tee sheet lists several golfers, the last names of all of them | Same as above | **One day**, then deleted automatically. You can choose between 0 and 30 days |
| Name of a golfer who checks in, entered by the golfer or by the golf shop. It can be left empty | Your server | Until the round ends. It is then deleted together with the position. It is never written to the tee sheet or the activity log |
| Position of that golfer's phone | The memory of your server, never its disk | Only the latest position, and only until the round ends. No phone number or email address is stored |
| Name on an access link, when the link was last used, and that name on every entry made with the link | Your server | The link until you delete it, the entries until you delete the day |
| Position of a marshal's phone | Not stored | Read once when the marshal taps **Locate me**, and not sent anywhere |

"Your server" is a server you run yourself, or the shared server if you have pressed **Go online and create the check-in code**. The differences are described [below](#if-you-use-the-shared-server).

There are no fields for phone numbers, email addresses, member numbers or handicaps. If a tee sheet contains such columns, the import excludes them and tells you so.

A day that you delete remains in the daily copies on your own server for up to seven days. Cloudflare keeps a separate history, [see below](#if-the-server-runs-at-cloudflare). Backup files that you have downloaded are yours to delete.

There is no advertising, no visitor analytics and no user account.

## What leaves your computer

* **Without a server, no data about your golfers or your tee sheet leaves the computer.**
* The app contacts outside services only for the following, and only when you use the feature:
  * **Course shapes**: a public OpenStreetMap server. It receives which course you selected.
  * **Aerial imagery**: the US Geological Survey. It receives which area is shown.
  * **Your logo**: three free services read your course website: `favicon.vemetric.com`, `r.jina.ai` and `images.weserv.nl`. They receive the address of that website. The app contacts them when you select your course during setup, or press **Find logo**. The logo is then stored with your course and not loaded again. If a service fails, the app continues without it and leaves it alone for five minutes.
  * **A course that is not in the library**: the search service Photon by Komoot, when you press **Search online**. It receives the text you entered.
  * **The server you connected**, or the shared server after you have pressed **Go online and create the check-in code**. That button copies the course and all of its daily records to the shared server.
* The course library used during setup is part of the app. What you enter there is not sent anywhere unless you press **Search online**.
* The public site shares its browser storage with other pages under the same address. Nothing else is published there. If you do not want to depend on that, [run your own copy](hosting.md).

## Names

Pace tracking does not require names. A tee time, the number of players and the cart number are enough for a marshal. If you do not want to keep names, set **Days to keep names** to 0. They are then deleted the night after the round.

Keep names longer only if you use the **Players** page, and tell your golfers. That page counts only the time a group lost through its own slow play. Time held up by other groups is not counted against anyone.

The guest display (`#/tv`) shows no names and no pace status by group. The staff display (`#/tv/staff`) shows booking names, and on a golf shop computer also the names of golfers who have checked in. Place it where guests cannot read it.

## If golfers check in with their phones

Check-in is the golfer's decision, made on their own phone, for one round.

* Before check-in, the page states what is shared, with whom and for how long. The browser then asks for permission separately.
* **The name is optional.** It is entered by the golfer or by the golf shop.
* **Location is shared only while the page is open and the screen is on.** Nothing is sent from a phone in a pocket. Browsers do not allow a web page to do more.
* **Away from the course, the position does not leave the phone.** The page checks this on the phone, and the server also rejects such positions. On the course means within 300 meters of a hole. Away from the course, the page can still contact the server without a position, to ask whether the golf shop has confirmed the check-in and whether play has resumed after a suspension. If the golfer does not allow location access, the page reports that to the golf shop.
* **Only the latest position is kept.** Positions are never written to disk, so they are not in any copy or backup. The activity log keeps which hole the group was on, when, and how far along it, usually once per hole. A marshal would record the same information. It belongs to the group and does not identify the phone it came from.
* **Sharing ends automatically** in each of these cases:
  * after the last hole
  * when the golf shop marks the group as finished
  * once the usual round time has passed, when the phone stays in one place beside the course or sends nothing for an hour
  * at the latest after slightly less than twice the usual round time

  Time during which play was suspended is added to these limits. If play does not resume that day, a phone that has sent nothing for an hour does not receive the added time. A phone that has not been assigned to a group is removed after three hours without contact. This can take longer if the server was restarted in between, but never longer than the limit for all phones. The golfer can stop sharing at any time. In every case the server deletes the phone together with its name and position. Without a signal, nothing more is sent, and the page has the last position deleted when service returns.
* When no one has the app open, the server checks for completed rounds once an hour, or every six hours at Cloudflare.
* While a phone is checked in, the server also holds the internet address it checked in from, to prevent one person from filling the list with false check-ins. The address is held in memory only and never written to disk.
* Participation is optional. A group without a phone is tracked through marshal entries.

**Who can see it.** Anyone with a manager, golf shop or marshal access link sees the names of golfers who have checked in and their latest positions on the map. A link with the role **Display only** shows neither, only the hole each group is on. Golfers cannot see other golfers. The code for a single group shows its tee time and number of players.

**The check-in name is deleted with the round.** A group without a booking name is shown under the names of its golfers, but only on screen and only while they are checked in. These names are not in the activity log, the reports, the **Players** page, the daily copies or a backup. Afterward, such a group is identified only by its tee time. A name on the booking itself, whether imported from your tee sheet or entered by staff, is handled separately: it is deleted after one day, or after the number of days you have set.

**What stays on the golfer's phone.** The browser remembers the name for the next check-in. During the round it also keeps the key for this phone and the last hole, so that the page can be reopened.

Inform golfers before they pay, at the counter and on the booking page. Suggested text for the booking page:

> **Pace of play.** You can check in with your phone when you arrive. While the page is open on the course, the golf shop can see your position and assist when play is delayed. We keep only your latest position. When your round ends, it is deleted together with the name you checked in with. The name on your booking is deleted from the pace of play board one day later. The time taken on each hole is kept without your name. We do not sell or share this information. Check-in is optional. To decline, do not scan the code.

If you keep booking names for more than one day, change that sentence. If your server runs at Cloudflare, as the shared server does, add: "Our hosting provider keeps recovery history, in which names can remain for up to 30 days."

Also inform marshals and volunteers that their entries carry the name on their access link.

In the European Union and the United Kingdom, document why marshal entries alone are not sufficient for your operation, and check whether you need a data protection impact assessment.

## If you use the shared server

The shared server hosts many courses at one address, so that a course does not have to run its own server. Each course has a separate database. Courses cannot see each other's data.

* **The operator of the shared server could access your data.** The program has no page for this, but the owner of the Cloudflare account can technically reach the databases, and they are not encrypted against that person. If this is not acceptable, use [a server of your own](hosting.md#a-server-of-your-own). It works the same way.
* **The shared server is operated by whoever offers it on the site you use**, not by your course. In the European Union and the United Kingdom you may need a data processing agreement with them.
* **What is copied there** when you press **Go online and create the check-in code**: the course and all daily records in this browser, including any names that have not yet been deleted.
* **Unused courses are deleted.** This happens when none of the course's links has been used for 400 days. A course that was opened but never set up is deleted after 7 days.
* **How to delete all data yourself:** open **Settings, Backup** as a manager and press **Delete all data**. The course, all daily records, all access links, the check-in code and all current check-ins are deleted immediately. This cannot be undone. Only [the history that Cloudflare keeps](#if-the-server-runs-at-cloudflare) remains longer. If you used the app in this browser before going online, that earlier course is still in this browser. Backup files remain where you saved them.
* To prevent abuse, the server records which internet addresses have opened a new course, and how often. For IPv6 addresses it keeps only the first half. The list is deleted after an hour and does not show which course was opened. The number of invalid keys tried from an address is counted in memory only.

## If the server runs at Cloudflare

This applies to the shared server and to your own server at Cloudflare.

Cloudflare keeps the history of the database for 30 days for its own recovery. The operator of the server cannot shorten this period. Deleted names, deleted days and the names of golfers who had checked in can remain in that history for up to 30 days. Positions of golfer phones are not included, because they are never written to the database.

To delete all data on your own server at Cloudflare, delete the project there. On your own computer, stop the server and delete its data folder, including the copies in it.
