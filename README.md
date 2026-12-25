# DJ app

Search Jamendo or load your own files, then hear several cuts of the next song before choosing one.

Run it with Node 20 or later, from this folder:

    JAMENDO_CLIENT_ID=your-id npm start

Then open http://localhost:4173. Run the tests with `npm test`.

- `JAMENDO_CLIENT_ID` is required for Discover. It never reaches the browser.
- `APP_PASSCODE` is optional. When set, the browser asks for it (any username). Set it on any public host.
- `PORT` and `HOST` are optional.

Songs pass through the server while playing and are never saved. Jamendo's free API is for non-commercial use, and every song shows its artist, licence and Jamendo link.
