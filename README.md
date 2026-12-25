# DJ app

Helps a DJ choose the next song, the best cut and the transition for the event in front of them. It can also run the whole set.

## Run it

You need Node 20 or later. From this folder:

    JAMENDO_CLIENT_ID=your-id npm start

Open http://localhost:4173. Run the tests with `npm test`.

- `JAMENDO_CLIENT_ID` turns on song search. It never reaches the browser.
- `APP_PASSCODE` locks the app. The browser asks for it, with any username. The online version refuses to open without one.

- `ACCOUNTS_DB` is the file for accounts when you run the app on a computer. Without it, `accounts.local.sqlite` in this folder is used. Accounts need Node 22.5 or later, and stay off without it.
- `APP_ORIGIN` (optional) is the full address of the app, such as `https://example.com`. Passkeys belong to one address, so set it once there is a final one.

## How it goes live

Cloudflare rebuilds the app after every merge to `main`, using `wrangler.jsonc`. It runs the tests first. Both settings above are kept in Cloudflare as secrets, never in this repository.

## Where things are

| File | Job |
| --- | --- |
| `worker.mjs` | The server: passcode, song search and song sound. `server.mjs` runs it on a computer |
| `accounts.mjs`, `passkey.mjs` | Optional accounts: passkeys, sessions and sync. Needs a Cloudflare D1 database bound as `DB`, set up with `migrations/`. `local-db.mjs` stands in for it on a computer |
| `public/js/account.js`, `sync.js`, `screen-account.js` | The Account screen and copying the library between devices. Sound files are never sent |
| `library/` | Connections to music platforms |
| `public/js/analyse.js` | Finds the beat, bars, parts, key and energy |
| `public/js/choose.js` | Ranks the next songs, cuts and transitions |
| `public/js/mixer.js`, `stretch.js` | The two decks, transitions and speed matching |
| `public/js/set.js` | Runs a set from start to finish |
| `public/js/collection.js`, `store.js` | The library saved in the browser |
| `public/js/screen-*.js`, `state.js`, `ui.js` | The screens |

Jamendo's free connection is for non-commercial use. Every song shows its artist, licence and Jamendo link.
