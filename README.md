# RAMIZ HUB

RAMIZ HUB is an Azerbaijani daily-use portal. It is no longer an AI chatbot or AI tools directory.

## Features

- Live weather by city search or optional browser location
- Reference currency conversion using Frankfurter
- Focus timer
- Calculator, discount calculator, unit converter, and text tools
- Reaction test, memory matching game, and general-knowledge quiz
- Daily facts, small goals, and useful links
- Responsive dark interface; no account or sign-in required

## Data sources

- Weather: Open-Meteo Forecast and Geocoding APIs. Free non-commercial use; attribution is shown in the interface. See https://open-meteo.com/
- Exchange rates: Frankfurter API. These are reference rates, not bank buy/sell prices. See https://frankfurter.dev/

The portal does not ask visitors to create accounts. Text utilities work locally in the browser. Reaction best score is stored in local browser storage.

## Cloudflare deployment

The Worker serves static assets from `public/`. The only Worker route is `/api/health`; the old AI endpoint and AI binding have been removed. Deploy with:

```sh
npx wrangler deploy
```

## Privacy

No Firebase authentication, Firestore, AI chat, or user tracking is used by the new site. Weather and currency requests go to their respective public API providers when a visitor uses those features.
