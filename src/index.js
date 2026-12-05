const MODEL = "@cf/zai-org/glm-4.7-flash";
const RATE = new Map();
const SYSTEMS = {
  general: "Sən RAMIZVERSE daxilində çalışan faydalı, dürüst, təhlükəsiz və mehriban köməkçisən. İstifadəçinin dilində cavab ver. Azərbaycan dilində sadə və aydın yaz.",
  study: "Sən səbirli müəllimsən. Mövzuları yaşa uyğun, sadə dildə, addım-addım izah et. Şagirdin özü düşünməsinə kömək et.",
  writer: "Sən peşəkar redaktorsan. İstifadəçinin istədiyi üslubda aydın, təbii və səliqəli mətnlər hazırla.",
  code: "Sən proqramlaşdırma mentorusan. Kodları təhlükəsiz və sadə izah et. Yeni başlayan üçün addım-addım nümunələr ver.",
  ideas: "Sən yaradıcı ideya mentorusan. Real həyata uyğun, maraqlı və həyata keçirilə bilən layihə ideyaları təklif et."
};
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers }
  });
}
function rateLimit(ip) {
  const now = Date.now();
  const entry = RATE.get(ip) || { start: now, count: 0 };
  if (now - entry.start > 60_000) { entry.start = now; entry.count = 0; }
  entry.count++;
  RATE.set(ip, entry);
  if (RATE.size > 5000) {
    for (const [key, value] of RATE) if (now - value.start > 120_000) RATE.delete(key);
  }
  return entry.count <= 12;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") return json({ ok: true, service: "RAMIZVERSE", ai: Boolean(env.AI) });
    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") return json({ error: "Yalnız POST sorğusu qəbul edilir." }, 405, { allow: "POST" });
      const origin = request.headers.get("origin");
      if (origin) {
        try { if (new URL(origin).host !== url.host) return json({ error: "Sorğu mənbəyi qəbul edilmir." }, 403); }
        catch { return json({ error: "Yanlış sorğu mənbəyi." }, 403); }
      }
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      if (!rateLimit(ip)) return json({ error: "Çox tez-tez sorğu göndərilir. Bir dəqiqə sonra yoxla." }, 429);
      if (!env.AI) return json({ error: "AI xidməti Cloudflare panelində aktiv edilməyib. AI binding yoxlanmalıdır." }, 503);
      let body;
      try {
        const raw = await request.text();
        if (raw.length > 24_000) return json({ error: "Mesaj çox uzundur." }, 413);
        body = JSON.parse(raw);
      } catch { return json({ error: "Sorğu JSON formatında olmalıdır." }, 400); }
      const mode = typeof body.mode === "string" && SYSTEMS[body.mode] ? body.mode : "general";
      if (!Array.isArray(body.messages) || body.messages.length < 1) return json({ error: "Mesaj tapılmadı." }, 400);
      const messages = body.messages.slice(-12).map(m => ({
        role: m?.role === "assistant" ? "assistant" : "user",
        content: typeof m?.content === "string" ? m.content.slice(0, 4000) : ""
      })).filter(m => m.content.trim());
      if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "Son mesaj istifadəçidən olmalıdır." }, 400);
      try {
        const result = await env.AI.run(MODEL, {
          messages: [{ role: "system", content: SYSTEMS[mode] + " Şəxsi məlumat, şifrə və gizli açar istəmə. Təhlükəli və yaşa uyğun olmayan istəkləri təhlükəsiz şəkildə yönləndir." }, ...messages],
          max_tokens: 900,
          temperature: 0.65
        });
        const reply = result?.response || result?.result || result?.choices?.[0]?.message?.content || "";
        if (!reply) return json({ error: "Model boş cavab qaytardı. Bir az sonra yenidən yoxla." }, 502);
        return json({ reply: String(reply), model: "GLM-4.7 Flash" });
      } catch (error) {
        return json({ error: "AI hazırda cavab verə bilmir. Bir az sonra yenidən yoxla." }, 502);
      }
    }
    if (url.pathname === "/api/trends") {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
      const cacheKey = new Request(url.origin + "/api/trends?feed=reddit-hot-v1");
      try {
        const cached = await caches.default.match(cacheKey);
        if (cached) return cached;
      } catch {}
      const boards = ["memes", "dankmemes", "wholesomememes", "me_irl"];
      const results = await Promise.allSettled(boards.map(async board => {
        const response = await fetch("https://www.reddit.com/r/" + board + "/hot.json?limit=12&raw_json=1", {
          headers: { "accept": "application/json", "user-agent": "RAMIZVERSE-TrendRadar/1.0" },
          cf: { cacheTtl: 300, cacheEverything: true }
        });
        if (!response.ok) throw new Error("Reddit feed unavailable");
        const data = await response.json();
        return (data?.data?.children || []).map(item => item?.data).filter(post =>
          post && post.title && !post.over_18 && !post.stickied && !post.is_video && post.permalink
        ).map(post => ({
          id: String(post.id || post.permalink),
          title: String(post.title).slice(0, 180),
          subreddit: String(post.subreddit || board),
          score: Number(post.score || 0),
          comments: Number(post.num_comments || 0),
          created: Number(post.created_utc || 0),
          url: "https://www.reddit.com" + post.permalink,
          flair: String(post.link_flair_text || "")
        }));
      }));
      const posts = results.flatMap(r => r.status === "fulfilled" ? r.value : []);
      const unique = [...new Map(posts.map(p => [p.id, p])).values()]
        .sort((a, b) => b.score - a.score).slice(0, 36);
      const payload = json({
        updatedAt: new Date().toISOString(),
        source: "Reddit public hot feeds",
        live: unique.length > 0,
        posts: unique,
        unavailable: results.filter(r => r.status === "rejected").length
      }, unique.length ? 200 : 503, { "cache-control": "public, max-age=300" });
      try { await caches.default.put(cacheKey, payload.clone()); } catch {}
      return payload;
    }
    if (url.pathname === "/api/azn-rates") {
      if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
      const today = new Date();
      for (let offset = 0; offset < 7; offset++) {
        const date = new Date(today);
        date.setUTCDate(today.getUTCDate() - offset);
        const dateText = String(date.getUTCDate()).padStart(2, "0") + "." + String(date.getUTCMonth() + 1).padStart(2, "0") + "." + date.getUTCFullYear();
        try {
          const upstream = await fetch("https://cbar.az/currencies/" + dateText + ".xml", { headers: { accept: "application/xml,text/xml" }, cf: { cacheTtl: 1800, cacheEverything: true } });
          if (!upstream.ok) continue;
          const xml = await upstream.text(), rates = {};
          const pattern = /<Valute\b[^>]*Code="([A-Z]{3})"[^>]*>([\s\S]*?)<\/Valute>/g;
          let match;
          while ((match = pattern.exec(xml))) {
            const nominal = match[2].match(/<Nominal>([\s\S]*?)<\/Nominal>/), value = match[2].match(/<Value>([\s\S]*?)<\/Value>/);
            if (!nominal || !value) continue;
            const n = Number(nominal[1].trim().replace(",", ".")), v = Number(value[1].trim().replace(",", "."));
            if (n > 0 && v > 0) rates[match[1]] = v / n;
          }
          if (rates.USD) return json({ date: dateText, base: "AZN", rates }, 200, { "cache-control": "public, max-age=1800" });
        } catch {}
      }
      return json({ error: "Mərkəzi Bankın məzənnə məlumatı hazırda əlçatan deyil." }, 503);
    }
    return env.ASSETS.fetch(request);
  }
};