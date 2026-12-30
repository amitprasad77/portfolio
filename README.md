# amitprasad77/portfolio

My personal portfolio site — a static, no-build recreation of the animated layout I liked, filled with my own work: experience, toolkit, open-source repos and projects, plus an achievements section.

Live site: <https://amitprasad.netlify.app/> (deployed on Netlify, auto-deploys from `main`).

## Stack

Plain HTML, CSS and vanilla JavaScript. No framework, no bundler, no build step.

## Run locally

The site is fully static, so either works:

```bash
# any static file server from the repo root
node server.js 4173      # → http://127.0.0.1:4173
```

or just open `index.html` in a browser.

## Deploy

### Netlify (current)

The repo is connected to Netlify. Every push to `main` redeploys.

- Build command: none
- Publish directory: `.` (repo root)

Both are set in [`netlify.toml`](netlify.toml), which also adds immutable caching for `/css`, `/js` and `/fonts`.

To deploy a one-off copy instead, run `git archive --format=zip --output=site.zip HEAD` and drag `site.zip` onto [app.netlify.com/drop](https://app.netlify.com/drop).

### Other static hosts

Upload the repo root as-is (GitHub Pages, Cloudflare Pages, Vercel static, S3). No environment variables or secrets are required.

## Structure

```
index.html          all page sections and content
css/                styles (original layout CSS + css/overrides.css for replica glue)
js/app.js           hero name animation, target cursor, scroll reveals, timeline,
                    toolkit globe, ribbons, section nav, dialogs
fonts/              self-hosted web fonts
assets/             images, icons, portraits (assets/me/ holds my own photos)
media/              image sequences used by the showcase frames
server.js           tiny static server for local preview
netlify.toml        Netlify build + cache headers
```

## Notes

- Content lives directly in `index.html`; there is no CMS or data file.
- The custom cursor and scroll reveals are motion-only: the site respects `prefers-reduced-motion` and shows all content when JavaScript is disabled.
- All assets are served from this repo; nothing is hotlinked.
