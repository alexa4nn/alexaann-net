// Guestbook API for alexaann.net, run as a Cloudflare Worker with a D1 database.
//
//   GET  /entries   the feed, newest first: id, name, message, created_at (never emails)
//   POST /entries   add a message: JSON { name?, email?, message, website? }
//
// Emails are stored so replies are possible, but are never sent back out.
// "website" is a hidden form field people never see: bots fill it in, so posts with it are dropped.
//
// Each new message is also emailed to the address in the NOTIFY_EMAIL secret (set with
// `npx wrangler secret put NOTIFY_EMAIL`, so it isn't in this public code). On the free plan
// Cloudflare only sends to addresses verified on the account, from the workers.dev address below.

const NOTIFY_FROM = { email: 'guestbook@alexaann.workers.dev', name: 'alexaann.net guestbook' };

const ALLOWED_ORIGINS = [
    'https://alexaann.net',
    'https://www.alexaann.net',
    'http://localhost:8000',
];

const LIMITS = { name: 80, email: 200, message: 2000 };
const FEED_SIZE = 200;
const MAX_POSTS = 3;            // per visitor…
const WINDOW_MINUTES = 10;      // …in this many minutes

export default {
    async fetch(request, env, ctx) {
        const origin = request.headers.get('Origin') || '';
        const cors = {
            'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Vary': 'Origin',
        };
        const json = (body, status = 200) => new Response(JSON.stringify(body), {
            status,
            headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
        });

        const { pathname } = new URL(request.url);
        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
        if (pathname !== '/entries') return json({ error: 'Not found.' }, 404);

        if (request.method === 'GET') {
            const { results } = await env.DB.prepare(
                'SELECT id, name, message, created_at FROM entries ORDER BY id DESC LIMIT ?'
            ).bind(FEED_SIZE).all();
            return json(results);
        }

        if (request.method === 'POST') {
            let body;
            try { body = await request.json(); } catch { return json({ error: 'Something went wrong. Please try again.' }, 400); }

            const clean = (value, max) => String(value || '').trim().slice(0, max);
            const name = clean(body.name, LIMITS.name);
            const email = clean(body.email, LIMITS.email);
            const message = clean(body.message, LIMITS.message);

            // A bot filled in the hidden field: say thanks, save nothing.
            if (body.website) return json({ ok: true });

            if (!message) return json({ error: 'Please write a message.' }, 400);
            if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return json({ error: 'That email address doesn’t look right.' }, 400);
            }

            // Visitors are told apart by a one-way hash of their IP address; the address itself isn't kept.
            const ip = request.headers.get('CF-Connecting-IP') || '';
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('guestbook:' + ip));
            const ipHash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');

            const { recent } = await env.DB.prepare(
                `SELECT COUNT(*) AS recent FROM entries WHERE ip_hash = ? AND created_at > datetime('now', ?)`
            ).bind(ipHash, `-${WINDOW_MINUTES} minutes`).first();
            if (recent >= MAX_POSTS) {
                return json({ error: 'You’ve posted a few times already. Please try again in a little while.' }, 429);
            }

            const entry = await env.DB.prepare(
                `INSERT INTO entries (name, email, message, ip_hash) VALUES (?, ?, ?, ?)
                 RETURNING id, name, message, created_at`
            ).bind(name, email, message, ipHash).first();

            // Email the new message in the background, so the visitor isn't kept waiting.
            // If sending fails, the message is still saved and shows in the feed.
            ctx.waitUntil(notify(env, { name, email, message }).catch(err => {
                console.error('Could not send the guestbook email:', err.code || '', err.message);
            }));

            return json(entry, 201);
        }

        return json({ error: 'Not allowed.' }, 405);
    },
};

// "New guestbook message from …" with their name, email and message. Replying to the
// email goes straight to them when they left an address.
async function notify(env, { name, email, message }) {
    if (!env.EMAIL || !env.NOTIFY_EMAIL) return;
    const who = name || 'anonymous';
    await env.EMAIL.send({
        to: env.NOTIFY_EMAIL,
        from: NOTIFY_FROM,
        ...(email ? { replyTo: email } : {}),
        subject: `New guestbook message from ${who}`,
        text: `Name: ${who}\nEmail: ${email || '(none given)'}\n\n${message}\n\n— alexaann.net/guestbook`,
    });
}
