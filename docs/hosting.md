# Sharing the board: the optional server

Tee-SheePa works without a server. Open the app, set up your course, and everything stays in the browser of that one computer.

You need the server when you want

* **golfers who share their own phone** for one round, and see how far it is to every green,
* marshals to see the board and note groups **on their own phones**,
* a **second computer**, or a television that is not connected to the first one,
* **live positions** from trackers or from old phones in the carts.

It is a small program that belongs to you. It holds one course, costs nothing on the free plans below, and nobody else can read it.

## The easy way: Cloudflare, free

You need two free accounts, one at GitHub and one at Cloudflare. No credit card. It takes about ten minutes.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/LotusFlowerRain/Tee-SheePa)

1. Press the button. Sign in to Cloudflare, and let it connect to your GitHub account. It makes a copy of Tee-SheePa there.
2. Accept the suggested names and press **Deploy**. Wait until it says that it is done.
3. Open the new address. It ends in `workers.dev`. Do this **right away**: the first person who opens it becomes the manager.
4. Press **Make this server yours** and set up your course, or restore the backup from your browser (Settings, Backup).
5. In **Settings, People and screens** make a link for every marshal and every screen. Each one opens the app with a scan of a QR code. Nobody needs a password.

If you see "Hello World" instead of Tee-SheePa, the copy did not arrive. Delete the project at Cloudflare and press the button again.

**What fits into the free plan.** 100,000 requests a day. Ten open screens and 40 trackers that report once a minute need about half of that, and the phones of 60 golfers another sixth. If a day goes over the limit, the server rests until midnight UTC. The phones keep their notes and send them later. The board on the first computer goes on working.

**Updates.** Your copy does not change by itself. When there is a new version you want:

1. Download a backup first (Settings, Backup). The course and all days are in it.
2. Delete your copy on GitHub, press the button again, and restore the backup.
3. **Links for people, the address for trackers and the code for golfers' phones are not in the backup.** Make new links, and scan the new code on every tracker phone. Turn on Golfers' phones again, print the new poster, and write the new address on the NFC tags if you use them.
4. Delete the old project at Cloudflare only when the new one works.

## On your own computer: Docker or Node

For a course with somebody who likes to do this. The computer has to stay on, and phones on the course need to reach it through an address that starts with `https://`. A service such as Cloudflare Tunnel or Tailscale can provide that.

First get the files:

```sh
git clone https://github.com/LotusFlowerRain/Tee-SheePa.git
cd Tee-SheePa
```

Then with Docker:

```sh
docker build -t tee-sheepa .
docker run -d --restart unless-stopped -p 8080:8080 -v tee-sheepa:/data tee-sheepa
```

Or with [Node.js](https://nodejs.org) 24.15 or newer, without installing anything else:

```sh
npm start
```

Then open `http://localhost:8080`.

| Setting | Default | |
|---|---|---|
| `PORT` | `8080` | |
| `HOST` | all addresses | `127.0.0.1` when a program on the same computer adds HTTPS |
| `DATA_DIR` | `./data`, in the container `/data` | The database, and a copy of it for each of the last seven days. Keep it on a local disk, not in a folder that syncs to a cloud |

## Other hosts

Anything that runs a container and keeps a disk will do, for example [Railway](https://railway.com). Hosts that forget their disk when they restart, such as the free plan of Render, will lose your data.

## Questions

**Who can see the data?** Only people with a link from you. A link is a long random key. You can delete one at any time, and it stops working at once. The server stores no key in a readable form.

**What if a phone gets lost?** Delete its link in Settings.

**What if I lose my own link?** Keep a second manager link in a safe place. Without one, set up a new server and restore the backup. Then make new links for everybody, scan the new code on every tracker phone, and print a new poster for golfers' phones: links, the address for trackers and the code for golfers are not in the backup.

**What if the server is down?** Every screen shows the last state and keeps your notes. They are sent when the server is back.

**Can several courses share a server?** One server holds one course. A site with two eighteens can set up both as one course with several routes, or run two servers.

For programmers: the requests are described in [api.md](api.md), notes about the inside in [hosting-notes.md](hosting-notes.md).
