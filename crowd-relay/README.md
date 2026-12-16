# Crowd Cameras relay

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/GustafMos/rsmps/tree/main/crowd-relay)

A tiny server that lets audience phones and your app find each other. It only passes short text messages around; the video
goes straight from the phone to your app and never touches this server. Everyone runs their own, on Cloudflare's free plan:
there is no shared relay.

## Set it up (once, about two minutes)

1. Press the **Deploy to Cloudflare** button above. Sign in (or make a free Cloudflare account) and follow the page.
2. It asks for two optional values (`TURN_KEY_ID`, `TURN_KEY_API_TOKEN`). Leave them empty for now; see "Phones on mobile data" below.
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

## Phones on mobile data (optional)

Most phones connect straight to your computer. Some networks (many mobile data connections, hotel Wi-Fi) block that, and then
the picture needs a helper. Cloudflare offers one with a free allowance:

1. Cloudflare dashboard > Realtime > TURN Server > Create. Copy the key ID and the API token it shows.
2. Give them to your relay: in the dashboard open your Worker > Settings > Variables and Secrets, add `TURN_KEY_ID` and
   `TURN_KEY_API_TOKEN` as secrets (or fill them in on the Deploy page).

Without this the relay still works, but some phones may not manage to send their picture.

## Instead of the button: deploy by hand

You need Node.js and a free Cloudflare account. In this folder:

1. `npm install`
2. `npx wrangler login` (a browser window opens)
3. `npm run deploy` (builds the phone page into `public/`, then runs `wrangler deploy`)
4. Optional TURN secrets: `npx wrangler secret put TURN_KEY_ID` and `npx wrangler secret put TURN_KEY_API_TOKEN`.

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
- TURN: 1,000 GB per month free, which is a lot of hours of phone video for the few phones that need it.
- A room holds up to 60 phones (48 screens in a Screen Wall room) and is forgotten 15 minutes after the operator leaves.

If you go over, the relay stops answering until the next day; nothing is charged on the free plan.

## Try it on your computer without Cloudflare

`npm run dev` in the main project already includes a stand-in relay with the same address layout, so you can test without deploying.
