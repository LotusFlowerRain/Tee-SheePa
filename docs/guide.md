# Guide for golf courses

This guide is for the people who run the course. You do not need to know anything about computers beyond a web browser.

* [The first start](#the-first-start)
* [A normal day](#a-normal-day)
* [The board, line by line](#the-board-line-by-line)
* [For marshals](#for-marshals)
* [Golfers' phones](#golfers-phones)
* [After the day](#after-the-day)
* [Backups](#backups)
* [Questions](#questions)

## The first start

Use the computer that stands in the pro shop, with Chrome or Edge.

1. Open **[Tee-SheePa](https://lotusflowerrain.github.io/Tee-SheePa/#/start)** and type the name of your course or your town. Your holes and their pars appear. If your course is not in the list, type the pars from the scorecard. The board works without a map.
2. Check the pars and lengths. Maps have mistakes.
3. Set the goal for a round and the minutes between tee times. The app suggests a goal. If you are not sure, leave it: you will know better after four busy days. The logo comes from your website when the app finds it. Choose the right one, type the address of your website, or add a file.
4. Install the app: Chrome and Edge show a small icon for it at the right end of the address bar. Then it has its own window and also opens without the internet.
5. Open **Settings, Backup** and choose a file for the automatic backup. Do this today. See [Backups](#backups).

## A normal day

**In the morning: the tee sheet.** Open **Tee sheet, Import**. Copy the sheet from your program and paste it, or drop an Excel or CSV file on the window. When an Excel file has a tab for every day, the app takes the one that was open, and you can choose another. With a PDF: open it, select everything, copy, paste. The app says how many groups it found and which lines it did not use. Phone numbers and other personal details are left out.

No program? Choose **Make tee times** and enter the first time, the last time and the minutes in between.

**On the first tee.** Press **Tee off** when a group starts. This is the most useful button in the app: most courses run late from the first tee on, and then every later number is wrong. If nobody can press it, the app assumes that groups start on time (you can change that in the settings).

**During the day.** Look at **Where to go**. When it is empty, nobody needs a visit. When there is a group, send somebody to the hole in the red square.

**When something comes in over the radio.** Press the `/` key and type it in the shortest way:

| You hear | You type |
|---|---|
| "Cart 14 is on seven" | `14 7` |
| "Fourteen, seven green" | `14 7 g` |
| "The 8:30 group is at the turn" | `8:30 turn` |
| "Davis is on nine tee" | `davis 9 t` |
| "Fourteen has finished" | `14 in` |
| "Fourteen went home" | `14 left` |

**When lightning comes.** Press **Stop play**. The clock stands still for everybody, so nobody looks slow afterwards, and nobody loses their place in the queue by sitting in the clubhouse. Golfers who share their phone read on their page that play is stopped. The horn is still the signal that counts. Press **Resume play** when you blow it again.

**Every action can be undone.** The message that appears has an Undo button, and the panel of each group has a list of everything that was noted.

## The board, line by line

![Pace by hole](images/pace-table.webp)

One line is one group. The numbers are the minutes they needed for each hole.

* **Amber and red** minutes were lost through slow play. There was room in front of them.
* **Blue** minutes were lost waiting. They could not go faster.
* The **colored box** is where they are now, with the minutes they have been on this hole. An **empty box** is an estimate, because nobody has seen them lately.
* **Stripes** in front of a group are open holes.
* **Over** is how far they are over or under the goal.

The states of a group:

| | |
|---|---|
| On pace | Nothing to do |
| Falling behind | 5 minutes or more lost through slow play. Keep an eye on them |
| Holding others up | 10 minutes or more, and somebody is waiting. Go there |
| Waiting | Late, but because of somebody else. **Leave them alone, or be kind to them** |

Sometimes a line forms and nobody in it is slow. The board says that too. Usually a par 3 is the narrow point. Ask the group on the green to wave the next one up.

## For marshals

Marshals can use the screen **Marshal** on the shop computer, or their own phone when you have [the server](hosting.md).

* **Where to go** shows the hole, the group and their cart numbers, and what to say. The first visit is always friendly: say hello, ask if everything is all right, help to look for the ball. Then ask them to catch up over the next two holes, and leave.
* Press **Visited** afterwards and choose what happened. The board gives them two holes before it calls them again.
* When you pass a group, tap **Tee**, **Fairway** or **Green**. One round of the course every hour is enough to find the group that matters.
* Ride against the direction of play. You see more groups that way.

Phones without a signal keep the notes and send them later.

## Golfers' phones

Every golfer has a GPS in the pocket. When you have [the server](hosting.md), they can share it with you for one round.

1. Open **Settings, Golfers' phones** and turn it on.
2. Print the poster for the counter and the first tee. The same address works on an NFC tag: golfers hold their phone to it.
3. A golfer scans the code, chooses the tee time and taps **Share my position**. That is all. There is nothing to install.

On the map every phone is a small dot in the color of its group. With only one phone in a group the dot is hidden under the circle of the group, because both are at the same place. The panel of a group says how many are connected, and has a code only for this group (**Connect a phone**), so nobody has to choose a tee time. Somebody who chose the wrong one taps **Not yours?** on their page.

Golfers can connect up to two hours before their tee time. Waiting on the first tee does not start their round on the board.

What the golfer gets: the distance to the front, the middle and the back of every green.

Good to know:

* A web page can send a position only while it is open and the screen is on. That is why the page is worth a look before every shot. In between the board works with estimates. One phone in a group is enough, and one look per hole too.
* The page needs a signal to open. Once it is open it goes on without one, and sends the positions later.
* For a phone in the holder of a cart there is a switch that keeps the screen on.
* It ends after the last hole, when you press **Mark finished**, or when the golfer stops it. Then the position is deleted. See [Privacy](privacy.md).
* For positions all the time, also from a pocket, use [a phone with Traccar Client or a tracker](trackers.md).

## After the day

**Reports** says in plain sentences what happened, where time was lost, and what to change. Often it is not a group. If your tee times are 7 minutes apart and your slowest par 3 needs 8.5, every group starts a little later than the one before, and no marshal can fix that.

Print it for your boss, or save it as a file for Excel.

**Players** shows bookings over many days, if you keep names. It counts slow play only. Nobody gets a bad mark for waiting. Read [Privacy](privacy.md) before you use it.

After a few busy days, correct the goal. If two groups in three miss it although nobody was slow, it is too short.

## Backups

Without a server, everything is in the browser of this one computer. A helpful colleague who "cleans" the browser deletes it.

* **Chrome and Edge** can keep a file up to date by themselves: Settings, Backup, choose a file. Put it on a USB stick or in a folder that is copied somewhere else.
* **Other browsers**: press Download once a week. The app reminds you.
* To move to another computer, restore the file there.

## Questions

**What does it cost?** Nothing. There is no paid version.

**Who sees our data?** Nobody but you. See [Privacy](privacy.md).

**Do we need trackers?** No. The notes of a marshal are enough, and golfers can share [their own phones](#golfers-phones). See [Live positions](trackers.md) for everything else.

**Our course has 27 holes, or we play the same nine twice.** Both work. Each booking has its own route.

**Shotgun starts?** Yes. Give each group its starting hole.

**A group plays only nine holes, or leaves early.** Choose nine holes in the booking, or press **Left the course early** in the menu of the group.

**The board called the wrong group.** Please [tell us](https://github.com/LotusFlowerRain/Tee-SheePa/issues/new?template=wrong-call.yml). That is the one thing it must not do.

**Can we have it in our language?** English, Spanish and Chinese are there. [Others are welcome](../.github/CONTRIBUTING.md).
