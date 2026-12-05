# RAMIZVERSE

A responsive Azerbaijani digital hub with AI Studio, games, useful tools, live weather, Central Bank currency data, discovery cards, and a local guest profile.

## AI

- Cloudflare Workers AI model: `@cf/zai-org/glm-4.7-flash`
- The model runs through the Worker binding; no browser-side API key is exposed.
- The free Workers AI allocation is subject to Cloudflare's daily limits.
- `/api/chat` validates requests, restricts message sizes, and applies a basic per-isolate rate limit.

## Features

- AI modes: general, study helper, writing, coding, and idea generation
- Reaction test, memory match, quiz, and number guessing
- Calculator, discount calculator, unit conversion, and text utilities
- Weather via Open-Meteo
- AZN reference rates via Central Bank of Azerbaijan XML
- Guest profile statistics stored in local browser storage
- Responsive layout for desktop and mobile

## Deploy

Run `npx wrangler deploy` from the project root. Ensure Workers AI is enabled for the Cloudflare account and the `AI` binding exists. The `wrangler.toml` file declares it.

## Privacy and limitations

No account or login is required. Guest statistics are stored locally in the browser. Chat requests are sent to Cloudflare Workers AI and are not saved by this app. Do not enter passwords, payment information, or other sensitive data. The in-memory rate limiter is a basic abuse guard, not a global production-grade limiter.
