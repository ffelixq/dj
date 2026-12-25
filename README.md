# DJ app

Helps a DJ choose the next song, the best cut and the transition for the event in front of them. It can also run the whole set.

## Run it

You need Node 20 or later. From this folder:

    JAMENDO_CLIENT_ID=your-id npm start

Open http://localhost:4173. Run the tests with `npm test`.

- `JAMENDO_CLIENT_ID` turns on song search. It never reaches the browser.
- `APP_PASSCODE` locks the app. The browser asks for it, with any username. The online version refuses to open without one.

## How it goes live

Cloudflare rebuilds the app after every merge to `main`, using `wrangler.jsonc`. It runs the tests first. Both settings above are kept in Cloudflare as secrets, never in this repository.

## Where things are

| File | Job |
| --- | --- |
| `worker.mjs` | The server: passcode, song search and song sound. `server.mjs` runs it on a computer |
| `library/` | Connections to music platforms |
| `public/js/analyse.js` | Finds the beat, bars, parts, key and energy |
| `public/js/choose.js` | Ranks the next songs, cuts and transitions |
| `public/js/mixer.js`, `stretch.js` | The two decks, transitions and speed matching |
| `public/js/set.js` | Runs a set from start to finish |
| `public/js/stems.js`, `stem-work.js`, `stem-math.js` | Splits singing from the rest of a song, on the device |
| `public/voices/` | The model and engine for that, 52 MB, loaded only on request. Sources and licences are in `NOTICE.txt` |
| `public/js/recorder.js`, `screen-record.js` | Records the set, with its song list and credits |
| `public/js/collection.js`, `store.js` | The library saved in the browser |
| `public/js/screen-*.js`, `state.js`, `ui.js` | The screens |

Jamendo's free connection is for non-commercial use. Every song shows its artist, licence and Jamendo link.
