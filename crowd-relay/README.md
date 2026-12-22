# Crowd Cameras relay

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/GustafMos/rsmps/tree/main/crowd-relay)

A tiny server that lets audience phones and your app find each other. It only passes short text messages around; the video
goes straight from the phone to your app and never touches this server. Everyone runs their own, on Cloudflare's free plan:
there is no shared relay.

## Set it up (once, about two minutes)

1. Press the **Deploy to Cloudflare** button above. Sign in (or make a free Cloudflare account) and follow the page.
2. The Deploy page asks for nothing; just press **Deploy**.
3. Wait about a minute. When it is done it shows your relay address, which ends in `.workers.dev`
   (for example `https://rsmps-crowd.yourname.workers.dev`). Copy it.
4. In the app, add a **Crowd Cameras** node, select it, paste the address under **Paste your relay address** and press **Connect**.
   The app remembers it, so later nodes need nothing more.

To check by hand, open your address followed by `/api/health` in a browser: you should see `{"ok":true,...}`.

## Screen Wall (new: deploy again to get it)

The same relay also runs **Screen Wall**: phones, tablets and monitors scan a QR code from a Screen Wall node, each shows a code, one
photo places them, and every screen then shows its part of one picture. Rooms for it are a second kind (`{"kind":"wall"}` when a room
is made), screens join at `/w/<room>` and the app only asks the relay what it can do (`/api/health` lists `"features":["wall"]`
from relay version 2). A relay set up before this does not know the new page: press **Deploy to Cloudflare** again (same button, same
account, it updates your relay) and the app stops saying "Your relay is from before Screen Wall". Nothing changes for Crowd Cameras.
A wall room holds up to 48 screens; the picture goes from the app to every screen as one video (never through this server), and a
photo from a phone used as the camera goes the same way, small and never stored.

### Big walls: screens pass the picture on

With more than 4 screens, this computer feeds only the first 4 (the Screen Wall node's Advanced setting **Direct feeds**, 1 to 16). Every other
screen gets the picture from a screen that is already showing it: each screen passes it on to at most two others, at most three steps from this
computer, and a screen on the same Wi-Fi is preferred. The relay does nothing new for this: it only carries the same small messages
(`tree`, `peer-signal`, `link`, `delay`) and never sees video. Every 5 seconds each screen tells the organiser how its own link is doing. A forwarded
screen whose link is slow or lossy (the same limits as the route chip) is given another screen, or this computer, at most once every 20 seconds; the
organiser also tells all screens to hold the picture back to the slowest one (at most 0.4 s) so the wall stays in step. A forwarded screen's chip reads
"via Screen 2 · 80 ms". The node's **Routing** setting: *Automatic* (pass on only above 4 screens), *Direct only* (never), *Pass along* (always).
With 4 screens or fewer nothing is passed on. Screens only reach each other with the browser's normal connection setup (the same STUN servers as
before); the TURN relay is not used between screens.

### Touches: fingers on the screens come back to the computer

A screen that shows the picture sends the fingers on it back to the organiser: `{"t":"touch","p":[{"id":0,"x":0.4,"y":0.7,"down":true}]}`, at most
10 fingers, `id` 0 to 9 (kept while the finger is down), `x` and `y` 0 to 1 of the screen's page (left to right, top to bottom), `down:false` when the
finger lifts. The page sends a finger going down or up at once, moves at most 30 a second, and repeats held fingers every 0.4 s (a still finger sends
nothing by itself). It goes over the screen's own data channel to the organiser when it has one, else through this relay, which checks every number
(finite, in range, at most 10 fingers, no id twice), only accepts it from a screen that has said hello, allows each screen 40 touch messages a second
(a message that lifts a finger is never refused) and passes it on with `from` added. **Deploy the relay again to get touches:** the screen page that sends them is served by the relay, and screens that pass the picture on use its socket for them. The built-in relay of the desktop app and `npm run dev` already have it. The app turns each finger back through the matrix that puts the picture on that screen, so the Screen Touch node gives positions on
the picture wired into the Screen Wall.

## Phones on mobile data (optional, add after deploying)

Most phones on Wi-Fi connect straight to your computer. Mobile data and strict Wi-Fi (hotels, venues) often block that, and then
the picture needs a helper (a TURN server). Cloudflare offers one, free up to 1,000 GB a month:

1. In the Cloudflare dashboard open Realtime > TURN Server and press Create. Copy the Key ID and the API token it shows
   (the token is shown only once).
2. Open Workers & Pages > your relay (`rsmps-crowd`) > Settings > Variables and Secrets. Add two secrets: `TURN_KEY_ID` (the Key ID)
   and `TURN_KEY_API_TOKEN` (the API token). Save. No redeploy is needed: saving a secret updates the Worker.
3. In the app, select the Crowd Cameras node and press **Check again**. It says "Phones on mobile data: ready (TURN on)".

**TURN is only used when needed, and it can never cost you.** Phones start without TURN (`/api/ice?room=X` answers STUN only). Only
a phone whose direct connection failed asks again with `turn=1` (once per page) and gets credentials. Cloudflare itself has no
spending cap (past 1,000 GB it charges $0.05 per GB), so the relay keeps its own book (a second Durable Object, `TurnBudget`): each
credential reserves its worst case (3 hours at 4 Mbps, 5.4 GB), and the relay stops handing out TURN once the reserved GB in any
rolling 30 days would pass the safety cap, or when one room asked more than 20 times in 30 days. The cap is **500 GB** unless you
set the optional plain-text variable `TURN_SAFE_GB` (Settings > Variables and Secrets; 0 to 900, anything above 900 counts as 900,
not a number counts as 500). When the cap is reached phones still try a direct connection and the app says "TURN paused". The
panel and `/api/health` (`turnUsedGB`, `turnCapGB`) show the use. Redeploy once (same Deploy button) so the relay gets the new
`BUDGET` object.

Without this the relay still works, but some phones on mobile data may not manage to send their picture. The Deploy page does not
ask for these values on purpose, so that deploying always goes through. (`/api/health` only says whether they are set, never their values.)

## Routes and delay

Each phone (Crowd Cameras) and screen (Screen Wall) shows a small chip with its route and delay: **Wi-Fi** (direct on the same network), **Internet** (direct over the internet) or **Cloudflare** (through the TURN relay). The app reads this from the video connection's own reports every 3 seconds, so nothing extra is sent.

- A link that stays slow for 8 seconds (delay over 400 ms, more than 8 % of packets lost, or no new picture for 4 seconds) asks that phone or screen for Cloudflare TURN. Without a TURN key, or when the safe data cap is used up, it stays as it is and does not ask again for 2 minutes.
- On Cloudflare, a link that is still slow after a minute tries the direct way again, and one that has been fine for 2 minutes on the same network goes direct again, which saves TURN data.
- A device changes route at most once every 20 seconds.

Between the app and a phone this is one small message each way (`route`, and `route-result` to say whether TURN was available).

## Instead of the button: deploy by hand

You need Node.js and a free Cloudflare account. In this folder:

1. `npm install`
2. `npx wrangler login` (a browser window opens)
3. `npm run deploy` (builds the phone page into `public/`, then runs `wrangler deploy`)
4. Optional TURN secrets: `npx wrangler secret put TURN_KEY_ID` and `npx wrangler secret put TURN_KEY_API_TOKEN`.
5. To test TURN locally with `npm run dev`, create `.dev.vars` in this folder with the two keys (`TURN_KEY_ID=...` and `TURN_KEY_API_TOKEN=...`). It is git-ignored.

It prints your relay address. To update later, run `npm run deploy` again.

## What is in this folder

This folder is the whole relay, fully self-contained (the button copies just this folder):
`src/` the Worker and one Durable Object per room, `shared/` the message format and room rules (the app's own dev stand-in
imports these too, and the wall codes), `phone/` the pages people see after scanning the QR code: `index.html` + `main.ts` for
Crowd Cameras and `wall.html` + `wall.ts` for Screen Wall (`npm run build` makes `public/crowd.*` and `public/wall.*` from them).

## Free plan limits (as of writing, check Cloudflare's pages for current numbers)

- Workers: 100,000 requests per day. A phone joining costs one page load plus one connection, so thousands of phones a day are fine.
- Durable Objects: 100,000 requests and 13,000 GB-seconds per day. Idle rooms sleep and cost nothing.
- Message passing is cheap: incoming WebSocket messages count 1 request per 20 messages.
- TURN: 1,000 GB per month free, then $0.05 per GB with no spending cap on Cloudflare's side. The relay's own safety cap (default 500 GB per rolling 30 days, `TURN_SAFE_GB`) stops handing out TURN long before that, so it never leaves the free tier.
- A room holds up to 60 phones (48 screens in a Screen Wall room) and is forgotten 15 minutes after the operator leaves.

If you go over, the relay stops answering until the next day; nothing is charged on the free plan.

## Try it on your computer without Cloudflare

`npm run dev` in the main project already includes a stand-in relay with the same address layout, so you can test without deploying.
