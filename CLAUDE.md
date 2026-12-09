# hanns-landing

The public website for Hanns Technologies Ltd, served at https://hanns.ai.

## What this repo is

* A single static page: `index.html`, with all CSS and JavaScript inline. No build step, no framework, no dependencies to install.
* `CNAME` contains `hanns.ai`. It tells GitHub Pages which custom domain to serve. Do not edit or delete it.
* Hosting is GitHub Pages, published from the `main` branch root. DNS for hanns.ai is managed at GoDaddy and points at GitHub Pages.

## Deploying

Anything merged to `main` goes live on hanns.ai within a minute or two. There is no staging environment.

* Never commit or push directly to `main`. Work on a branch and open a pull request for Harry to review and merge.
* Keep each pull request to one coherent change, and describe what a visitor will see differently.

## Previewing locally

```
python3 -m http.server 8000
```

Then open http://localhost:8000. Check the page at desktop width and at a phone width (about 390px) before opening a pull request.

## The waitlist form

* The form posts the visitor's email to a Google Apps Script web app (`GOOGLE_SCRIPT_URL` in the script block), which appends it to a Google Sheet.
* The request uses `mode: 'no-cors'`, so the page cannot read the response. It shows the success message whenever the request does not throw. Bear this in mind when debugging: a success message is not proof the email was stored.
* Do not change the script URL or the payload fields (`email`, `timestamp`, `source`, `userAgent`) without Harry confirming the Apps Script side has been updated to match.
* When testing, do not submit real-looking addresses to the live endpoint. Use an obviously fake one such as `test+claude@hanns.ai` and tell Harry so he can remove the row.

## Design

Visual language as it stands in `index.html`:

* Typeface: Space Grotesk (Google Fonts), weights 300 to 700.
* Palette, defined as CSS variables on `:root`: chalk beige `#f3efea`, peat black `#2e2b28`, flint grey `#76706b`, bracken brown `#8c5f3e`, lichen green `#7d8b6f`, russet plum `#8b5147`, overcast blue `#a9b6c3`, bone white `#e8e5e1`. Use the variables, not raw hex values.
* Dark background, square corners (no border radius), restrained motion. Cutting-mat grid and pattern-piece corner marks as background texture.

Keep the page fast and self-contained: no trackers, no heavy libraries, and no new third-party scripts without asking.

## Copy

* Hanns is an industrial technology company building software-defined, vertically integrated apparel microfactories. It is not a fashion brand, a robotics demo or a SaaS tool, and copy should not read like one.
* The current page copy ("Made to order fashion, powered by robotics", consumer waitlist) dates from September 2025 and predates that positioning. Treat it as a placeholder to be replaced, not as a voice to extend.
* Do not invent claims, numbers, customer names, partners or timelines. If a fact is not in this repo or supplied by Harry, ask.
* British English. No em or en dashes: use a plain hyphen.
* Plain, concrete, confident. No hype words.

## Housekeeping

* If the repo moves to a different GitHub owner, check Settings > Pages afterwards and confirm the custom domain is still `hanns.ai` with HTTPS enforced.
* If hosting ever moves off GitHub Pages, update this file and remove `CNAME` only once the new host is live.
