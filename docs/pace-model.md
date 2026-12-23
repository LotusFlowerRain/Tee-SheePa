# How Tee-SheePa finds the group that holds everybody up

Most boards colour every late group red. On a busy day that can be a large part of the course, and many of those groups are late because they stand behind somebody else. Golfers who are told off for that remember it.

Tee-SheePa asks another question: **where would a visit help?** This page explains how it answers, what the numbers rest on, and where it can be wrong.

## A golf course is a one-lane road

A group can only start a hole when the group in front is out of range. On a par 3 that takes until the green is clear. On a longer hole the landing area is enough. Nobody overtakes, so a delay travels backwards through the whole field.

That gives every hole two numbers:

* **Goal minutes**, how long a group of four needs with nobody in the way.
* **Gap**, the fewest minutes that must pass before the next group can start the hole. The hole with the largest gap decides how many groups an hour the course can take. It is nearly always a par 3.

With them the engine plays the day like a board game. What somebody saw is a fact. What nobody saw is worked out from the facts around it, and no group ever drives through the one in front ([core/queue.js](../core/queue.js)).

## Own time and waiting time

Every minute over the goal is put into one of two boxes:

* **Waiting**: the group started a hole as soon as the one in front was out of range. It could not have been faster.
* **Slow play**: there was room in front, and the time was lost anyway.

Only slow play gets a group called slow. That happens when it has lost 10 minutes or more that way and it is not right behind another group. From 5 minutes it is worth an eye. Both limits can be changed in the settings.

Some things raise the bar, because a wrong call costs more than a late one:

* **Nobody has seen them lately.** An estimate gets worse with time, so the engine gives a group more benefit of the doubt the longer it was out of sight.
* **The group in front was out of sight.** Then the reason may be that group. The call says so: "Check Johnson first."
* **Everybody is slow today.** When the middle group of the field plays 8 percent slower than the goal, the wind or the greens are the reason. The others are measured against the field.
* **Play was stopped.** The clock stands still for everybody during lightning.
* **They have just been spoken to.** A group gets about two holes to close the gap before it is called again.

A call also says what it costs to do nothing. The engine plays the rest of the day twice, once as it is and once with that group picking up the pace, and compares the finish of every group behind.

When a line forms and nobody in it is slow, there is nobody to blame. The usual reason is a par 3, or tee times that are too close. The board says that, and suggests waving the next group up.

## Where the numbers come from

There is no single table that everybody agrees on. These are starting values, and every course should replace them with its own after a few busy days.

| Number | Value | Based on |
|---|---|---|
| Minutes for a group of four, nobody in the way | 10, 13 and 16 for a par 3, 4 and 5, or yards / 48 + 5.5 when the length is known | The example in the [R&A Pace of Play manual](https://www.randa.org/pace-of-play/manual), and the [formula of the USGA Pace Rating system](https://www.popeofslope.com/paceofplay/14.html) plus 1.5 minutes for walks and trouble. The 1.5 is our own fit |
| Goal for the round | those minutes plus 5 percent | The course owners' manual by Bill Yates allows that on a full course |
| Carts on the paths only | half a minute to a minute and a half more per hole | USGA formula, yards / 42 |
| Gap between groups on a par 3 | 8.5 minutes at 140 yards, 10 at 210, never less than 7.5 or more than 10.5 | Worked out from timings on five courses by [Tiger and Salzer](https://three45golf.org/wp-content/uploads/2015/02/Tiger_Salzer.pdf), 2004 |
| Gap on a par 4 and 5 | 7.5 and 7 minutes | An assumption. It lies between the values used in two queue models, by [Choi, Fu and Whitt](https://par.nsf.gov/servlets/purl/10120236) and by [Riccio](https://www.three45golf.org/wp-content/uploads/2015/02/analyzing-the-pace-of-play-in-golf.pdf). We know of no measurement. A morning with a stopwatch on your course would be better |
| Smaller groups | about a minute a hole less for each missing player | [Time study by Tiger and Ellerbrook](https://www.golfsciencejournal.org/api/v1/articles/4987-improving-golf-pace-of-play-using-time-study-analysis-influencing-factors-on-the-green-and-tee-box.pdf), 0.8 minutes on tee and green alone |
| A call at 10 minutes, an eye at 5 | | The bands that several courses and cart systems use, from 2001 until today |
| Two holes to catch up | | Course policies, for example at the University of Georgia |

For comparison: 40,460 rounds on 175 US courses took 4 h 17 min on average, and the first group of the day 3 h 46 min ([Riccio](https://www.three45golf.org/wp-content/uploads/2015/02/pace-of-play-in-american-golf-by-lucius-riccio.pdf)).

## Does it work?

Nobody can test this with real rounds, because on a real course nobody knows the true reason for a delay. So [scripts/simulate.js](../scripts/simulate.js) makes up days with 26 groups, plants one or two slow groups in them, adds lost balls and late starts, and then looks at what the board says. The simulated world works differently from the engine on purpose. Run it yourself with `npm run simulate`.

140 made-up days for each line:

| What is known | Tee times every | Waiting groups blamed per day, with the usual rule "10 minutes over" | with Tee-SheePa | Slow groups found | Half of the finish times are right within |
|---|---|---|---|---|---|
| Every group has a tracker | 10 min | 14.5 | 0.2 | 97% | 8 min |
| Three groups in four have one, one marshal | 10 min | 14.5 | 0.5 | 97% | 8 min |
| In every second group a golfer looks at their phone once per hole, one marshal | 10 min | 14.2 | 0.3 | 95% | 11 min |
| No trackers, one marshal who rides round | 10 min | 14.0 | 0.1 | 92% | 12 min |
| Every group has a tracker | 8 min | 19.0 | 0.7 | 97% | 8 min |
| Three groups in four have one, one marshal | 8 min | 19.0 | 1.1 | 93% | 9 min |
| In every second group a golfer looks at their phone once per hole, one marshal | 8 min | 18.9 | 0.7 | 94% | 12 min |
| No trackers, one marshal who rides round | 8 min | 18.9 | 0.2 | 87% | 15 min |

Not counted are the calls that come with a doubt ("Check Davis first: they are in front, and nobody has seen them lately"): 0.1 or 0.2 waiting groups a day in the cases with a marshal.

The trackers in this simulation are off by a minute or two, as real ones are. The phones are seen once per hole, somewhere between the tee and the green, and the minutes in between are estimated.

The price is patience. With trackers a slow group is called about an hour after it slows down, 6 to 26 minutes later than with the simple rule. With golfers' phones it takes about 80 minutes. With one marshal and no trackers it takes about an hour and 40 minutes, 25 to 54 minutes later than the simple rule. More sightings make it faster.

**Read this as "the logic does what it claims", not as a promise about your course.** A simulated world is tidy. Real groups stop for lunch, lose a wallet, or let their friends join on the 10th tee.

## How this compares with the rules of golf

The R&A calls a group out of position when it is over its time **and** has lost touch with the group in front ([Committee Procedures 8K](https://www.randa.org/en/rog/committee-procedures/8)). That is written for competitions with referees. The idea is the same as here: late alone is not enough. In everyday golf a course makes its own rules.

## What it does not know

* Why somebody is slow. A lost ball, an injury or a ruling look the same as chatting. That is why the first step is always "say hello and ask if everything is all right".
* Whether the goal is fair. If most groups miss it on most days, the goal is wrong, or the tee times are too close. The report says which.
* Two groups playing together, or a group that lets others through. A sighting puts them back in the right order.
