const PRIMARY_MODEL = "@cf/zai-org/glm-4.7-flash";
const VISION_MODEL = "@cf/qwen/qwen3.8-27b";
const RATE = new Map();
const GAME_RATE = new Map();
const SYSTEMS = {
  general: "Sən NEXUS daxilində çalışan faydalı, dürüst, təhlükəsiz və mehriban köməkçisən. İstifadəçinin dilində cavab ver. Azərbaycan dilində sadə və aydın yaz.",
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
function gameRateLimit(ip, bucket) {
  const now = Date.now(), key = bucket + ":" + ip;
  const limits = { auth: 10, play: 8, read: 90 };
  const entry = GAME_RATE.get(key) || { start: now, count: 0 };
  if (now - entry.start > 60_000) { entry.start = now; entry.count = 0; }
  entry.count++;
  GAME_RATE.set(key, entry);
  if (GAME_RATE.size > 5000) {
    for (const [k, value] of GAME_RATE) if (now - value.start > 120_000) GAME_RATE.delete(k);
  }
  return entry.count <= (limits[bucket] || 30);
}

function cookieValue(request, name) {
  const raw = request.headers.get("cookie") || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  try { return part ? decodeURIComponent(part.slice(name.length + 1)) : ""; } catch { return ""; }
}
function b64url(bytes) {
  let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function hashText(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:180000,hash:"SHA-256"},key,256);
  return [...new Uint8Array(bits)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function sameOrigin(request, url) {
  const origin=request.headers.get("origin");
  if(!origin)return true;
  try{return new URL(origin).host===url.host}catch{return false}
}
async function gameUser(request, env) {
  if(!env.DB)return null;
  const token=cookieValue(request,"rv_game_session");
  if(!token || token.length>160)return null;
  const tokenHash=await hashText(token);
  return await env.DB.prepare("SELECT u.id,u.username,COALESCE(u.display_name,u.username) AS display_name,u.is_guest,u.score,u.created_at,s.id AS session_id FROM game_sessions s JOIN game_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(tokenHash,Date.now()).first();
}
async function gameApi(request, env, url) {
  if(!sameOrigin(request,url))return json({error:"Sorğu mənbəyi qəbul edilmir."},403);
  if(!env.DB)return json({error:"Qlobal hesab sistemi hələ qoşulmayıb. Cloudflare-də DB D1 binding lazımdır."},503);
  const path=url.pathname, method=request.method;
  const ip=request.headers.get("cf-connecting-ip") || "unknown";
  const bucket=(path.endsWith("/register") || path.endsWith("/login") || path.endsWith("/guest")) ? "auth" : ((path.endsWith("/start") || path.endsWith("/score")) ? "play" : "read");
  if(!gameRateLimit(ip,bucket))return json({error:"Çox sorğu göndərildi. Bir az gözlə və yenidən yoxla."},429,{"retry-after":"60"});
  if(path==="/api/game/leaderboard" && method==="GET"){
    const rows=await env.DB.prepare("SELECT COALESCE(display_name,username) AS username,is_guest,score FROM game_users WHERE score>0 ORDER BY score DESC,created_at ASC,id ASC LIMIT 100").all();
    const me=await gameUser(request,env);
    let rank=null;
    if(me){const row=await env.DB.prepare("SELECT COUNT(*) AS n FROM game_users WHERE score>? OR (score=? AND (created_at<? OR (created_at=? AND id<?)))").bind(me.score,me.score,me.created_at,me.created_at,me.id).first();rank=Number(row?.n||0)+1;}
    return json({top:rows.results||[],me:me?{username:me.display_name,score:me.score,rank,is_guest:Boolean(me.is_guest)}:null});
  }
  if(path==="/api/game/guest" && method==="POST"){
    let body;try{const raw=await request.text();if(raw.length>500)return json({error:"Sorğu çox uzundur."},413);body=JSON.parse(raw)}catch{return json({error:"Yanlış oyunçu adı."},400)}
    const displayName=String(body.username||"").trim();
    if(!/^[A-Za-z0-9_]{3,16}$/.test(displayName))return json({error:"Oyunçu adı 3–16 simvol olmalı, yalnız hərf, rəqəm və _ istifadə etməlidir."},400);
    const id=crypto.randomUUID(),internalName="guest_"+id.replace(/-/g,"");
    const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
    const passHash=await hashText(b64url(crypto.getRandomValues(new Uint8Array(32))));
    const now=Date.now();
    await env.DB.prepare("INSERT INTO game_users(id,username,password_hash,salt,score,created_at,display_name,is_guest) VALUES(?,?,?,?,0,?,?,1)").bind(id,internalName,passHash,salt,now,displayName).run();
    const token=b64url(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await hashText(token),expires=now+30*24*60*60*1000;
    await env.DB.prepare("DELETE FROM game_sessions WHERE expires_at<=?").bind(now).run();
    await env.DB.prepare("INSERT INTO game_sessions(id,user_id,token_hash,expires_at,last_score_at) VALUES(?,?,?,?,0)").bind(crypto.randomUUID(),id,tokenHash,expires).run();
    return json({ok:true,user:{username:displayName,score:0,is_guest:true}},200,{"set-cookie":"rv_game_session="+encodeURIComponent(token)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"});
  }
  if(path==="/api/game/register" && method==="POST" || path==="/api/game/login" && method==="POST"){
    let body;try{const raw=await request.text();if(raw.length>1000)return json({error:"Sorğu çox uzundur."},413);body=JSON.parse(raw)}catch{return json({error:"Yanlış məlumat."},400)}
    const username=String(body.username||"").trim();
    const password=String(body.password||"");
    if(!/^[A-Za-z0-9_]{3,16}$/.test(username))return json({error:"Oyun adı 3–16 simvol olmalı, yalnız hərf, rəqəm və _ istifadə etməlidir."},400);
    if(password.length<10||password.length>128)return json({error:"Şifrə 10–128 simvol olmalıdır."},400);
    let user;
    if(path.endsWith("register")){
      const salt=b64url(crypto.getRandomValues(new Uint8Array(16)));
      const passHash=await passwordHash(password,salt);
      try{const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO game_users(id,username,password_hash,salt,score,created_at,display_name,is_guest) VALUES(?,?,?,?,0,?,NULL,0)").bind(id,username,passHash,salt,Date.now()).run();user={id,username,score:0};}
      catch(error){const message=String(error?.message||error);if(/UNIQUE constraint failed:\s*game_users\.username/i.test(message))return json({error:"Bu oyun adı artıq istifadə olunur. Başqa ad seç."},409);console.error("NEXUS_REGISTER_INSERT_ERROR",error?.stack||error);return json({error:"Qeydiyyat zamanı server bazaya məlumat yaza bilmədi. Xəta jurnalı yoxlanmalıdır."},500)}
    }else{
      user=await env.DB.prepare("SELECT id,username,password_hash,salt,score FROM game_users WHERE username=? COLLATE NOCASE AND is_guest=0").bind(username).first();
      if(!user)return json({error:"Oyun adı və ya şifrə yanlışdır."},401);
      const attempt=await passwordHash(password,user.salt);
      if(attempt!==user.password_hash)return json({error:"Oyun adı və ya şifrə yanlışdır."},401);
    }
    const token=b64url(crypto.getRandomValues(new Uint8Array(32))), tokenHash=await hashText(token), expires=Date.now()+30*24*60*60*1000;
    await env.DB.prepare("DELETE FROM game_sessions WHERE expires_at<=?").bind(Date.now()).run();
    await env.DB.prepare("INSERT INTO game_sessions(id,user_id,token_hash,expires_at,last_score_at) VALUES(?,?,?,?,0)").bind(crypto.randomUUID(),user.id,tokenHash,expires).run();
    return json({ok:true,user:{username:user.username,score:Number(user.score||0),is_guest:false},rank:null},200,{"set-cookie":"rv_game_session="+encodeURIComponent(token)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"});
  }
  if(path==="/api/game/me" && method==="GET"){
    const user=await gameUser(request,env);
    if(!user)return json({user:null});
    const row=await env.DB.prepare("SELECT COUNT(*) AS n FROM game_users WHERE score>? OR (score=? AND (created_at<? OR (created_at=? AND id<?)))").bind(user.score,user.score,user.created_at,user.created_at,user.id).first();
    return json({user:{username:user.display_name,score:user.score,rank:Number(row?.n||0)+1,is_guest:Boolean(user.is_guest)}});
  }
  if(path==="/api/game/start" && method==="POST"){
    const user=await gameUser(request,env);
    if(!user)return json({error:"Oyun başlatmaq üçün hesabına daxil ol."},401);
    const gate=await env.DB.prepare("SELECT last_score_at FROM game_sessions WHERE id=?").bind(user.session_id).first();
    if(!gate)return json({error:"Sessiya bitib. Yenidən daxil ol."},401);
    const now=Date.now();
    if(now-Number(gate.last_score_at||0)<25_000)return json({error:"Növbəti oyuna başlamazdan əvvəl 25 saniyə gözlə."},429);
    await env.DB.prepare("UPDATE game_sessions SET last_score_at=? WHERE id=?").bind(now,user.session_id).run();
    return json({ok:true,startedAt:now,duration:30_000});
  }
  if(path==="/api/game/logout" && method==="POST"){
    const token=cookieValue(request,"rv_game_session");if(token)await env.DB.prepare("DELETE FROM game_sessions WHERE token_hash=?").bind(await hashText(token)).run();
    return json({ok:true},200,{"set-cookie":"rv_game_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"});
  }
  if(path==="/api/game/score" && method==="POST"){
    const user=await gameUser(request,env);if(!user)return json({error:"Xal göndərmək üçün hesabına daxil ol."},401);
    let body;try{const raw=await request.text();if(raw.length>500) return json({error:"Sorğu çox uzundur."},413);body=JSON.parse(raw)}catch{return json({error:"Yanlış xal məlumatı."},400)}
    const score=Number(body.score);
    if(!Number.isInteger(score)||score<0||score>600||score%10!==0)return json({error:"Xal 0–600 aralığında, 10-un qatları ilə olmalıdır."},400);
    const now=Date.now();
    const gate=await env.DB.prepare("SELECT last_score_at FROM game_sessions WHERE id=?").bind(user.session_id).first();
    if(!gate)return json({error:"Sessiya bitib. Yenidən daxil ol."},401);
    const elapsed=now-Number(gate.last_score_at||0);
    if(elapsed<28_000)return json({error:"30 saniyəlik oyun hələ tamamlanmayıb."},409);
    if(elapsed>60_000)return json({error:"Oyun vaxtı keçib. Yeni raund başlat."},409);
    await env.DB.batch([
      env.DB.prepare("UPDATE game_users SET score=MAX(score,?),updated_at=? WHERE id=?").bind(score,now,user.id),
      env.DB.prepare("UPDATE game_sessions SET last_score_at=? WHERE id=?").bind(now,user.session_id)
    ]);
    const fresh=await env.DB.prepare("SELECT score FROM game_users WHERE id=?").bind(user.id).first();
    const rank=await env.DB.prepare("SELECT COUNT(*) AS n FROM game_users WHERE score>? OR (score=? AND (created_at<? OR (created_at=? AND id<?)))").bind(fresh.score,fresh.score,user.created_at,user.created_at,user.id).first();
    return json({ok:true,score:fresh.score,rank:Number(rank?.n||0)+1});
  }
  return json({error:"Method not allowed."},405);
}


function validIpAddress(value) {
  if (typeof value !== "string" || value.length > 45) return false;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return value.split(".").every(part => Number(part) >= 0 && Number(part) <= 255);
  return value.includes(":") && /^[0-9a-f:]+$/i.test(value);
}

async function securityAdminApi(request, env, url) {
  if (!env.ADMIN_TOKEN) return json({ error: "Admin təhlükəsizlik açarı hələ qurulmayıb." }, 503);
  if (request.headers.get("origin")) {
    try { if (new URL(request.headers.get("origin")).host !== url.host) return json({ error: "Sorğu mənbəyi qəbul edilmir." }, 403); }
    catch { return json({ error: "Yanlış sorğu mənbəyi." }, 403); }
  }
  if (request.headers.get("authorization") !== "Bearer " + env.ADMIN_TOKEN) return json({ error: "Admin açarı yanlışdır." }, 401);
  if (!env.DB) return json({ error: "D1 bazası qoşulmayıb." }, 503);
  try {
    if (url.pathname === "/api/admin/security" && request.method === "GET") {
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      await env.DB.prepare("DELETE FROM security_events WHERE created_at < ?").bind(cutoff).run();
      const [events, bans] = await Promise.all([
        env.DB.prepare("SELECT id,ip,user_id,username,method,path,status,country,created_at FROM security_events ORDER BY created_at DESC LIMIT 200").all(),
        env.DB.prepare("SELECT ip,reason,created_at,expires_at FROM blocked_ips WHERE expires_at > ? ORDER BY created_at DESC").bind(Date.now()).all()
      ]);
      return json({ events: events.results || [], bans: bans.results || [], retentionDays: 30 });
    }
    if (url.pathname === "/api/admin/ban" && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > 1500) return json({ error: "Sorğu çox uzundur." }, 413);
      let body; try { body = JSON.parse(raw); } catch { return json({ error: "Yanlış JSON." }, 400); }
      const ip = String(body.ip || "").trim(), minutes = Number(body.minutes || 60);
      const reason = String(body.reason || "Admin təhlükəsizlik bloklaması").trim().slice(0, 160);
      if (!validIpAddress(ip)) return json({ error: "Düzgün IPv4 və ya IPv6 ünvanı daxil et." }, 400);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 43200) return json({ error: "Ban müddəti 1–43200 dəqiqə olmalıdır." }, 400);
      const now = Date.now(), expires = now + minutes * 60000;
      await env.DB.prepare("INSERT INTO blocked_ips(ip,reason,created_at,expires_at) VALUES(?,?,?,?) ON CONFLICT(ip) DO UPDATE SET reason=excluded.reason,created_at=excluded.created_at,expires_at=excluded.expires_at").bind(ip, reason, now, expires).run();
      return json({ ok: true, ip, expiresAt: expires });
    }
    if (url.pathname === "/api/admin/ban" && request.method === "DELETE") {
      const ip = String(url.searchParams.get("ip") || "").trim();
      if (!validIpAddress(ip)) return json({ error: "Düzgün IP ünvanı daxil et." }, 400);
      await env.DB.prepare("DELETE FROM blocked_ips WHERE ip=?").bind(ip).run();
      return json({ ok: true, ip });
    }
    return json({ error: "Method not allowed." }, 405, { allow: "GET, POST, DELETE" });
  } catch (error) {
    console.error("NEXUS_SECURITY_ADMIN_ERROR", error?.stack || error);
    return json({ error: "Təhlükəsizlik bazası hazır deyil. D1 migration tətbiq olunmalıdır." }, 503);
  }
}

async function isSecurityIpBlocked(ip, env) {
  if (!env.DB || !validIpAddress(ip)) return false;
  try {
    const row = await env.DB.prepare("SELECT expires_at FROM blocked_ips WHERE ip=?").bind(ip).first();
    if (!row) return false;
    if (Number(row.expires_at) <= Date.now()) {
      await env.DB.prepare("DELETE FROM blocked_ips WHERE ip=?").bind(ip).run();
      return false;
    }
    return true;
  } catch { return false; }
}

async function logSecurityRequest(request, env, response) {
  if (!env.DB) return;
  const url = new URL(request.url);
  if (url.pathname !== "/" && !url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/api/admin/")) return;
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!validIpAddress(ip)) return;
  try {
    let user = null;
    if (url.pathname.startsWith("/api/game/") || url.pathname === "/") {
      try { user = await gameUser(request, env); } catch {}
    }
    await env.DB.prepare("INSERT INTO security_events(id,ip,user_id,username,method,path,status,country,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), ip, user?.id || null, user?.username || null, request.method, url.pathname.slice(0,180), response.status, request.cf?.country || null, Date.now()).run();
  } catch (error) {
    console.warn("NEXUS_SECURITY_LOG_ERROR", String(error?.message || error).slice(0,160));
  }
}

async function handleRequest(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/game/")) {
      try {
        return await gameApi(request, env, url);
      } catch (error) {
        console.error("NEXUS_GAME_API_ERROR", error?.stack || error);
        return json({ error: "Oyun serverində daxili xəta baş verdi. Bir az sonra yenidən yoxla." }, 500);
      }
    }
    if (url.pathname === "/api/health") {
      let database = false;
      try { if (env.DB) { await env.DB.prepare("SELECT 1 AS ok").first(); database = true; } } catch {}
      return json({ ok: true, service: "NEXUS", ai: Boolean(env.AI), database });
    }
    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") return json({ error: "Yalnız POST sorğusu qəbul edilir." }, 405, { allow: "POST" });
      const origin = request.headers.get("origin");
      if (origin) {
        try { if (new URL(origin).host !== url.host) return json({ error: "Sorğu mənbəyi qəbul edilmir." }, 403); }
        catch { return json({ error: "Yanlış sorğu mənbəyi." }, 403); }
      }
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      if (!rateLimit(ip)) return json({ error: "Çox tez-tez sorğu göndərilir. Bir dəqiqə sonra yoxla." }, 429);

      let body;
      try {
        const raw = await request.text();
        if (raw.length > 4_500_000) return json({ error: "Sorğu çox böyükdür. Daha kiçik şəkil seç (maksimum 3 MB)." }, 413);
        body = JSON.parse(raw);
      } catch { return json({ error: "Sorğu JSON formatında oxunmadı. Səhifəni yenilə və yenidən yoxla." }, 400); }

      const mode = typeof body.mode === "string" && SYSTEMS[body.mode] ? body.mode : "general";
      if (!Array.isArray(body.messages) || body.messages.length < 1) return json({ error: "Mesaj tapılmadı." }, 400);
      if (!env.AI) return json({ error: "Cloudflare Workers AI binding (AI) qoşulmayıb." }, 503);

      let imageCount = 0;
      const messages = [];
      for (const m of body.messages.slice(-12)) {
        const role = m?.role === "assistant" ? "assistant" : "user";
        const content = typeof m?.content === "string" ? m.content.slice(0, 4000) : "";
        if (m?.image) {
          imageCount++;
          if (role !== "user" || imageCount > 1) return json({ error: "Bir sorğuda yalnız bir şəkil göndərilə bilər." }, 400);
          const mimeType = String(m.image.mimeType || "");
          const data = String(m.image.data || "");
          if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return json({ error: "Yalnız JPG, PNG və WEBP şəkilləri qəbul edilir." }, 415);
          if (!data || data.length > 4_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return json({ error: "Şəkil məlumatı yanlışdır və ya çox böyükdür." }, 413);
          const binary = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
          messages.push({
            role,
            content: [
              { type: "text", text: content || "Bu şəkli diqqətlə analiz et və Azərbaycan dilində izah et." },
              { type: "image", image: binary }
            ]
          });
        } else if (content.trim()) {
          messages.push({ role, content });
        }
      }
      if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "Son mesaj istifadəçidən olmalıdır." }, 400);

      const instruction = SYSTEMS[mode] + " Şəxsi məlumat, şifrə və gizli açar istəmə. Təhlükəli və yaşa uyğun olmayan istəkləri təhlükəsiz şəkildə yönləndir. Şəkil göndərilibsə, yalnız görünən məlumatlara əsaslan, əmin olmadığın şeyi uydurma.";
      const options = {
        messages: [{ role: "system", content: instruction }, ...messages],
        max_tokens: 900,
        temperature: 0.55
      };

      try {
        if (imageCount) {
          const result = await env.AI.run(VISION_MODEL, options);
          const reply = result?.response || result?.result || result?.choices?.[0]?.message?.content || "";
          if (!reply) return json({ error: "Şəkil modeli boş cavab qaytardı. Başqa şəkillə yenidən yoxla." }, 502);
          return json({ reply: String(reply), model: "Qwen 3.8 27B Vision" });
        }

        let primaryFailure = "";
        try {
          const result = await env.AI.run(PRIMARY_MODEL, options);
          const reply = result?.response || result?.result || result?.choices?.[0]?.message?.content || "";
          if (reply) return json({ reply: String(reply), model: "GLM-4.7 Flash" });
          primaryFailure = "model boş cavab qaytardı";
        } catch (error) {
          primaryFailure = String(error?.message || "naməlum xəta").slice(0, 140);
        }

        // Safe text-only fallback. Vision requests stay on the vision-capable model.
        try {
          const result = await env.AI.run("@cf/openai/gpt-oss-120b", options);
          const reply = result?.response || result?.result || result?.choices?.[0]?.message?.content || "";
          if (!reply) throw new Error("boş cavab");
          return json({ reply: String(reply), model: "GPT-OSS 120B (ehtiyat model)" });
        } catch (error) {
          return json({ error: "AI cavab vermədi. GLM: " + primaryFailure + "; ehtiyat model: " + String(error?.message || "naməlum xəta").slice(0, 140) }, 502);
        }
      } catch (error) {
        return json({ error: "AI xidməti xətası: " + String(error?.message || "naməlum xəta").slice(0, 180) }, 502);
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
          headers: { "accept": "application/json", "user-agent": "NEXUS-TrendRadar/1.0" },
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/admin/")) return securityAdminApi(request, env, url);
    const ip = request.headers.get("cf-connecting-ip") || "";
    if (url.pathname !== "/admin.html" && await isSecurityIpBlocked(ip, env)) {
      const blocked = json({ error: "Bu IP ünvanından giriş müvəqqəti bloklanıb." }, 403);
      await logSecurityRequest(request, env, blocked);
      return blocked;
    }
    let response;
    try { response = await handleRequest(request, env); }
    catch (error) {
      console.error("NEXUS_REQUEST_ERROR", error?.stack || error);
      response = json({ error: "Server xətası. Bir az sonra yenidən yoxla." }, 500);
    }
    const securedHeaders = new Headers(response.headers);
    securedHeaders.set("X-Content-Type-Options", "nosniff");
    securedHeaders.set("X-Frame-Options", "DENY");
    securedHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
    securedHeaders.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    securedHeaders.set("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    securedHeaders.set("X-Permitted-Cross-Domain-Policies", "none");
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers: securedHeaders });
    await logSecurityRequest(request, env, response);
    return response;
  }
};
