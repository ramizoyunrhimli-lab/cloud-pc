# NEXUS

NEXUS is an Azerbaijani-language web hub served by a Cloudflare Worker. The live application is in `public/index.html`; API routes and server logic are in `src/index.js`.

## Features

- AI Studio with general, study, writing, coding, and idea modes
- Text chat through Cloudflare Workers AI
- Image analysis through Qwen Vision (JPG, PNG, WEBP; limited upload size)
- Game Zone: reaction test, memory game, quiz, number guessing, and Duktur Böcəyi
- Duktur Böcəyi supports quick guest play with a player name; account registration/login is in “Mənim məkanım”
- Global TOP 100 leaderboard stored in Cloudflare D1
- Meme Radar with local meme tools and a public Reddit trend feed
- Calculator, discount calculator, unit conversion, text tools, and focus timer
- Weather via Open-Meteo
- AZN reference rates from the Central Bank of Azerbaijan
- Responsive desktop and mobile layout

## Architecture

- Static assets: `public/`
- Worker entry point: `src/index.js`
- Worker configuration: `wrangler.toml`
- D1 schema: `migrations/0001_game_accounts.sql`
- D1 binding: `DB` → `ramizverse-game`
- Workers AI binding: `AI`

The root-level `index.html` redirects GitHub Pages visitors to the current Cloudflare Worker site. The current Worker serves the `public/` directory.

## AI models and usage

- Text primary: `@cf/zai-org/glm-4.7-flash`
- Text fallback: `@cf/openai/gpt-oss-120b`
- Image analysis: `@cf/qwen/qwen3.8-27b`

Workers AI currently includes a daily free allocation. Usage beyond the free allocation may require a paid Workers plan; check Cloudflare's current AI usage dashboard before increasing traffic. The app must not promise unlimited free AI usage.

## Game accounts and leaderboard

Game usernames are 3–16 ASCII letters, numbers, or underscores. Passwords are stored as PBKDF2-SHA-256 hashes with per-user salts. Session tokens are stored hashed in D1 and sent to the browser in an HttpOnly, Secure, SameSite cookie.

The game API applies per-IP rate limits and requires a server-recorded round start before accepting a result. The result is still reported by the browser, so the current leaderboard is protected against basic abuse but is not a fully cheat-proof competitive ranking system. Strong anti-cheat would require server-side hit verification and additional round state.

## Deploy

From the repository root:

```sh
npx wrangler deploy
```

The Worker needs the `AI` binding and the `DB` D1 binding declared in `wrangler.toml`. Apply the migrations in order to the configured D1 database. For an existing database, apply `migrations/0002_guest_players.sql` once to add guest-player fields before deploying the new Worker.

GitHub Actions runs JavaScript syntax checks for the Worker and the browser application on pushes to `main` and pull requests.

## Privacy and limitations

- AI chat messages and uploaded images are sent to Cloudflare Workers AI for inference.
- Game usernames, password hashes, scores, and hashed session tokens are stored in D1.
- The in-memory rate limits are best-effort per Worker isolate, not a globally coordinated abuse-prevention system.
- Do not enter real-world passwords, payment details, or other sensitive personal information into the app.


## Security baseline

The Worker adds security response headers (HSTS, nosniff, frame denial, a strict referrer policy, and a restrictive permissions policy). Existing API origin checks and rate limits remain enabled. Cloudflare WAF/DDoS controls should also be reviewed in the dashboard; application headers do not replace edge protection. Never commit API keys, admin tokens, or other secrets to this repository.
