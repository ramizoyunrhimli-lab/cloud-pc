const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const FIREBASE_PROJECT_ID = "ramiz-ai";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let cachedKeys = null;
let keysExpiresAt = 0;
const recentRequests = new Map();

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function getSigningKey(kid) {
  const now = Date.now();
  if (!cachedKeys || now > keysExpiresAt) {
    const response = await fetch(JWKS_URL, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("Firebase public keys are unavailable.");
    const data = await response.json();
    cachedKeys = data.keys || [];
    keysExpiresAt = now + 60 * 60 * 1000;
  }
  const jwk = cachedKeys.find(key => key.kid === kid && key.kty === "RSA");
  if (!jwk) {
    cachedKeys = null;
    throw new Error("Unknown token signing key.");
  }
  return crypto.subtle.importKey(
    "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
  );
}

async function verifyFirebaseToken(request) {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) throw new Error("Sign in to use RAMIZ AI.");
  const token = header.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid sign-in token.");

  const headerData = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  if (headerData.alg !== "RS256" || !headerData.kid) throw new Error("Invalid token algorithm.");

  const key = await getSigningKey(headerData.kid);
  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const valid = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" }, key, decodeBase64Url(parts[2]), signed
  );
  const now = Math.floor(Date.now() / 1000);
  if (!valid ||
      payload.iss !== "https://securetoken.google.com/" + FIREBASE_PROJECT_ID ||
      payload.aud !== FIREBASE_PROJECT_ID ||
      typeof payload.sub !== "string" || payload.sub.length === 0 ||
      payload.exp <= now || payload.iat > now + 60 ||
      payload.auth_time > now + 60) {
    throw new Error("Sign-in expired or could not be verified. Sign in again.");
  }
  return { uid: payload.sub, email: payload.email || "" };
}

function checkRateLimit(request, uid) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = uid + ":" + ip;
  const now = Date.now();
  const recent = (recentRequests.get(key) || []).filter(time => now - time < 60_000);
  if (recent.length >= 8) return false;
  recent.push(now);
  recentRequests.set(key, recent);
  return true;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "RAMIZ AI" });
    }

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      const origin = request.headers.get("origin");
      if (origin && new URL(origin).host !== url.host) return json({ error: "Origin not allowed." }, 403);

      let user;
      try {
        user = await verifyFirebaseToken(request);
      } catch (error) {
        return json({ error: error.message || "Authentication failed." }, 401);
      }

      if (!checkRateLimit(request, user.uid)) {
        return json({ error: "Çox tez-tez sorğu göndərirsən. Bir az gözlə." }, 429);
      }

      let body;
      try {
        const raw = await request.text();
        if (raw.length > 24_000) return json({ error: "Mesaj çox uzundur." }, 413);
        body = JSON.parse(raw);
      } catch {
        return json({ error: "Sorğu formatı düzgün deyil." }, 400);
      }

      if (!Array.isArray(body.messages) || body.messages.length === 0) {
        return json({ error: "Mesaj tapılmadı." }, 400);
      }

      let messages;
      try {
        messages = body.messages.slice(-12).map(message => {
          if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
            throw new Error("Mesaj formatı düzgün deyil.");
          }
          const content = message.content.trim();
          if (!content || content.length > 4000) throw new Error("Mesaj boşdur və ya çox uzundur.");
          return { role: message.role, content };
        });
      } catch (error) {
        return json({ error: error.message || "Mesaj formatı düzgün deyil." }, 400);
      }

      if (messages[messages.length - 1].role !== "user") {
        return json({ error: "Son mesaj istifadəçidən gəlməlidir." }, 400);
      }

      try {
        const result = await env.AI.run(MODEL, {
          messages: [
            {
              role: "system",
              content: "You are RAMIZ AI, a helpful, honest, safe multilingual assistant. Reply in the language the user uses, especially Azerbaijani or Turkish. Be clear and practical. Do not claim to have performed actions you did not perform. Keep responses age-appropriate and do not provide dangerous instructions."
            },
            ...messages
          ],
          max_tokens: 900,
          temperature: 0.65
        });

        const answer = result?.response || result?.choices?.[0]?.message?.content;
        if (typeof answer !== "string" || !answer.trim()) {
          return json({ error: "AI cavab qaytarmadı. Bir az sonra yenidən yoxla." }, 502);
        }
        return json({ answer: answer.trim(), model: MODEL });
      } catch (error) {
        return json({ error: "AI xidməti hazırda cavab verə bilmir. Cloudflare AI limitini və binding-i yoxla." }, 503);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
