# Crowd Cameras relay

A tiny server that lets audience phones and your app find each other. It only passes short text messages around; the video
goes straight from the phone to your app and never touches this server. It runs on Cloudflare's free plan.

## Put it online (once)

You need: a free Cloudflare account, and Node.js on your computer. Open a terminal in the project folder, then:

1. Build the phone page: `npx vite build --config vite.crowd.config.ts`
2. Go into the relay folder and install its tool: `cd crowd-relay` then `npm install`
3. Log in to Cloudflare (a browser window opens): `npx wrangler login`
4. Deploy: `npx wrangler deploy`

At the end it prints your relay address, something like `https://rsmps-crowd.<your-name>.workers.dev`. Test it by opening
that address followed by `/api/health` in a browser: you should see `{"ok":true,...}`.

Put the address into the app (the Crowd Cameras node asks for "Relay address"), or build the app with
`VITE_CROWD_RELAY=https://your-address` set.

To update later (after the code changed), repeat steps 1 and 4.

## Phones on mobile data (optional, recommended)

Most phones connect straight to your computer. Some networks (many mobile data connections, hotel Wi-Fi) block that, and then
the picture needs a helper. Cloudflare offers one with a free allowance:

1. Cloudflare dashboard > Realtime > TURN > create a TURN key. Copy the key ID and the API token it shows.
2. In the `crowd-relay` folder run `npx wrangler secret put TURN_KEY_ID` and paste the key ID.
3. Run `npx wrangler secret put TURN_KEY_API_TOKEN` and paste the token.

Without this the relay still works, but some phones may not manage to send their picture.

## Deploy automatically from GitHub (optional)

Add a repository secret named `CLOUDFLARE_API_TOKEN` (Cloudflare dashboard > My Profile > API Tokens > "Edit Cloudflare
Workers" template). The workflow in `.github/workflows/crowd-relay.yml` then deploys on every push to main that changes the relay
or the phone page. Without the secret it does nothing. You can also run it by hand from the Actions tab.

Also add `CLOUDFLARE_ACCOUNT_ID` (shown on the right of the Workers overview page) and, for phones on mobile networks, `TURN_KEY_ID`
and `TURN_KEY_API_TOKEN`: the workflow hands them to the Worker. Once it is deployed, set the repository variable `CROWD_RELAY_URL`
to the Worker's address (`https://rsmps-crowd.<your-subdomain>.workers.dev`): the hosted app and the desktop builds then use this
relay by themselves.

## Free plan limits (as of writing, check Cloudflare's pages for current numbers)

- Workers: 100,000 requests per day. A phone joining costs one page load plus one connection, so thousands of phones a day are fine.
- Durable Objects: 100,000 requests and 13,000 GB-seconds per day. Idle rooms sleep and cost nothing.
- Message passing is cheap: incoming WebSocket messages count 1 request per 20 messages.
- TURN: 1,000 GB per month free, which is a lot of hours of phone video for the few phones that need it.
- A room holds up to 60 phones and is forgotten 15 minutes after the operator leaves.

If you go over, the relay stops answering until the next day; nothing is charged on the free plan.

## Try it on your computer without Cloudflare

`npm run dev` in the main project already includes a stand-in relay with the same address layout, so you can test without deploying.
