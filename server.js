// AxtarTap — elan və xidmət saytı (server)
// Node.js 22.5+ tələb edir. Heç bir əlavə paket lazım deyil: `node server.js`
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const payments = require('./payments');

const PORT = +process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
const SECURE = process.env.COOKIE_SECURE === '1';
fs.mkdirSync(DATA, { recursive: true });

// ---------- verilənlər bazası ----------
const db = new DatabaseSync(path.join(DATA, 'axtartap.db'));
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, phone TEXT, pass TEXT,
  role TEXT DEFAULT 'user', plan TEXT DEFAULT 'free', until INTEGER DEFAULT 0, blocked INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS ads(id INTEGER PRIMARY KEY, uid INTEGER, cat TEXT, sub TEXT, type TEXT, title TEXT, price REAL,
  unit TEXT, city TEXT, descr TEXT, phone TEXT, photos TEXT, status TEXT DEFAULT 'wait', views INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS pays(id INTEGER PRIMARY KEY, uid INTEGER, plan TEXT, amount REAL, date INTEGER, ref TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, uid INTEGER, exp INTEGER);
CREATE INDEX IF NOT EXISTS ads_status ON ads(status, created);
`);
const q = (sql) => db.prepare(sql);

const PLANS = { free: { price: 0, limit: 3 }, std: { price: 15, limit: 20 }, biz: { price: 39, limit: 1000 } };
const CATS = ['usta','avto','evak','masin','geyim','emlak','elek','ev','das','tem','goz','tehsil','it','tedbir','is','heyvan'];
const TYPES = ['xidmet', 'satis', 'vakansiya'];
const DAY = 864e5;

// ---------- şifrələr ----------
const hash = (p) => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 64).toString('hex'); };
const check = (p, h) => { const [s, k] = String(h).split(':'); if (!k) return false; const a = Buffer.from(k, 'hex'), b = crypto.scryptSync(p, s, 64); return a.length === b.length && crypto.timingSafeEqual(a, b); };

// ---------- admin hesabı (ilk işə salınmada) ----------
if (!q("SELECT 1 FROM users WHERE role='admin'").get()) {
  const email = (process.env.ADMIN_EMAIL || 'admin@axtartap.az').toLowerCase();
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  q("INSERT INTO users(name,email,phone,pass,role,plan,until,created) VALUES(?,?,?,?, 'admin','biz',?,?)")
    .run('Administrator', email, '', hash(pass), Date.now() + 3650 * DAY, Date.now());
  if (!process.env.ADMIN_PASSWORD) fs.writeFileSync(path.join(DATA, 'admin-password.txt'), `E-poçt: ${email}\nŞifrə: ${pass}\nDaxil olandan sonra şifrəni dəyişin və bu faylı silin.\n`);
  console.log(`\n  Admin hesabı yaradıldı: ${email}` + (process.env.ADMIN_PASSWORD ? '' : `\n  Şifrə: ${pass}  (data/admin-password.txt faylında da var)`) + '\n');
}

// ---------- köməkçilər ----------
const activePlan = (u) => (u && u.plan !== 'free' && u.until > Date.now() ? u.plan : 'free');
const pubUser = (u) => u && { id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, plan: activePlan(u), until: u.until, created: u.created };
const userById = q('SELECT * FROM users WHERE id=?');
const adOut = (a, withPhotos = true) => {
  const u = userById.get(a.uid);
  const photos = JSON.parse(a.photos || '[]');
  return { id: a.id, uid: a.uid, cat: a.cat, sub: a.sub, type: a.type, title: a.title, price: a.price, unit: a.unit, city: a.city,
    desc: a.descr, photos: withPhotos ? photos : photos.slice(0, 1), status: a.status, views: a.views, created: a.created,
    seller: { name: u?.name, plan: activePlan(u), phone: a.phone || u?.phone, since: u?.created } };
};
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

class Err extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const need = (u) => { if (!u) throw new Err(401, 'Əvvəlcə daxil olun'); if (u.blocked) throw new Err(403, 'Hesabınız bloklanıb'); return u; };
const admin = (u) => { need(u); if (u.role !== 'admin') throw new Err(403, 'İcazə yoxdur'); return u; };

const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=').map(decodeURIComponent)).filter((c) => c[0]));
const session = (req) => {
  const sid = cookies(req).sid; if (!sid) return null;
  const s = q('SELECT * FROM sessions WHERE sid=? AND exp>?').get(sid, Date.now());
  return s ? userById.get(s.uid) : null;
};
const login = (res, uid) => {
  const sid = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions VALUES(?,?,?)').run(sid, uid, Date.now() + 30 * DAY);
  res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${SECURE ? '; Secure' : ''}`);
};
const tries = new Map();
const limitLogin = (ip) => { const n = Date.now(), t = (tries.get(ip) || []).filter((x) => n - x < 15 * 60e3); if (t.length >= 10) throw new Err(429, 'Çox cəhd edildi, 15 dəqiqə sonra yenidən yoxlayın'); t.push(n); tries.set(ip, t); };

// ---------- API ----------
const routes = {
  'GET state': (u) => ({
    me: pubUser(u),
    ads: q("SELECT * FROM ads WHERE status='ok' OR uid=? ORDER BY created DESC LIMIT 2000").all(u ? u.id : -1).map((a) => adOut(a, false)),
  }),
  'GET ads/:id': (u, b, id) => {
    const a = q('SELECT * FROM ads WHERE id=?').get(+id);
    if (!a || (a.status !== 'ok' && (!u || (u.id !== a.uid && u.role !== 'admin')))) throw new Err(404, 'Elan tapılmadı');
    if (a.status === 'ok') { q('UPDATE ads SET views=views+1 WHERE id=?').run(a.id); a.views++; }
    return adOut(a);
  },
  'POST register': (u, b, _, req, res) => {
    limitLogin(req.socket.remoteAddress);
    const email = str(b.email, 120).toLowerCase(), name = str(b.name, 60), phone = str(b.phone, 30);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name || !phone) throw new Err(400, 'Məlumatları tam doldurun');
    if (String(b.pass || '').length < 6) throw new Err(400, 'Şifrə ən azı 6 simvol olmalıdır');
    if (q('SELECT 1 FROM users WHERE email=?').get(email)) throw new Err(400, 'Bu e-poçt artıq qeydiyyatdadır');
    const r = q("INSERT INTO users(name,email,phone,pass,created) VALUES(?,?,?,?,?)").run(name, email, phone, hash(String(b.pass)), Date.now());
    login(res, Number(r.lastInsertRowid));
    return { ok: true };
  },
  'POST login': (u, b, _, req, res) => {
    limitLogin(req.socket.remoteAddress);
    const x = q('SELECT * FROM users WHERE email=?').get(str(b.email, 120).toLowerCase());
    if (!x || !check(String(b.pass || ''), x.pass)) throw new Err(400, 'E-poçt və ya şifrə səhvdir');
    if (x.blocked) throw new Err(403, 'Hesabınız bloklanıb');
    login(res, x.id);
    return { ok: true };
  },
  'POST logout': (u, b, _, req, res) => {
    const sid = cookies(req).sid; if (sid) q('DELETE FROM sessions WHERE sid=?').run(sid);
    res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return { ok: true };
  },
  'POST profile': (u, b) => { need(u); const name = str(b.name, 60), phone = str(b.phone, 30); if (!name || !phone) throw new Err(400, 'Ad və telefon lazımdır'); q('UPDATE users SET name=?, phone=? WHERE id=?').run(name, phone, u.id); return { ok: true }; },
  'POST password': (u, b) => {
    need(u); if (!check(String(b.old || ''), u.pass)) throw new Err(400, 'Köhnə şifrə səhvdir');
    if (String(b.pass || '').length < 8) throw new Err(400, 'Yeni şifrə ən azı 8 simvol olmalıdır');
    q('UPDATE users SET pass=? WHERE id=?').run(hash(String(b.pass)), u.id); return { ok: true };
  },
  'POST ads': (u, b) => {
    need(u);
    const n = q("SELECT COUNT(*) n FROM ads WHERE uid=? AND status!='no'").get(u.id).n;
    if (u.role !== 'admin' && n >= PLANS[activePlan(u)].limit) throw new Err(400, 'LIMIT');
    const title = str(b.title, 90), desc = str(b.desc, 3000), price = Number(b.price);
    if (!title || !desc || !CATS.includes(b.cat) || !TYPES.includes(b.type) || !(price >= 0)) throw new Err(400, 'Elan məlumatlarını tam doldurun');
    const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 8).filter((p) => typeof p === 'string' && p.length < 1.5e6 && IMG.test(p));
    const r = q('INSERT INTO ads(uid,cat,sub,type,title,price,unit,city,descr,phone,photos,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(u.id, b.cat, str(b.sub, 40), b.type, title, price, str(b.unit, 20), str(b.city, 40), desc, str(b.phone, 30), JSON.stringify(photos), u.role === 'admin' ? 'ok' : 'wait', Date.now());
    return adOut(q('SELECT * FROM ads WHERE id=?').get(r.lastInsertRowid));
  },
  'DELETE ads/:id': (u, b, id) => {
    need(u); const a = q('SELECT * FROM ads WHERE id=?').get(+id);
    if (!a || (a.uid !== u.id && u.role !== 'admin')) throw new Err(403, 'İcazə yoxdur');
    q('DELETE FROM ads WHERE id=?').run(a.id); return { ok: true };
  },
  'POST pay/:plan': async (u, b, plan, req) => {
    need(u); const p = PLANS[plan]; if (!p || !p.price) throw new Err(400, 'Plan tapılmadı');
    const ref = 'AT-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const pay = q("INSERT INTO pays(uid,plan,amount,date,ref,status) VALUES(?,?,?,?,?,'pending')").run(u.id, plan, p.price, Date.now(), ref);
    const base = process.env.SITE_URL || `http://${req.headers.host}`;
    const r = await payments.create({ ref, amount: p.price, plan, user: pubUser(u), successUrl: base + '/#paid', callbackUrl: base + '/api/pay/callback' });
    if (r.paid) { markPaid(ref); return { paid: true }; }
    if (r.url) return { url: r.url };
    q("UPDATE pays SET status='failed' WHERE id=?").run(pay.lastInsertRowid);
    throw new Err(503, r.error || 'Ödəniş sistemi hələ qoşulmayıb');
  },
  'POST pay/callback': async (u, b, _, req) => {
    const r = await payments.verify(b, req); // bank serverdən təsdiq göndərir
    if (r && r.ref && r.paid) markPaid(r.ref);
    return { ok: true };
  },
  'GET admin': (u) => {
    admin(u);
    return {
      users: q('SELECT u.*, (SELECT COUNT(*) FROM ads WHERE uid=u.id) ads FROM users u ORDER BY id DESC').all().map((x) => ({ ...pubUser(x), blocked: x.blocked, ads: x.ads })),
      ads: q('SELECT * FROM ads ORDER BY created DESC LIMIT 3000').all().map((a) => adOut(a, false)),
      pays: q('SELECT p.*, u.name FROM pays p LEFT JOIN users u ON u.id=p.uid ORDER BY p.id DESC LIMIT 2000').all(),
    };
  },
  'POST admin/ads/:id': (u, b, id) => { admin(u); if (!['ok', 'no', 'wait'].includes(b.status)) throw new Err(400, 'Status səhvdir'); q('UPDATE ads SET status=? WHERE id=?').run(b.status, +id); return { ok: true }; },
  'POST admin/users/:id': (u, b, id) => {
    admin(u); const x = userById.get(+id); if (!x || x.role === 'admin') throw new Err(400, 'İstifadəçi tapılmadı');
    if ('blocked' in b) { q('UPDATE users SET blocked=? WHERE id=?').run(b.blocked ? 1 : 0, x.id); if (b.blocked) q('DELETE FROM sessions WHERE uid=?').run(x.id); }
    if (b.plan && PLANS[b.plan]) q('UPDATE users SET plan=?, until=? WHERE id=?').run(b.plan, b.plan === 'free' ? 0 : Date.now() + 30 * DAY, x.id);
    return { ok: true };
  },
};
function markPaid(ref) {
  const p = q('SELECT * FROM pays WHERE ref=?').get(ref); if (!p || p.status === 'paid') return;
  const u = userById.get(p.uid);
  const from = Math.max(Date.now(), u.plan === p.plan ? u.until : 0);
  q("UPDATE pays SET status='paid', date=? WHERE id=?").run(Date.now(), p.id);
  q('UPDATE users SET plan=?, until=? WHERE id=?').run(p.plan, from + 30 * DAY, u.id);
}
function match(method, p) {
  for (const k in routes) {
    const [m, pat] = k.split(' '); if (m !== method) continue;
    const re = new RegExp('^' + pat.replace(/:\w+/, '([^/]+)') + '$'); const r = p.match(re);
    if (r && !(pat === 'pay/:plan' && r[1] === 'callback')) return [routes[k], r[1]];
  }
  return [null];
}

// ---------- statik fayllar ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
function serveStatic(req, res, p) {
  let f = path.normalize(path.join(PUB, p === '/' ? 'index.html' : p));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': f.endsWith('.html') ? 'no-cache' : 'max-age=3600' });
  fs.createReadStream(f).pipe(res);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, decodeURIComponent(url.pathname));
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  try {
    if (req.method !== 'GET' && req.headers.origin && process.env.SITE_URL && req.headers.origin !== new URL(process.env.SITE_URL).origin) throw new Err(403, 'İcazə yoxdur');
    const [fn, param] = match(req.method, url.pathname.slice(5));
    if (!fn) throw new Err(404, 'Tapılmadı');
    let body = {};
    if (req.method === 'POST') {
      let raw = '', size = 0;
      for await (const c of req) { size += c.length; if (size > 15e6) throw new Err(413, 'Fayllar çox böyükdür'); raw += c; }
      try { body = raw ? JSON.parse(raw) : {}; } catch { throw new Err(400, 'Yanlış sorğu'); }
    }
    send(200, await fn(session(req), body, param && decodeURIComponent(param), req, res));
  } catch (e) {
    if (!e.code) console.error(e);
    send(e.code || 500, { error: e.code ? e.message : 'Server xətası' });
  }
}).listen(PORT, () => console.log(`  AxtarTap işləyir: http://localhost:${PORT}`));
