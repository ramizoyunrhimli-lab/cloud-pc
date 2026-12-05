# RAMIZ AI

RAMIZ AI is a Firebase-backed AI tools directory and chat website deployed on Cloudflare Workers.

## Included

- Email/password and Google sign-in
- Private user profiles and per-user conversation history in Firestore
- Cloudflare Workers AI chat endpoint; Firebase ID tokens are cryptographically verified by the Worker
- Admin-only tool creation/deletion and admin visibility
- Public AI tools directory

## Cloudflare deployment

The Worker configuration is in `wrangler.toml`. It serves static assets from `public/`, routes `/api/*` through `src/index.js`, and declares the Workers AI binding named `AI`.

The GitHub-connected Cloudflare deployment should use:
- Build command: none
- Deploy command: `npx wrangler deploy`
- Root directory: repository root

Workers AI model: `@cf/google/gemma-4-26b-a4b-it`.

## Firebase setup

Project ID: `ramiz-ai`.

Enable Email/Password and Google providers in Firebase Authentication. Paste `firestore.rules` into Firebase Console → Firestore Database → Rules and publish.

Keep the existing admin document at `admins/{your-auth-uid}` with Boolean field `enabled: true`. Clients cannot create, list, update, or delete admin documents.

## Important

The Firebase browser configuration is public client configuration, not a service-account secret. Never commit private API keys, service-account JSON, or Cloudflare API tokens.

The Worker has a basic per-isolate rate limit. For a large public launch, add a durable global rate limiter and abuse monitoring. Workers AI usage may be subject to account limits or charges; check the current Cloudflare plan before public promotion.
