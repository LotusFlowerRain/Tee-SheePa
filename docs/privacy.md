# Privacy

Tee-SheePa watches the pace of groups, not people. This page says what it stores, for how long, and what you should tell your golfers. It is not legal advice.

## What is stored, and where

| What | Where | How long |
|---|---|---|
| Course, holes, pace settings | This browser, or your server | Until you delete it |
| Tee times, number of players, carts, start and finish, the time each group reached a hole, visits of a marshal | The same | Until you delete the day |
| The name on a booking, and notes | The same | **One day**, then they are erased by themselves. You can choose between 0 and 30 days |
| Position of a tracker | Your server | Only the latest one. The next replaces it |
| Position of a golfer who shares their phone | The memory of your server, never its disk | Only the latest one, and only until the round is over. Then it is deleted. No name, no number, no e-mail address |
| The name on a link, when the link was last used, and that name on everything entered with it | Your server | The link until you delete it, the entries until you delete the day |
| Position of a marshal's phone | Nowhere | Read once when the marshal taps "Find my hole", and not sent anywhere |

There is no field for phone numbers, e-mail addresses, member numbers or handicaps. When a tee sheet has such columns, the import leaves them out and says so.

A day that you delete stays in the daily copies on your own server for up to seven days.

There is no advertising, no statistics about visitors, and no account.

## What leaves your computer

* **Without a server: nothing about your course or your golfers.**
* The app asks outside services only for these things, and only when you use them:
  * **The shapes of your course**: a public OpenStreetMap server. It learns which course.
  * **The aerial photo**: the US Geological Survey. It learns which piece of ground.
  * **Your logo**: three free services look at the website of your course, `favicon.vemetric.com`, `r.jina.ai` and `images.weserv.nl`. They learn the address of that website. The app asks them when you choose your course at the start, or press "Find the logo". The logo is then stored with your course and not loaded again.
  * **A course that is not in the library**: the search service Photon by Komoot, when you press "Search the newest map on the internet". It learns what you typed.
  * **The server you connected yourself.**
* The course library that you search at the start is part of the app. Nobody learns what you type there, unless you press that button.
* The public site shares its storage in your browser with other pages under the same address. Nothing else is published there. If you do not want to depend on that, [run your own copy](hosting.md).

## Names

Pace does not need names. A tee time, the number of players and the cart number are enough for a marshal. If you do not want names at all, set the days to 0, and they are gone the next morning.

Keep names longer only if you use the page **Players**, and tell your golfers. That page counts only the time a group lost through its own play. Waiting behind others is never held against anybody.

The board for guests (`#/tv`) shows no names and does not say who is slow.

## If golfers share their phones

They decide it themselves, on their own phone, for one round.

* The page says before the start what is shared, with whom and until when. Then the browser asks once more.
* **Away from the course the position does not leave the phone.** The page works that out by itself, and the server does not take such a position either. While play is stopped, the page only asks once a minute whether it goes on.
* **Only the latest position is kept.** A position is never written to a disk, so it is in no copy and in no backup. What stays in the log is when the group was on which hole and how far along it, usually once per hole. That is the same note a marshal would make. It belongs to the group and does not say whose phone it came from.
* **It ends by itself** after the last hole, when the pro shop finishes the group, when the phone rests beside the course or is silent for an hour after the usual time of a round, and at the latest after not quite twice that time. When play was stopped, that time is added. The golfer can stop at any time. Then the position is deleted. Without a signal nothing more is sent, and the page deletes the last position as soon as the signal is back.
* **The television gets no position.** It shows the hole of a group, as for every other group.
* The page asks for no name, and it does not show who else plays. The pro shop sees "a phone of the 10:20 group".
* Nobody has to take part. A group without a phone is followed by the marshal's notes.

## If you use trackers

The position of a cart counts as personal data as soon as somebody can tell who sits in it. So:

* **Tell people before they pay**, at the desk and on the booking page, and put a sticker on the cart.
* **Let them say no.** A group without a tracker is followed by the marshal's notes. No reason needed.
* **Ask before you clip anything to a bag** that belongs to a golfer. In California the law asks for consent there.
* Marshals and volunteers are people too. Tell them that their notes carry their name.

In the European Union and the United Kingdom, write down why notes by a marshal are not enough for you, and check whether you need an impact assessment.

A text for the sticker:

> **This cart shows the pro shop which hole it is on.** We use it to keep play moving. Each position replaces the last one, and we do not keep a record of your route. You would rather not? Tell the pro shop and we switch it off.

A text for the booking page:

> **Pace of play.** We use location devices in our carts to see which hole each group is on, so that our marshals can help where play is held up. We keep only the latest position. The time each hole took is kept without your name. We do not sell or share this information. You can play without a device: just ask at the desk.

## If you run the server at Cloudflare

Cloudflare keeps the history of the database for 30 days for its own recovery. Names that were erased, and the positions of trackers, can be in there for that long. The positions of golfers' phones are not: they never get into the database.
