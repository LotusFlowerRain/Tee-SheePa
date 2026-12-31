# Security policy

Do not open a public issue for a security problem. Use **Report a vulnerability** on the [Security page](https://github.com/LotusFlowerRain/Tee-SheePa/security) of this repository. The report is visible only to the maintainers.

Describe what an attacker could do and how. You will receive a response within one week. This is a volunteer project, so a fix can take longer.

Only the latest version receives security fixes.

## Scope

The following are treated as vulnerabilities:

* Reading or changing the data of a course without an access link
* Obtaining more permissions than an access link grants
* Running code in another person's browser
* Stopping a server with a single request

## Known and accepted limitations

* **The counter code is not secret.** Anyone who has it can check in from any location, under any name, and a check-in card opens at the golf shop. That person sees the name and the holes of the course, and no information about other golfers. The board does not use the phone to track a group until the golf shop assigns it to one. Up to 60 phones can be pending at the same time. When another phone checks in, the oldest pending phone from the internet address with the most pending phones is removed. One person can therefore fill the list but cannot keep others out. The golf shop can remove all pending phones with **Clear all**, and a manager can use **Replace code** or **Turn off check-in** on the **Check-in** screen.
* **A group check-in code links a phone to that group immediately.** Anyone who has it can send false positions on the course and place the group on the wrong hole of the board, or finish its round, but not faster than a person could walk. The **Check-in** screen lists every phone and can disconnect it.
* **A new server belongs to the first person who opens and claims it.**
* **Anyone can create a new, empty course on a shared server.** The limits are five per hour from one address and 100 per hour in total. A person with many addresses can therefore prevent others from creating a course during that hour. An empty course is deleted after 7 days.
* **The operator of a shared server has technical access to the data of the courses on it.** See [Privacy](../docs/privacy.md#if-you-use-the-shared-server).
* **Anyone who can use the browser of the golf shop computer can see its board.**
* **The public site shares its browser storage with every other page under lotusflowerrain.github.io**, because browsers separate storage by host name. For this reason, nothing else is published there. A course that does not want to depend on this can run its own copy.
