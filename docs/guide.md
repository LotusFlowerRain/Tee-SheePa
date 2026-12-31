# Operator guide

This guide is for golf course managers, head professionals, starters and marshals. No technical knowledge is required beyond using a web browser.

* [Initial setup](#initial-setup)
* [Daily operation](#daily-operation)
* [Reading the pace table](#reading-the-pace-table)
* [Marshals](#marshals)
* [Golfer check-in by phone](#golfer-check-in-by-phone)
* [Reports and review](#reports-and-review)
* [Backups](#backups)
* [Frequently asked questions](#frequently-asked-questions)

## Initial setup

Use the golf shop computer with Chrome or Edge.

1. Open **[Tee-SheePa course setup](https://lotusflowerrain.github.io/Tee-SheePa/#/start)** and enter your course name or town. The holes and pars are filled in. If your course is not listed, press **Enter scorecard manually**. The board works without a map.
2. Confirm the pars and yardages against your scorecard. Map data can contain errors.
3. Set the time par for the round and the tee time interval. The app suggests a time par. If you are unsure, keep the suggested value and review it after four busy days. The app looks for your logo on your website. Select the correct logo, enter your website address, or upload a file. Then press **Save and continue**. If golfer check-in is available immediately or after one step, the app opens the **Check-in** screen next. Otherwise it opens the tee sheet.
4. Install the app. Chrome and Edge show an install icon at the right end of the address bar. The installed app has its own window and opens without an internet connection.
5. Open **Settings, Backup** and press **Set up automatic backup**. Complete this step on the first day. See [Backups](#backups).

## Daily operation

### Before the first tee time: load the tee sheet

Open **Tee sheet** and press **Import a tee sheet** (or **Import** if the day already has groups). Copy the tee sheet from your booking system and paste it, or drop an Excel or CSV file on the window. If an Excel file has one worksheet per day, the app uses the worksheet that was open when the file was saved, and you can select another. For a PDF, open the file, select all, copy, and paste.

The app shows how many groups it found and which lines it did not use. Phone numbers and other personal details are not imported. If a booking lists several golfers, the app keeps the last name of each one so that all of them can be matched at check-in.

If you do not use a booking system, select **Create tee times** and enter the first tee time, the last tee time and the tee time interval.

### On the first tee: record each start

Press **Tee off** when a group starts. This is the most important entry of the day. Most courses begin to run late at the first tee, and a missed late start makes every later time inaccurate. If no one is available to record starts, the app assumes that groups start on time. You can change this under **Settings, Holes and time par** (**Assume on-time starts**).

### During play: respond to pace alerts

Check **Pace alerts** on the **Live board**. If it shows **No action needed**, no group requires a marshal. If it shows a group, send a marshal to the hole marked in red. On a phone, the alert fills the screen and the **Dispatch marshal** button is directly above the menu.

### Radio entry

When a position is called in by radio, press the `/` key and enter it in short form:

| Radio call | Entry |
|---|---|
| "Cart 14 is on seven" | `14 7` |
| "Fourteen, seven green" | `14 7 g` |
| "The 8:30 group is at the turn" | `8:30 turn` |
| "Davis is on nine tee" | `davis 9 t` |
| "Fourteen has finished" | `14 in` |
| "Fourteen has left the course" | `14 left` |

### Suspending play

Press **Suspend play** and select the reason, for example **Lightning**. Pace clocks are paused for all groups, so the suspension does not count as slow play and groups that wait in the clubhouse keep their place in the order of play. Golfers who have checked in by phone see on their page that play is suspended. The course horn remains the official signal. Press **Resume play** when you sound the horn to restart.

### Correcting an entry

Every action can be undone. The confirmation message includes an **Undo** button, and the panel for each group lists all recorded entries under **Activity**.

## Reading the pace table

![Pace by hole](images/pace-table.webp)

Each row is one group. The numbers are the minutes the group took to play each hole.

* **Amber and red** minutes were lost through slow play, with an open hole ahead.
* **Blue** minutes were lost while the group was held up. The group could not have played faster.
* The **colored box** is the group's current hole, with the elapsed minutes on that hole. An **outlined box** is an estimated position, because the group has not been seen recently.
* **Stripes** ahead of a group are open holes.
* **Over** is the number of minutes the group is over or under time par.

Group status:

| Status | Meaning | Action |
|---|---|---|
| **On pace** | Within the alert thresholds | None |
| **Watch** | 5 minutes or more lost through slow play | Monitor the group |
| **Out of position** | 10 minutes or more lost through slow play, with open holes ahead | Monitor closely. An alert follows if the group delays others |
| **Causing delay** | Out of position, with an active pace alert | Dispatch a marshal |
| **Held up** | Late because of the group ahead | None. Do not issue a pace warning |

The 5 and 10 minute thresholds can be changed under **Settings, Holes and time par** (**Alert thresholds**).

Groups can also back up when no group in the line is playing slowly. The board reports this as well. The bottleneck is usually a par 3. Ask the group on the green to wave up the group behind.

## Marshals

Marshals can use the **Marshal** screen on the golf shop computer, or on their own phones when [the board is online](hosting.md). Create an access link for each marshal under **Settings, Users and devices**.

* **Pace alerts** show the hole, the group, the cart numbers and the distance from your current hole. Press **Respond** when you are on your way. **Suggested approach** describes how to open the conversation. The first contact is always courteous: greet the group, ask whether everything is all right, and offer help, for example with a lost ball. Then ask the group to regain position over the next two holes, and move on.
* After the contact, press **Log contact** and select the outcome. The group has two holes to regain position before the board raises another alert.
* When you pass a group, press **Tee**, **Fairway** or **Green** to record its position. One circuit of the course per hour is enough to identify the group that matters.
* Drive the course against the direction of play. You will see more groups.

Phones without a signal store entries and send them when service returns.

## Golfer check-in by phone

One printed code is posted at the counter. Golfers scan it with their own phones, and the board shows their positions on the course map. There is no app to install, no account, and no equipment to hand out or collect.

### One-time setup

1. Golfer check-in requires a course map. If you entered the scorecard manually, add the map first under **Settings, Map**.
2. Open **Check-in**.
   * If the screen shows **Go online and create the check-in code**, press it. Your course and its records are copied to the shared Tee-SheePa server, and the code is available immediately. Then save the access link shown on the screen, for example with **Email to myself**. This link is the only way to open your board from another computer.
   * If the app states that a server for your course is required, follow the [server setup guide](hosting.md). Setup takes about ten minutes. Connect to the server on the same screen, then press **Turn on**.
3. Press **Print** and post the sheet at the counter. The same code works for every golfer, every day.

The same address can be used on an NFC tag. Golfers hold their phones to the tag and the page opens. Copy the **Check-in page address** below the code to the tag.

### Steps for the golfer

1. Scan the code with the phone camera. A page opens in the browser.
2. Enter a name (optional). Tap **Check in and share my location**, and allow location access when the phone asks.
3. Give the number on the page to the golf shop.

If the golfer does not allow location access, the page explains how to change the setting, and the golf shop screen shows that the phone is not sharing its location.

After check-in, the page shows yardages to the front, center and back of the green.

### Steps for the golf shop

Within a few seconds, a check-in card opens on every golf shop screen, regardless of the page in use. It shows the same number as the golfer's phone.

1. Enter the golfer name, if the golfer has not already done so.
2. Assign the group. If the last name matches a booking near the current time, that group is already selected. Otherwise, select one of the next tee times on the card, or another tee time under **Other group**. The app does not guess, because a wrong match would track the wrong group.
3. Press Enter, or **Check in**.

The phone is now linked to that golfer, and the board follows the group.

* **No tee sheet.** Select **New group**, confirm the tee time and the group size, and press Enter. You can run a full day this way. While these golfers are on the course, the board shows the group under their names. After the round, only the tee time is kept.
* **Postponing a check-in.** Press **Later**. The card is reduced to a button that shows the number of check-ins to confirm. Press the button to open the card again. It also reopens when the next golfer checks in. The board cannot track the group until a group is assigned.
* **Wrong name or wrong group.** Open **Check-in**, open the menu next to the golfer, and select **Edit name or group**. The same menu contains **Disconnect phone**. When a phone is moved to another group, the positions it reported for the previous group are withdrawn.
* **"This phone is not sharing its location."** The card shows this message when the golfer has not allowed location access, and the list shows **location access denied**. Ask the golfer to follow the instructions on their screen before they leave the counter.
* **Invalid check-ins.** Under **Awaiting confirmation**, press **Remove** next to a phone that does not belong to a golfer. When more than five check-ins are pending, **Clear all** removes all of them.
* **Sound.** A sound plays when a golfer checks in. Browsers allow this only after you have clicked on the page once. You can turn it off for each computer on the **Check-in** screen, under **Check-in alerts**.
* **Early and late hours.** On the shared server, the first check-in before 5 AM or after 8 PM can take up to one minute to appear when the board is behind other windows.
* **Desktop notifications.** The computer can show a notification when the board is behind other windows. Press **Turn on desktop notifications** once and allow notifications in the browser.
* **Code for one group.** Open the group and press **Group check-in code**. Golfers who scan this code are added to the group automatically, with no confirmation by staff. The code works from two hours before the tee time.
* **Replacing or disabling the code.** **Replace code** invalidates the current code, and you must print the sheet again. **Turn off check-in** disconnects all phones.

One phone per group is sufficient. Up to eight phones can be connected to a group.

### What the board shows

Before a group tees off, a golfer on the course appears on the map as a small dot with a name. "On the course" means within 300 meters of a hole, which often includes the golf shop. After the group tees off, it appears as a circle on its current hole, and its phones appear as dots in the same color. A dot is removed after twelve minutes without an update. The **Check-in** screen shows when each phone last sent an update.

Waiting on the first tee does not start the round on the board.

### The screen must be on

This is the most important limitation of phone check-in. **A web page can read a phone's location only while the page is open and the screen is on.** A phone in a pocket sends no updates. This applies to every phone and browser, and no setting changes it.

The page gives golfers a reason to open it: the yardage to the green. The group's position updates each time a golfer checks a yardage. Between updates, the board uses estimates. **One look per hole by one golfer in the group is enough.**

We tested this on [140 simulated days](pace-model.md#does-it-work) with 8 minute tee time intervals:

| Position data available | Slow groups found | Held-up groups flagged by mistake |
|---|---|---|
| One golfer in every group checks a yardage once per hole | 97% | 0.6 per day |
| One golfer in every group checks on every third hole | 89% | 0.3 per day |
| One marshal only, no phones | 87% | 0.2 per day |

In practice, golfers will forget to open the page. Keep a marshal on the course, and advise golfers at the counter: "Open the page on every tee. It shows your yardage."

Additional information:

* For a phone in a cart mount, the page has a switch that keeps the screen on. This uses more battery.
* The page needs a signal to open. Once open, it continues to work without a signal and sends positions when service returns.
* If the page was closed, the golfer scans the code again. The round continues, and no action by staff is needed.
* Location sharing ends after the last hole, when you press **Mark finished**, or when the golfer stops it. The position and the name entered at check-in are then deleted. See [Privacy](privacy.md).
* The page follows the language of the phone: English, Spanish or Chinese.

## Reports and review

**Reports** summarizes the day: average round time, where time was lost, and recommended changes. The cause is often not a group. If your tee time interval is 7 minutes and your slowest par 3 can take a group only every 8.5 minutes, each group starts that hole slightly later than the group before it, and no marshal can correct that.

Press **Print** for a printed copy, or **Export CSV** for a file that opens in Excel.

**Players** shows pace history by booking name over many days, if you keep names. A name entered only at phone check-in is not included. Time held up behind other groups is shown but not counted as slow play. Read [Privacy](privacy.md) before you use this screen.

Review time par after several busy days. If two out of three groups exceed it although no group was slow, time par is too short.

## Backups

Without a server, all data is stored in the browser of one computer. Clearing the browser data deletes it.

* **Chrome and Edge** can update a backup file automatically. Open **Settings, Backup** and press **Set up automatic backup**. Save the file on a USB drive or in a folder that is copied to another location.
* **Other browsers**: press **Download a backup** once a week. The app shows a reminder.
* To move to another computer, restore the backup file there.

When the board is online, all data is stored on the server, and any computer with your access link can open it. Continue to download a backup regularly under **Settings, Backup**. A backup does not include access links, the check-in code or the golfers who are checked in.

## Frequently asked questions

**What does it cost?** Tee-SheePa is free. There is no paid version.

**Who can see our data?** You, and the people to whom you give an access link. If you use the shared server, its operator also has technical access. See [Privacy](privacy.md).

**Do golfers have to check in by phone?** No. Positions recorded by a marshal are sufficient. Each additional phone improves the accuracy of the board.

**Does it work with the phone in a pocket?** No. The position updates only when a golfer opens the page. See [The screen must be on](#the-screen-must-be-on).

**What if a golfer does not want to take part?** Check-in is optional. The board does not depend on it.

**Does it support 27 holes, or the same nine played twice?** Yes, both. Each booking has its own route.

**Does it support shotgun starts?** Yes. Assign a starting hole to each group.

**What if a group plays only nine holes or leaves early?** Select nine holes in the booking, or select **Left early** in the menu of the group.

**What if an alert named the wrong group?** Please [report it](https://github.com/LotusFlowerRain/Tee-SheePa/issues/new?template=wrong-call.yml). Avoiding incorrect alerts is the highest priority of the project.

**Which languages are available?** English, Spanish and Chinese. [Additional translations are welcome](../.github/CONTRIBUTING.md).
