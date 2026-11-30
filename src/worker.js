// Testimonials API for the portfolio. Runs only for /api/* (see wrangler.jsonc).
// Storage: Cloudflare D1. Admin sign-in: a single password kept in the ADMIN_PASSWORD secret.

const RELATIONSHIPS = ['Colleague', 'Manager or supervisor', 'Student or mentee', 'Collaborator', 'Stakeholder or user', 'Other'];
const STATUSES = ['pending', 'approved', 'rejected'];
const SESSION_SECONDS = 8 * 60 * 60;
const enc = new TextEncoder();

const baseHeaders = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...baseHeaders, ...extra },
  });

const fail = (status, message, extra) => json({ ok: false, error: message }, status, extra);

// ---------- helpers ----------
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const isLinkedIn = (u) => /^https:\/\/([a-z]{2,3}\.)?linkedin\.com\/[^\s]*$/i.test(u);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

// Compare two strings without leaking where they differ.
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([hmac('cmp', a), hmac('cmp', b)]);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.min(x.length, y.length); i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function ipKey(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  return (await hmac(env.ADMIN_PASSWORD || 'no-secret', 'ip:' + ip)).slice(0, 24);
}

async function tooMany(env, kind, key, max, windowSeconds) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare('DELETE FROM rate_events WHERE ts < ?').bind(now - 86400).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM rate_events WHERE kind = ? AND key = ? AND ts > ?')
    .bind(kind, key, now - windowSeconds).first();
  return (row?.n || 0) >= max;
}

const record = (env, kind, key) =>
  env.DB.prepare('INSERT INTO rate_events (kind, key, ts) VALUES (?, ?, ?)').bind(kind, key, Math.floor(Date.now() / 1000)).run();

async function readJson(request) {
  const text = await request.text();
  if (text.length > 12000) throw new Response('too large', { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    throw new Response('bad json', { status: 400 });
  }
}

// ---------- sessions ----------
async function makeSession(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  return `${exp}.${await hmac(env.ADMIN_PASSWORD, 'session:' + exp)}`;
}

async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)adm=([0-9]+)\.([0-9a-f]{64})/);
  if (!m) return false;
  if (Number(m[1]) < Math.floor(Date.now() / 1000)) return false;
  return safeEqual(m[2], await hmac(env.ADMIN_PASSWORD, 'session:' + m[1]));
}

const sessionCookie = (value, maxAge) => `adm=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

// ---------- shaping ----------
const publicShape = (r) => ({
  name: r.name,
  role: r.role,
  company: r.company,
  relationship: r.relationship,
  quote: r.quote,
  linkedin: r.consent_linkedin ? r.linkedin : '',
  linkedinConsent: !!r.consent_linkedin && !!r.linkedin,
  share: !!r.share,
  source: r.source,
  sourceUrl: r.source_url,
  date: r.date_label,
});

const adminShape = (r) => ({
  id: r.id,
  name: r.name,
  role: r.role,
  company: r.company,
  relationship: r.relationship,
  quote: r.quote,
  email: r.email,
  emailVerified: !!r.email_verified,
  linkedin: r.linkedin,
  consentPublish: !!r.consent_publish,
  consentLinkedin: !!r.consent_linkedin,
  consentOwnWords: !!r.consent_own_words,
  share: !!r.share,
  source: r.source,
  sourceUrl: r.source_url,
  date: r.date_label,
  status: r.status,
  order: r.display_order,
  createdAt: r.created_at,
  approvedAt: r.approved_at,
});

// ---------- field validation shared by admin create and update ----------
function adminFields(body, partial) {
  const out = {};
  const put = (key, col, val) => { if (!partial || key in body) out[col] = val; };
  put('name', 'name', clean(body.name, 80));
  put('role', 'role', clean(body.role, 120));
  put('company', 'company', clean(body.company, 120));
  put('relationship', 'relationship', clean(body.relationship, 60));
  put('quote', 'quote', clean(body.quote, 1200));
  put('email', 'email', clean(body.email, 200));
  put('linkedin', 'linkedin', clean(body.linkedin, 300));
  put('source', 'source', clean(body.source, 80));
  put('sourceUrl', 'source_url', clean(body.sourceUrl, 300));
  put('date', 'date_label', clean(body.date, 40));
  put('emailVerified', 'email_verified', bool(body.emailVerified));
  put('consentPublish', 'consent_publish', bool(body.consentPublish));
  put('consentLinkedin', 'consent_linkedin', bool(body.consentLinkedin));
  put('consentOwnWords', 'consent_own_words', bool(body.consentOwnWords));
  put('share', 'share', bool(body.share));
  put('status', 'status', clean(body.status, 20));
  put('order', 'display_order', Math.max(-1000, Math.min(1000, parseInt(body.order, 10) || 0)));
  if ('name' in out && !out.name) return { error: 'Name is required' };
  if ('quote' in out && out.quote.length < 10) return { error: 'The testimonial text is too short' };
  if (out.linkedin && !isLinkedIn(out.linkedin)) return { error: 'LinkedIn link must start with https://www.linkedin.com/' };
  if (out.source_url && !isLinkedIn(out.source_url)) return { error: 'Source link must be a https://www.linkedin.com/ address' };
  if (out.status && !STATUSES.includes(out.status)) return { error: 'Unknown status' };
  return { fields: out };
}

// ---------- routes ----------
async function publicList(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM testimonials WHERE status = 'approved' ORDER BY display_order DESC, approved_at DESC, id DESC"
  ).all();
  return json({ ok: true, testimonials: results.map(publicShape) }, 200, { 'cache-control': 'public, max-age=0, must-revalidate' });
}

async function submit(request, env) {
  if (!(request.headers.get('content-type') || '').includes('application/json')) return fail(415, 'Send JSON');
  const key = await ipKey(request, env);
  if (await tooMany(env, 'submit', key, 3, 3600)) return fail(429, 'Too many submissions. Please try again later.');
  const flood = await env.DB.prepare("SELECT COUNT(*) AS n FROM testimonials WHERE status = 'pending' AND created_at > datetime('now','-1 day')").first();
  if ((flood?.n || 0) >= 60) return fail(429, 'Submissions are paused for today. Please try again tomorrow.');

  const b = await readJson(request);
  if (b.botcheck) return json({ ok: true }); // silently drop bots
  const name = clean(b.name, 80), role = clean(b.role, 120), company = clean(b.company, 120);
  const relationship = clean(b.relationship, 60), quote = clean(b.quote, 1200);
  const email = clean(b.email, 200).toLowerCase(), linkedin = clean(b.linkedin, 300);
  if (!name || !role) return fail(400, 'Please add your name and role.');
  if (!RELATIONSHIPS.includes(relationship)) return fail(400, 'Please choose how we worked together.');
  if (quote.length < 40) return fail(400, 'Please write at least a couple of sentences.');
  if (!isEmail(email)) return fail(400, 'Please enter a valid email address.');
  if (linkedin && !isLinkedIn(linkedin)) return fail(400, 'The LinkedIn link should start with https://www.linkedin.com/');
  if (!bool(b.consentPublish) || !bool(b.consentOwnWords)) return fail(400, 'Please tick the two required permissions.');
  const consentLinkedin = bool(b.consentLinkedin);

  await env.DB.prepare(
    `INSERT INTO testimonials (name, role, company, relationship, quote, email, linkedin, consent_publish, consent_linkedin, consent_own_words, share, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, 'pending')`
  ).bind(name, role, company, relationship, quote, email, linkedin, consentLinkedin, consentLinkedin).run();
  await record(env, 'submit', key);
  return json({ ok: true });
}

async function login(request, env) {
  if (!env.ADMIN_PASSWORD) return fail(503, 'Admin sign-in is not set up yet. Add the ADMIN_PASSWORD secret in Cloudflare.');
  const key = await ipKey(request, env);
  if (await tooMany(env, 'login-fail', key, 5, 900)) return fail(429, 'Too many attempts. Wait 15 minutes and try again.');
  const b = await readJson(request);
  const ok = typeof b.password === 'string' && (await safeEqual(b.password, env.ADMIN_PASSWORD));
  if (!ok) {
    await record(env, 'login-fail', key);
    return fail(401, 'That password is not right.');
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await makeSession(env), SESSION_SECONDS) });
}

async function adminRoutes(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === '/api/admin/login' && method === 'POST') return login(request, env);
  if (path === '/api/admin/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  if (!(await isAdmin(request, env))) return fail(401, 'Please sign in.');

  if (path === '/api/admin/session' && method === 'GET') return json({ ok: true });

  if (path === '/api/admin/testimonials' && method === 'GET') {
    const { results } = await env.DB.prepare(
      "SELECT * FROM testimonials ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, id DESC"
    ).all();
    return json({ ok: true, testimonials: results.map(adminShape) });
  }

  if (path === '/api/admin/export' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM testimonials ORDER BY id').all();
    return json({ ok: true, exportedAt: new Date().toISOString(), testimonials: results.map(adminShape) }, 200, {
      'content-disposition': 'attachment; filename="testimonials-export.json"',
    });
  }

  if (path === '/api/admin/testimonials' && method === 'POST') {
    const parsed = adminFields(await readJson(request), false);
    if (parsed.error) return fail(400, parsed.error);
    const f = parsed.fields;
    const status = f.status || 'pending';
    await env.DB.prepare(
      `INSERT INTO testimonials (name, role, company, relationship, quote, email, email_verified, linkedin, consent_publish, consent_linkedin, consent_own_words, share, source, source_url, date_label, status, display_order, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${status === 'approved' ? "datetime('now')" : 'NULL'})`
    ).bind(f.name, f.role || '', f.company || '', f.relationship || '', f.quote, f.email || '', f.email_verified || 0, f.linkedin || '',
      f.consent_publish || 0, f.consent_linkedin || 0, f.consent_own_words || 0, f.share || 0, f.source || '', f.source_url || '', f.date_label || '', status, f.display_order || 0).run();
    return json({ ok: true });
  }

  const m = path.match(/^\/api\/admin\/testimonials\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    const existing = await env.DB.prepare('SELECT id, status, approved_at FROM testimonials WHERE id = ?').bind(id).first();
    if (!existing) return fail(404, 'Not found');

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM testimonials WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    if (method === 'PATCH') {
      const parsed = adminFields(await readJson(request), true);
      if (parsed.error) return fail(400, parsed.error);
      const f = parsed.fields;
      const cols = Object.keys(f);
      if (!cols.length) return fail(400, 'Nothing to update');
      const sets = cols.map((c) => `${c} = ?`);
      if (f.status === 'approved' && !existing.approved_at) sets.push("approved_at = datetime('now')");
      sets.push("updated_at = datetime('now')");
      await env.DB.prepare(`UPDATE testimonials SET ${sets.join(', ')} WHERE id = ?`).bind(...cols.map((c) => f[c]), id).run();
      return json({ ok: true });
    }
  }
  return fail(404, 'Not found');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
      if (url.pathname === '/api/testimonials' && request.method === 'GET') return await publicList(env);
      if (url.pathname === '/api/testimonials' && request.method === 'POST') return await submit(request, env);
      if (url.pathname.startsWith('/api/admin/')) return await adminRoutes(request, env, url);
      return fail(404, 'Not found');
    } catch (e) {
      if (e instanceof Response) return fail(e.status, e.statusText || 'Bad request');
      console.error('api error', e && e.message);
      return fail(500, 'Something went wrong. Please try again.');
    }
  },
};
