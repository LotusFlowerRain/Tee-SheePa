# Security

Please do not open a public issue for a security problem. Use **Report a vulnerability** on the [Security page](https://github.com/LotusFlowerRain/Tee-SheePa/security) of this repository instead. It reaches only the maintainers.

Please describe what somebody could do, and how. You will get an answer within a week. This is a volunteer project, so a fix can take a little longer.

Only the newest version gets fixes.

What counts: reading or changing the data of a course without a link, getting more rights than a link gives, running code in somebody's browser, stopping a server with a single request.

What is known and accepted:

* The address for trackers holds a secret, because tracker apps cannot send a password. Whoever knows it can send false positions, and nothing else. It can be changed in Settings.
* The code on the poster for golfers is no secret. Whoever has it can see the tee times of today without names, connect a phone to one of the groups and send false positions on the course. They can put the group on a wrong hole of the board, or finish it, but not faster than somebody could walk. It opens nothing else. The panel of a group shows how many phones are connected and can disconnect them, and the code can be changed or switched off in Settings.
* A new server belongs to the first person who opens it.
* Whoever can use the browser of the pro shop computer can see its board.
* The public site shares its browser storage with every other page under lotusflowerrain.github.io, because browsers keep it by host name. So nothing else is published there. A course that does not want to depend on that runs its own copy.
