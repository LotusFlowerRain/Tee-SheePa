# Putting the board online

Tee-SheePa works without a server. Open the app and set up your course. All data is stored in the browser of that computer.

A server is required for:

* **golfer check-in by phone**, which shows group positions on the board and gives golfers yardages to every green,
* **marshal access by phone**, to view the board and record group positions,
* **additional screens**, such as a second computer or a TV that is not connected to the first computer.

There are two options.

| | The shared server | A server of your own |
|---|---|---|
| Setup | One button | About ten minutes, once |
| Accounts | None | GitHub and Cloudflare, or a computer that stays on |
| Who could read the data | You, the people to whom you give an access link, and the operator of the shared server | You and the people to whom you give an access link |
| Updates | Automatic | You decide when |

## The shared server

No server setup is required. Set up your course in the browser. Then open **Check-in**, or **Settings, Users and devices**, and press **Go online and create the check-in code**. Your course and all daily records are copied to the server.

This button appears only if the site you use has a shared server. If the app states that a server for your course is required, continue with [A server of your own](#a-server-of-your-own).

* **Save your access link.** There is no account and no password. The **Check-in** screen shows the link immediately after you go online. Press **Email to myself**. The link opens your board on another computer, or on this computer if the browser is cleared.
* **Create access links for staff.** Create a link for each marshal and each screen under **Settings, Users and devices**.
* **Privacy and retention.** The operator of the shared server has technical access to your data. A course that is not used for 400 days is deleted. See [Privacy](privacy.md#if-you-use-the-shared-server).
* **Storage limits.** Limits apply so that one course does not use the capacity of the others. The tee sheet can be filled up to 60 days ahead and changed up to 14 days back. The records or a backup can be up to 6 MB, which is about 60 of the busiest days. If your records are larger when you go online, the most recent days are copied and the oldest remain in your browser. Later, you can download a backup and delete the oldest days under **Settings, Privacy**.
* **Daily capacity.** On the free Cloudflare plan, the shared server supports about two courses per day with golfers checked in by phone. When the daily limit is reached, the server stops until midnight UTC. Boards that are open continue to work and keep their entries, but golfers cannot check in. The operator of the server can tell you which plan is in use.
* **Leaving the shared server.** You can leave at any time. Download a backup (**Settings, Backup**), restore it on a server of your own, and print the new code. Then press **Delete all data** under **Settings, Backup** on the shared server.

## A server of your own

This is a small program that you control. It holds one course and runs at no cost on the free plan described below.

### Recommended: Cloudflare, free plan

You need two free accounts, one at GitHub and one at Cloudflare. No credit card is required. Setup takes about ten minutes.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/LotusFlowerRain/Tee-SheePa)

1. Press the button. Sign in to Cloudflare and allow it to connect to your GitHub account. It creates a copy of Tee-SheePa there.
2. Accept the suggested names and press **Deploy**. Wait for the confirmation that the deployment is complete.
3. Open the new address. It ends in `workers.dev`. Do this **immediately**, because the first person to open and claim the server becomes the manager.
4. Press **Claim this server** and set up your course, or restore the backup from your browser (**Settings, Backup**).
5. Under **Settings, Users and devices**, create an access link for each marshal and each screen. Each link has a QR code that opens the app on the device. No passwords are needed.
6. Open **Check-in**, press **Turn on**, and print the code for the counter. See [Golfer check-in by phone](guide.md#golfer-check-in-by-phone) in the operator guide.

If you see "Hello World" instead of Tee-SheePa, the copy was not completed. Delete the project at Cloudflare and press the button again.

**Free plan capacity.** The free plan includes 100,000 requests per day. Ten open screens for 14 hours use slightly more than one third of that. If 60 golfers keep the page open for the whole round, they use another sixth. Most golfers open the page only occasionally. If a day exceeds the limit, the server stops until midnight UTC. Phones store their entries and send them later. The board on the first computer continues to work.

**Updates.** Your copy does not update automatically. To install a new version:

1. Download a backup first (**Settings, Backup**). It contains the course and all daily records.
2. Delete your copy on GitHub, press the button again, and restore the backup.
3. **Access links and the check-in code are not included in the backup.** Create new links. Open **Check-in**, press **Turn on**, and print the new code. If you use NFC tags, write the new address to them.
4. Delete the old project at Cloudflare only after you have confirmed that the new one works.

### Alternative: your own computer with Docker or Node

This option suits a course with technical staff. The computer must stay on, and phones on the course must be able to reach it through an address that starts with `https://`. A service such as Cloudflare Tunnel or Tailscale can provide that address.

First, download the files:

```sh
git clone https://github.com/LotusFlowerRain/Tee-SheePa.git
cd Tee-SheePa
```

Then start the server with Docker:

```sh
docker build -t tee-sheepa .
docker run -d --restart unless-stopped -p 8080:8080 -v tee-sheepa:/data tee-sheepa
```

Or start it with [Node.js](https://nodejs.org) 24.15 or newer. No other installation is required:

```sh
npm start
```

Then open `http://localhost:8080`.

| Setting | Default | Notes |
|---|---|---|
| `PORT` | `8080` | |
| `HOST` | all addresses | Use `127.0.0.1` when a program on the same computer adds HTTPS |
| `DATA_DIR` | `./data`, in the container `/data` | Contains the database and a copy of it for each of the last seven days. Keep it on a local disk, not in a folder that syncs to a cloud service |

### Other hosting providers

Any provider that runs a container with persistent storage is suitable, for example [Railway](https://railway.com). Providers that clear the disk on restart, such as the free plan of Render, will lose your data.

## Frequently asked questions

**Who can see the data?** On a server of your own, only people with an access link from you. On the shared server, the operator also has technical access. An access link contains a long random key. You can revoke a link at any time, and it stops working immediately. The server does not store any key in readable form.

**What if a phone is lost?** Revoke its access link under **Settings, Users and devices**.

**What if I lose my own access link?** Keep a second manager link in a secure place. Without one, set up a new server and restore the backup. Then create new access links for all users and print the new check-in code, because the backup includes neither. The same applies to the shared server, where a lost link cannot be recovered. Restore the backup in a browser and press **Go online and create the check-in code** again. The old course can then no longer be deleted manually. It is deleted automatically after 400 days without use.

**What if the server is unavailable?** Every screen shows the last known state and stores your entries. They are sent when the server is available again. Golfers who have checked in keep their yardages, and their positions are sent later.

**Can several courses share a server?** The shared server holds many courses and keeps their data separate. A server of your own holds one course. A facility with two 18 hole courses can set up both as one course with several routes, or run two servers.

For developers: the requests are described in [api.md](api.md), and implementation notes are in [hosting-notes.md](hosting-notes.md).
