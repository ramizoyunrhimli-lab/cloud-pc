# RAMIZ HUB

RAMIZ HUB is an Azerbaijani daily-use portal. It is no longer an AI chatbot or AI tools directory.

## Features

- Live weather by city search or optional browser location
- Azerbaijani manat exchange converter using official Central Bank of Azerbaijan XML rates, with a Frankfurter fallback
- Focus timer
- Calculator, discount calculator, unit converter, and text tools
- Reaction test, memory matching game, and general-knowledge quiz
- Daily facts, small goals, and useful links
- Responsive dark interface; no account or sign-in required

## Data sources

- Weather: Open-Meteo Forecast and Geocoding APIs. Free non-commercial use; attribution is shown in the interface. See https://open-meteo.com/
- AZN exchange rates: Central Bank of Azerbaijan official currency XML feed, served through the Worker endpoint. See https://www.cbar.az/currency/rates
- Fallback exchange rates: Frankfurter API. These are reference rates, not bank buy/sell prices. See https://frankfurter.dev/

## Cloudflare deployment

The Worker serves static assets from `public/` and exposes `/api/health` and `/api/azn-rates`. The old AI endpoint and AI binding have been removed. Deploy with:

```sh
npx wrangler deploy
```

## Privacy

No Firebase authentication, Firestore, AI chat, or user tracking is used by the new site. Text utilities work locally in the browser. Weather and currency requests go to their respective public API providers when a visitor uses those features.
