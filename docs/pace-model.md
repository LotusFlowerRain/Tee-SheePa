# How Tee-SheePa identifies the group causing the delay

Most pace boards show every late group in red. On a busy day that can be a large part of the field, and many of those groups are late because they are held up by a group ahead. A pace warning to those golfers does not help and costs goodwill.

Tee-SheePa answers a different question: **where should a marshal be dispatched?** This page explains how it does so, what the numbers are based on, and where it can be wrong.

## A golf course is a one-lane road

A group can only start a hole when the group ahead is out of range. On a par 3 that takes until the green is clear. On a longer hole the landing area is enough. Nobody overtakes, so a delay travels backwards through the whole field.

That gives every hole two numbers:

* **Time par**, the minutes allotted to a group of four with an open hole ahead.
* **Minimum gap**, the fewest minutes that must pass before the next group can start the hole. The hole with the largest minimum gap is the bottleneck hole. It sets how many groups per hour the course can take, and it is nearly always a par 3.

With these numbers the engine projects the day group by group. Observed positions are treated as facts. Positions in between are estimated from them, and no group is ever projected through the one ahead ([core/queue.js](../core/queue.js)).

## Slow play and time held up

Every minute over time par is counted as one of two things:

* **Held up**: the group started a hole as soon as the group ahead was out of range. It could not have been faster.
* **Slow play**: there was an open hole ahead, and the time was lost anyway.

Only slow play puts a group **out of position**. That happens when it has lost 10 minutes or more that way and it is not right behind another group. From 5 minutes it is shown as **Watch**. Both limits can be changed under **Settings, Holes and time par**, in **Alert thresholds**.

Some conditions raise the alert threshold, because a wrong pace alert costs more than a late one:

* **No recent sighting of the group.** An estimate gets worse with time, so the engine allows a group more margin the longer it has not been seen.
* **No recent sighting of the group ahead.** That group may be the cause of the delay. The pace alert says so: "Check Johnson first."
* **The whole field is slow today.** When the middle group of the field plays 8 percent slower than time par, the wind or the greens are the reason. The others are measured against the field.
* **Play was suspended.** Pace clocks are paused for all groups, for example during lightning.
* **The group has just been contacted.** It has about two holes to regain position before the next pace alert.

A pace alert also shows the projected impact. The engine projects the rest of the day twice, once as it is and once with that group picking up the pace, and compares the finish of every group behind.

When groups are backed up and none of them is playing slowly, no group is named as the cause. The usual reason is a par 3, or a tee time interval that is too short. The board says so, and at a par 3 it suggests that the group on the green wave up the group behind.

## Where the numbers come from

There is no single table that everybody agrees on. These are starting values, and every course should replace them with its own after a few busy days.

| Number | Value | Based on |
|---|---|---|
| Minutes for a group of four with an open hole ahead | 10, 13 and 16 for a par 3, 4 and 5, or yards / 48 + 5.5 when the length is known | The example in the [R&A Pace of Play manual](https://www.randa.org/pace-of-play/manual), and the [formula of the USGA Pace Rating system](https://www.popeofslope.com/paceofplay/14.html) plus 1.5 minutes for walks and trouble. The 1.5 is our own fit |
| Time par for the round | those minutes plus 5 percent | The course owners' manual by Bill Yates allows that on a full course |
| Cart path only | half a minute to a minute and a half more per hole | USGA formula, yards / 42 |
| Minimum gap on a par 3 | 8.5 minutes at 140 yards, 10 at 210, never less than 7.5 or more than 10.5 | Worked out from timings on five courses by [Tiger and Salzer](https://three45golf.org/wp-content/uploads/2015/02/Tiger_Salzer.pdf), 2004 |
| Minimum gap on a par 4 and 5 | 7.5 and 7 minutes | An assumption. It lies between the values used in two queue models, by [Choi, Fu and Whitt](https://par.nsf.gov/servlets/purl/10120236) and by [Riccio](https://www.three45golf.org/wp-content/uploads/2015/02/analyzing-the-pace-of-play-in-golf.pdf). We know of no measurement. A morning with a stopwatch on your course would be better |
| Smaller groups | about a minute a hole less for each missing player | [Time study by Tiger and Ellerbrook](https://www.golfsciencejournal.org/api/v1/articles/4987-improving-golf-pace-of-play-using-time-study-analysis-influencing-factors-on-the-green-and-tee-box.pdf), 0.8 minutes on tee and green alone |
| Out of position at 10 minutes, watch at 5 | | The bands that several courses and cart systems use, from 2001 until today |
| Two holes to regain position | | Course policies, for example at the University of Georgia |

For comparison: 40,460 rounds on 175 US courses took 4 h 17 min on average, and the first group of the day 3 h 46 min ([Riccio](https://www.three45golf.org/wp-content/uploads/2015/02/pace-of-play-in-american-golf-by-lucius-riccio.pdf)).

## Does it work?

Nobody can test this with real rounds, because on a real course nobody knows the true reason for a delay. So [scripts/simulate.js](../scripts/simulate.js) simulates days with 26 groups, places one or two slow groups in them, adds lost balls and late starts, and then looks at what the board says. The simulated world works differently from the engine on purpose. Run it yourself with `npm run simulate`.

140 simulated days for each line:

| What is known | Tee times every | Held up groups wrongly flagged per day, with the usual rule "10 minutes over" | with Tee-SheePa | Slow groups found | Half of the finish times are right within |
|---|---|---|---|---|---|
| In every group one golfer looks at their phone once per hole | 10 min | 14.1 | 0.2 | 98% | 10 min |
| The same, but only on every third hole | 10 min | 14.1 | 0.1 | 94% | 12 min |
| In every second group a golfer looks at their phone once per hole, one marshal | 10 min | 14.2 | 0.3 | 95% | 11 min |
| No phones, one marshal who rides round | 10 min | 14.0 | 0.1 | 92% | 12 min |
| In every group one golfer looks at their phone once per hole | 8 min | 18.9 | 0.6 | 97% | 11 min |
| The same, but only on every third hole | 8 min | 18.8 | 0.3 | 89% | 13 min |
| In every second group a golfer looks at their phone once per hole, one marshal | 8 min | 18.9 | 0.7 | 94% | 12 min |
| No phones, one marshal who rides round | 8 min | 18.9 | 0.2 | 87% | 15 min |

Not counted are the pace alerts that name another group to check first ("Check Davis first. They are directly ahead and have not been seen recently."): at most 0.2 held up groups a day.

A web page only knows where a phone is while somebody looks at it. So the phones in this simulation are seen once per hole, somewhere between the tee and the green, or on every third hole only. The minutes in between are estimated.

The tradeoff is a later alert. When one golfer in every group looks once per hole, the pace alert for a slow group comes about 70 minutes after it slows down, 14 to 33 minutes later than with the simple rule. With a look on every third hole it takes about an hour and a half. With one marshal and no phones it takes about an hour and 40 minutes, 25 to 54 minutes later than the simple rule. More looks make it faster.

**Read this as "the logic does what it claims", not as a promise about your course.** A simulated world is tidy. Real groups stop for lunch, lose a wallet, or let their friends join on the 10th tee.

## How this compares with the rules of golf

The R&A calls a group out of position when it is over its time **and** has lost touch with the group ahead ([Committee Procedures 8K](https://www.randa.org/en/rog/committee-procedures/8)). That is written for competitions with referees. The idea is the same as here: being late is not enough on its own. In everyday golf a course makes its own rules.

## What it does not know

* Why a group is slow. A lost ball, an injury or a ruling look the same as slow habits. That is why the suggested approach always starts with "Greet the group and offer help".
* Whether time par is realistic. If most groups miss it on most days, time par is wrong, or the tee time interval is too short. The report says which.
* Two groups playing together, or a group that lets others through. A sighting puts them back in the right order.
