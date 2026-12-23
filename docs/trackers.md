# Live positions

You do not need trackers. A marshal who notes the groups they pass is enough to find the group that holds everybody up. Trackers make the board faster and the map livelier, and a few of them already help. You do not need one for every group.

You need [the optional server](hosting.md), and holes with a line on the map (Settings, Map).

| | Costs | Works in a pocket | Good for |
|---|---|---|---|
| [Golfers share their own phone](guide.md#golfers-phones) | Nothing | No, only while the page is open | The start. Print a poster, that is all |
| [An old phone in the cart](#an-old-phone-in-the-cart) | A SIM card | Yes | Courses with carts |
| [A tracker from a shop](#a-tracker-from-a-shop) | About 30 to 100 dollars each | Yes | Walkers, or many carts |

All of them can be mixed. When a group has a tracker and phones, the tracker goes first.

**Golfers never install anything.** They share their phone in the browser, or the device belongs to the course and rides in a cart or on a bag for one round.

## An old phone in the cart

The cheapest way. Any Android phone from the last few years works, or an iPhone with iOS 15 or newer.

1. Put a SIM card with a small data plan into it, or use the Wi-Fi of the course if it reaches every hole.
2. Install **Traccar Client**, a free and open source app, from [Google Play](https://play.google.com/store/apps/details?id=org.traccar.client) or the [App Store](https://apps.apple.com/app/traccar-client/id843156974).
3. In Tee-SheePa open **Settings, Trackers**, type a name for the phone, for example "Cart 7", and scan the QR code. It sets up everything.
4. Allow the location **always**, not only while the app is open. On Android also switch off battery saving for this app.
5. Mount the phone in the shade, on a charger. Phones get hot in the sun and stop.

It sends a position once a minute, also with the screen locked. Without a signal it keeps the positions and sends them later. Test one phone for a whole round before you set up twenty.

## A tracker from a shop

Tee-SheePa does not speak the languages of trackers. A [Traccar](https://www.traccar.org) server does, more than 200 of them, and passes the positions on. You can run one yourself for free or rent one.

In the configuration of Traccar:

```xml
<entry key='forward.type'>json</entry>
<entry key='forward.url'>the address from Settings, Trackers</entry>
<entry key='forward.retry.enable'>true</entry>
```

Two things to know before you buy:

* **Voltage.** Electric carts run at 36 or 48 volts. Many car trackers break above 30. Choose one that takes up to about 90 volts.
* **Network.** Buy LTE, not 2G. The old networks are being switched off.

Traccar keeps every position until somebody deletes it. Set up its daily clean up, or your short retention in Tee-SheePa is worth little.

Trackers on LoRaWAN work as well, through The Things Stack or ChirpStack. Send their messages to the same address.

**AirTags and similar tags do not work for this.** They promise no regular position, and they warn golfers that somebody is following them.

## Giving a tracker to a group

Open **Trackers**, choose one that is ready, and give it to a group before they tee off. Take it back when they return it. The screen shows which devices are out, which need charging, and which did not come back.

## How positions become holes

Holes lie side by side, and golfers slice. In simulations the nearest fairway was the wrong one for about every tenth position. So the server follows each group along the course in playing order ([core/locate.js](../core/locate.js)), and changes the hole only when it is sure. A hole begins when the cart leaves the tee, not when it arrives, so that waiting on a tee does not look like slow play. The server writes down that moment, and forgets the position as soon as the next one arrives.

## For programmers

The address accepts `GET` and `POST` with `id`, `lat`, `lon` and `timestamp`, as a form, as a query or as JSON, and the formats of Traccar Client, Traccar, OwnTracks, The Things Stack and ChirpStack. It always answers 200. See [api.md](api.md).
