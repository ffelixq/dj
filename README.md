# DJ app

Helps a DJ choose the next song, the best cut and the transition for the event in front of them. It can also run the whole set.

## Run it

You need Node 20 or later. From this folder:

    JAMENDO_CLIENT_ID=your-id npm start

Open http://localhost:4173. Run the tests with `npm test`.

- `JAMENDO_CLIENT_ID` turns on song search. It never reaches the browser.
- `YOUTUBE_KEY` turns on YouTube search and playlist import inside the app. It is a free YouTube Data API v3 key and never reaches the browser. Without it, songs are added by link.
- `APP_PASSCODE` locks the app. The browser asks for it, with any username. The online version refuses to open without one.
- `MUSIC_SOURCES` lists the music platforms to use, separated by commas: `jamendo`, `openverse`, `wikimedia`, `ccmixter`. Without it, only verified ones are used, which today is `jamendo`.
- `APP_CONTACT` is a web address or email sent to the platforms so they can reach you. Wikimedia asks for one. Set it before switching on `wikimedia` or `openverse`.

- `ACCOUNTS=on` turns on accounts for many people, with passkeys and an Account screen. Without it the app is personal: whoever has the passcode shares one library, and nobody signs in.
- `ACCOUNTS_DB` is the file for the synced library when you run the app on a computer. Without it, `accounts.local.sqlite` in this folder is used. It needs Node 22.5 or later.
- `FILES_DIR` is the folder for your own sound files when you run the app on a computer. Without it, `files.local` in this folder is used. Online, they need a Cloudflare R2 bucket bound as `FILES`, and stay in the browser without one.
- `APP_ORIGIN` (optional) is the full address of the app, such as `https://example.com`. Passkeys belong to one address, so set it once there is a final one.

## How it goes live

Cloudflare rebuilds the app after every merge to `main`, using `wrangler.jsonc`. It runs the tests first. The settings above are kept in Cloudflare, never in this repository.

## Where things are

| File | Job |
| --- | --- |
| `worker.mjs` | The server: passcode, song search and song sound. `server.mjs` runs it on a computer |
| `library/` | `sources.mjs` connects to music platforms, `api.mjs` answers searches and sends sound |
| `accounts.mjs`, `passkey.mjs` | The synced library, and optional accounts with passkeys and sessions. Needs a Cloudflare D1 database bound as `DB`, set up with `migrations/`. `local-db.mjs` stands in for it on a computer |
| `files.mjs` | The owner's own sound files online. All files together stop at 2 GB (`MOST` in the file), well inside Cloudflare's free 10 GB. `local-files.mjs` stands in for R2 on a computer |
| `public/js/online.js`, `sync.js` | The personal app: the same library, settings and sound files on every device |
| `public/js/account.js`, `screen-account.js` | The Account screen, only used with `ACCOUNTS=on` |
| `public/js/analyse.js` | Finds the beat, bars, parts, key and energy |
| `public/js/choose.js` | Ranks the next songs, cuts and transitions |
| `public/js/mixer.js`, `stretch.js` | The two decks, transitions and speed matching |
| `public/js/outputs.js`, `screen-outputs.js` | Two outputs: speakers for everyone and headphones for the DJ, as two devices or through a DJ split cable |
| `library/youtube.mjs`, `facts.mjs` | YouTube names, search and playlists, and the speed, key, energy, genre and year of a song from MusicBrainz and ReccoBeats |
| `public/js/yt-songs.js`, `yt-library.js` | The saved YouTube songs and their list on the Music screen. YouTube is the main source, and own files with Jamendo are the other one |
| `public/js/yt-pick.js` | Ranks the next YouTube song and orders a whole set, from the looked-up values and what the DJ filled in |
| `public/js/youtube.js`, `yt-decks.js`, `screen-youtube.js`, `yt-board.js` | Two official YouTube players as decks, the Mix screen around them and their board. Only the documented player controls are used, so the sound is never changed or saved |
| `public/js/why.js`, `tour.js` | Plain sentences about the next song, and the first-time walkthrough |
| `public/js/set.js` | Runs a set from start to finish |
| `public/js/stems.js`, `stem-work.js`, `stem-math.js` | Splits singing from the rest of a song, on the device |
| `public/voices/` | The model and engine for that, 52 MB, loaded only on request. Sources and licences are in `NOTICE.txt` |
| `public/js/screen-board.js`, `board-engine.js`, `board-deck.js` | The DJ board: its screen and keys, taking the set over and giving it back, and the sound of its two decks |
| `public/js/recorder.js`, `screen-record.js` | Records the set, with its song list and credits |
| `public/js/collection.js`, `store.js` | The library saved in the browser |
| `public/js/copies.js`, `playlists.js`, `tags.js` | Copies of the same song, playlists, and facts stored inside files |
| `public/js/crowd.js` | What the crowd buttons do to the next songs, and past sets |
| `public/js/lessons.js`, `exercises.js`, `practice.js`, `lesson-*.js` | The Learn screen |
| `public/js/event-plan.js` | The drawing and the sentence on the Event screen |
| `public/js/screen-*.js`, `state.js`, `ui.js` | The screens |

## Music platforms

YouTube is the main source and has its own screens. The platforms below belong to the other source, own files and Jamendo, where the app can work on the sound itself.

Every song shows its artist, licence and a link to its page. Songs whose licence forbids changes are never offered. The server only loads sound from the hosts listed for each platform in `library/sources.mjs`.

| Platform | State | Notes |
| --- | --- | --- |
| Jamendo | On, works | The free connection is for non-commercial use |
| Openverse | Built, off, never tested against the real service | Without an account it allows 20 results a search and has request limits. Apps must say they are made with Openverse but not endorsed by it, and the app does. Most of its music is from Jamendo |
| Wikimedia Commons | Built, off, never tested against the real service | All its files allow changes and commercial use. Automated clients must identify themselves, so set `APP_CONTACT` |
| ccMixter | Built, off, probably cannot play yet | Its search is open, but its sound files are reported to refuse requests that do not come from its own pages. The app does not pretend to be ccMixter, so ask ccMixter for permission first |

Left out on purpose:

- **Internet Archive**: its terms give access for scholarship and research only, and its help pages say most items are for non-commercial use.
- **Audius**: its Open Music License does not give the right to change songs, and its sound comes from many independent servers, so there is no fixed list of safe hosts.
- **Free Music Archive**: we found no public API to use.
- **Freesound**: it holds short sounds rather than full songs.

To switch a platform on: start the app with it in `MUSIC_SOURCES`, search, add a song and play it. If that works, add it to `VERIFIED` in `library/sources.mjs` or keep it in the setting.
