// Øvebanken synk (/api/*): lar mobilappen lese det Claude-versjonen har lagt i D1-databasen,
// og lagre fremgangen sin der. Krever bindingen DB (D1). Nøkkelen ligger i tabellen cfg (eller som SECRET).
export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' };
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    if (!/^\/(api\/)?(list|get|put)$/.test(new URL(req.url).pathname)) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Ikke funnet', { status: 404 });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    // Nøkkelen ligger i databasen (cfg.key); SECRET i Cloudflare-innstillingene godtas også.
    const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/, '').trim();
    let ok = !!auth && !!env.SECRET && auth === String(env.SECRET).trim();
    if (!ok && auth && env.DB) { try { const r = await env.DB.prepare("SELECT v FROM cfg WHERE k = 'key'").first(); ok = !!r && auth === String(r.v).trim(); } catch (e) {} }
    if (!ok) return json({ error: 'ikke tilgang' }, 401);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api(?=\/)/, '');
    try {
      if (path === '/list') {
        const p = (url.searchParams.get('prefix') || '').replace(/[%_]/g, '');
        const r = await env.DB.prepare('SELECT k, h, t FROM kv WHERE k LIKE ?').bind(p + '%').all();
        return json(r.results);
      }
      if (path === '/get' && req.method === 'POST') {
        const { keys } = await req.json();
        if (!Array.isArray(keys) || keys.length > 100) return json({ error: 'keys' }, 400);
        const out = [];
        for (const k of keys) { const r = await env.DB.prepare('SELECT k, v, h, t FROM kv WHERE k = ?').bind(String(k)).first(); if (r) out.push(r); }
        return json(out);
      }
      if (path === '/put' && req.method === 'POST') {
        const { items } = await req.json();
        if (!Array.isArray(items) || items.length > 50) return json({ error: 'items' }, 400);
        const st = [];
        for (const it of items) {
          if (typeof it?.k !== 'string' || !/^mobt?:/.test(it.k) || typeof it.v !== 'string' || it.v.length > 1500000) return json({ error: 'ugyldig' }, 400);
          st.push(env.DB.prepare('INSERT INTO kv (k, v, h, t) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, h = excluded.h, t = excluded.t').bind(it.k, it.v, String(it.h || ''), Date.now()));
        }
        if (st.length) await env.DB.batch(st);
        return json({ ok: st.length });
      }
      return json({ error: 'ukjent' }, 404);
    } catch (e) { return json({ error: String(e?.message || e) }, 500); }
  }
};
