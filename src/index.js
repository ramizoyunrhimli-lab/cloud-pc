const CBA = "https://cbar.az/currencies/";

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=1800", ...extra }
  });
}

function formatDate(date) {
  return String(date.getUTCDate()).padStart(2, "0") + "." +
    String(date.getUTCMonth() + 1).padStart(2, "0") + "." +
    date.getUTCFullYear();
}

function parseRates(xml) {
  const rates = {};
  const pattern = /<Valute\b[^>]*Code="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Valute>/g;
  let match;
  while ((match = pattern.exec(xml))) {
    const nominal = match[2].match(/<Nominal>([\s\S]*?)<\/Nominal>/);
    const value = match[2].match(/<Value>([\s\S]*?)<\/Value>/);
    if (!nominal || !value) continue;
    const n = Number(nominal[1].trim().replace(",", "."));
    const v = Number(value[1].trim().replace(",", "."));
    if (n > 0 && v > 0) rates[match[1]] = v / n;
  }
  return rates;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "RAMIZ HUB" }, 200, { "cache-control": "no-store" });
    }
    if (url.pathname === "/api/azn-rates") {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
      const today = new Date();
      for (let offset = 0; offset < 7; offset++) {
        const date = new Date(today);
        date.setUTCDate(today.getUTCDate() - offset);
        const dateText = formatDate(date);
        try {
          const upstream = await fetch(CBA + dateText + ".xml", {
            headers: { "accept": "application/xml,text/xml" },
            cf: { cacheTtl: 1800, cacheEverything: true }
          });
          if (!upstream.ok) continue;
          const xml = await upstream.text();
          const rates = parseRates(xml);
          if (rates.USD) return json({ date: dateText, base: "AZN", rates });
        } catch (error) {
          // Try the previous publication date.
        }
      }
      return json({ error: "Mərkəzi Bankın məzənnə məlumatı hazırda əlçatan deyil." }, 503, { "cache-control": "no-store" });
    }
    return env.ASSETS.fetch(request);
  }
};