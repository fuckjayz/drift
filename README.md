# Drifty

Live voice rooms with strangers. No profiles. Runs on Cloudflare Workers.

## Put it online

1. In the Cloudflare dashboard open **Workers & Pages**, choose **Create application**, then **Import a repository**, and pick this one.
2. Keep the name `drift` (it must match `name` in `wrangler.jsonc`). The site is called Drifty, but renaming the Worker would change its address. Leave the build command empty. The deploy command is `npx wrangler deploy`.
3. Choose **Save and Deploy**. Your address ends in `workers.dev`.
4. Open the Worker's **Settings**, then **Variables and Secrets**. Add a **Secret** called `ADMIN_KEY` with a long random password. Without it, `/admin` stays locked.
5. Open the site on two phones. Start a room on one and join it on the other.

After that, every push to `main` updates the site. An update restarts the server and closes every live room, so push when it's quiet.

## Run it on a computer

Needs Node 22 or newer.

    npm install
    cp .dev.vars.example .dev.vars
    npm run dev

`npm test` runs the tests. GitHub runs them on every push too.

## What's where

| Path | What it is |
|---|---|
| `public/` | The website: pages, styles, browser code |
| `src/worker.js` | The Cloudflare side: pages, link previews, connections |
| `src/hub.js` | Rooms, voice, bans and reports |
| `test/` | Tests, with a small stand-in for Cloudflare |
| `wrangler.jsonc` | Cloudflare settings |

## Settings

Change these under `vars` in `wrangler.jsonc`.

| Name | What it does | Default |
|---|---|---|
| NIGHTLY_TZ | Time zone of the nightly question | Asia/Dubai |
| NIGHTLY_HOUR | Hour it opens, for one hour | 22 |
| ROOM_SECS | How long a room lasts, in seconds | 1200 |

## Limits

- One Durable Object runs every room, so there is a ceiling on how many people can be on at once. It hasn't been measured on Cloudflare. A much bigger site would need one object per room.
- Each person talking sends 25 messages a second, and Cloudflare counts 20 of those as one request. If you pass the free plan's daily limit, live rooms stop until 00:00 UTC. Move to the paid plan before a public launch.
- Live rooms are in memory, so a restart closes them. Bans and reports are saved.
- A room holds 150 people with 12 mics. Anyone can join and talk without asking. If all 12 are taken, the person who has been muted longest gives theirs up.
- The host can remove people or end the room, but can't mute anyone. When the host leaves, the room ends.
- A ban follows the browser. Someone determined can still get back in, so have a person on `/admin` whenever the site is busy.
- The age check is a button, not proof.
- Get legal advice on internet calling, online speech and privacy rules where you launch.
