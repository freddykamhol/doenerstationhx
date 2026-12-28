import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import Stripe from 'stripe';
import { createServer as createTLSServer } from 'node:tls';
import { lookup } from 'node:dns/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const production = process.env.SECURITY_TEST_PRODUCTION === '1';
const accountPassword = 'Fixture-Only-Account-2026!';
const masterPassword = 'Fixture-Only-Master-2026!';
const nextMasterPassword = 'Fixture-New-Master-2026!';
const passwordAfterReset = 'Fixture-New-Password-2026!';
const date = new Date().toISOString();
let dir, dbFile, base, child, smtpFixture, smtpWrongName;
let smtpMessages = 0;
let smtpReject = false;
let holdSmtpMessage;
const smtpData = [];
let launchNext;
let mariaFixture;
let output = '';
let webmaster, otherWebmaster, admin, staff, demo, staffId;

async function getDB() { return JSON.parse(await fs.readFile(dbFile, 'utf8')); }
async function writeDB(db) { await fs.writeFile(dbFile, JSON.stringify(db), { mode: 0o600 }); }
async function request(url, { method = 'GET', session, useCsrf = true, body, headers = {} } = {}) {
  const multipart = body instanceof FormData;
  if (url === '/api/orders' && method === 'POST' && body && !body.checkoutKey) {
    body = { ...body, checkoutKey: randomBytes(16).toString('hex') };
  }
  return fetch(base + url, {
    method, redirect: 'manual',
    headers: {
      ...(session && { Cookie: session.cookie }),
      ...(session && useCsrf && method !== 'GET' && { 'X-CSRF-Token': session.csrf }),
      ...(body !== undefined && !multipart && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
  });
}

async function expectStatus(url, status, options) {
  const response = await request(url, options);
  assert.equal(response.status, status, `${options?.method ?? 'GET'} ${url}: ${response.status === status ? '' : await response.text()}`);
  return response;
}
async function login(username, password = accountPassword) {
  const response = await expectStatus('/api/auth/login', 200, { method: 'POST', body: { username, password } });
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  assert.match(cookie, /Path=\//);
  if (production) {
    assert.match(cookie, /^__Host-ds_admin=/);
    assert.match(cookie, /; Secure/i);
  }
  const { csrf, user } = await response.json();
  return { cookie: cookie.split(';')[0], csrf, user };
}
async function unlock(session, password = masterPassword) {
  await expectStatus('/api/admin/settings', 200, { method: 'POST', session, body: { masterPassword: password } });
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function startSmtpFixture(name) {
  const key = path.join(dir, name + '.key');
  const cert = path.join(dir, name + '.pem');
  const generated = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=' + name, '-keyout', key, '-out', cert], { encoding: 'utf8' });
  assert.equal(generated.status, 0, generated.error?.message || generated.stderr);
  const server = createTLSServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (socket) => {
    socket.setEncoding('utf8');
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => {});
    socket.write('220 fixture ESMTP\r\n');
    let buffered = '';
    let message = false;
    let content = [];
    socket.on('data', (data) => {
      buffered += data;
      let end;
      while ((end = buffered.indexOf('\r\n')) >= 0) {
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 2);
        if (message) {
          if (line === '.') {
            const mail = content.join('\n');
            content = [];
            message = false;
            const finish = () => {
              if (!smtpReject) {
                smtpMessages++;
                smtpData.push(mail);
              }
              socket.write(smtpReject ? '451 Retry later\r\n' : '250 Message accepted\r\n');
            };
            if (!holdSmtpMessage?.(mail, finish, socket)) finish();
          } else content.push(line);
        } else if (line.startsWith('EHLO ')) socket.write('250-fixture\r\n250 AUTH PLAIN\r\n');
        else if (line.startsWith('AUTH PLAIN ')) socket.write('235 Authentication successful\r\n');
        else if (line.startsWith('MAIL FROM:') || line.startsWith('RCPT TO:')) socket.write('250 OK\r\n');
        else if (line === 'DATA') { message = true; socket.write('354 Continue\r\n'); }
        else if (line === 'QUIT') socket.end('221 Bye\r\n');
        else socket.write('500 Unknown command\r\n');
      }
    });
  });
  const localhost = await lookup('localhost', { all: true });
  assert(localhost.every(({ address }) => address === '::1' || address === '127.0.0.1'));
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, localhost[0].address, resolve));
  return { server, port: server.address().port, cert };
}

const fixtureWebhookSecret = 'whsec_' + 's'.repeat(32);
const stripeSessions = new Map();
let stripeFixture;
let stripeCreates = 0;

async function startStripeFixture() {
  const fixtures = new Map();
  const server = createHttpServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && req.url === '/v1/payment_intents') {
      const blocks = [];
      for await (const chunk of req) blocks.push(chunk);
      const params = new URLSearchParams(Buffer.concat(blocks).toString());
      const key = req.headers['idempotency-key'];
      if (fixtures.has(key)) {
        res.end(JSON.stringify(fixtures.get(key)));
        return;
      }
      stripeCreates++;
      const id = 'pi_test_fixture' + stripeCreates;
      const intent = {
        id, object: 'payment_intent', status: 'requires_payment_method', livemode: false,
        amount: Number(params.get('amount')), currency: params.get('currency'),
        client_secret: id + '_secret_fixture', metadata: {
          order_id: params.get('metadata[order_id]'), checkout: params.get('metadata[checkout]'),
        },
      };
      fixtures.set(key, intent);
      stripeSessions.set(id, intent);
      res.end(JSON.stringify(intent));
      return;
    }
    const session = stripeSessions.get(req.url?.split('/').at(-1));
    if (!session) res.statusCode = 404;
    res.end(JSON.stringify(session || { error: { message: 'Fixture fehlt' } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'doenerstation-security-'));
  dbFile = path.join(dir, 'data/db.json');
  for (const entry of ['app', 'lib', 'public', 'next.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'proxy.ts', 'instrumentation.ts', 'server.js', 'AGENTS.md']) {
    await fs.cp(path.join(root, entry), path.join(dir, entry), { recursive: true });
  }
  const deps = path.join(root, 'node_modules');
  const target = path.join(dir, 'node_modules');
  const copied = process.platform === 'darwin' && spawnSync('cp', ['-cR', deps, target]).status === 0;
  if (!copied) await fs.cp(deps, target, { recursive: true, verbatimSymlinks: true });
  stripeFixture = await startStripeFixture();
  const stripePreload = path.join(dir, 'stripe-fixture.cjs');
  await fs.writeFile(stripePreload, `
    const https = require('node:https');
    const http = require('node:http');
    const request = https.request;
    https.request = function (options, ...args) {
      if (options?.host === 'api.stripe.com') {
        return http.request({ ...options, host: '127.0.0.1', port: ${stripeFixture.address().port}, agent: false }, ...args);
      }
      return request.call(this, options, ...args);
    };
  `);
  smtpFixture = await startSmtpFixture('localhost');
  smtpWrongName = await startSmtpFixture('wrong-name.invalid');
  const testCA = path.join(dir, 'test-ca.pem');
  await fs.writeFile(testCA, await fs.readFile(smtpFixture.cert, 'utf8') + await fs.readFile(smtpWrongName.cert, 'utf8'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = {
    PATH: process.env.PATH, HOME: dir, TMPDIR: dir, NEXT_TELEMETRY_DISABLED: '1',
    ADMIN_USER: 'fixture-webmaster', ADMIN_PASSWORD: accountPassword, ADMIN_MASTER_PASSWORD: masterPassword,
    ADMIN_SECRET_KEY: 'f'.repeat(64), ADMIN_STORE: 'json', DEMO_USER: '1', ADMIN_ORIGIN: base,
    STRIPE_MODE: 'test', STRIPE_CHECKOUT_APPROVED: '1', STRIPE_WEBHOOK_SECRET: fixtureWebhookSecret,
    ADMIN_SMTP_TARGETS: `localhost:${smtpFixture.port},localhost:${smtpWrongName.port}`, ADMIN_MARIADB_TARGETS: '',
    ADMIN_PRIVATE_INTEGRATION_IPS: '127.0.0.1,::1', NODE_EXTRA_CA_CERTS: testCA,
  };
  const next = path.join(target, 'next/dist/bin/next');
  if (production) {
    const build = spawnSync(process.execPath, [next, 'build', '--webpack'], {
      cwd: dir, env: { ...env, ...(process.env.SECURITY_TEST_WASM === '1' ? { NEXT_TEST_WASM: '1' } : {}) },
      encoding: 'utf8', timeout: 180_000,
    });
    assert.equal(build.status, 0, build.error?.message || build.stdout + build.stderr);
    process.stdout.write(build.stdout + build.stderr);
  }
  launchNext = async (overrides = {}) => {
    const entry = production ? [path.join(dir, 'server.js')] : [next, 'dev', '--hostname', '127.0.0.1', '--port', String(port)];
    child = spawn(process.execPath, ['--require', stripePreload, ...entry], {
      cwd: dir, env: { ...env, HOST: '127.0.0.1', PORT: String(port), ...overrides },
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (data) => { output = (output + data).slice(-18000); });
    }
    for (let retries = 0; retries < 120; retries++) {
      try { if ((await request('/api/auth/me')).status === 401) break; } catch {}
      if (retries === 119 || child.exitCode !== null) assert.fail('Next.js nicht erreichbar\n' + output);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  };
  await launchNext();
  webmaster = await login('fixture-webmaster');
  otherWebmaster = await login('fixture-webmaster');
  await unlock(webmaster);
  const adminUser = await expectStatus('/api/admin/users', 201, { method: 'POST', session: webmaster,
    body: { username: 'fixture-admin', name: 'Testverwaltung', role: 'admin', password: accountPassword } });
  assert.equal((await adminUser.json()).user.role, 'admin');
  admin = await login('fixture-admin');
  const staffUser = await expectStatus('/api/admin/users', 201, { method: 'POST', session: admin,
    body: { username: 'fixture-staff', role: 'staff', password: accountPassword } });
  staffId = (await staffUser.json()).user.id;
  staff = await login('fixture-staff');
  demo = await login('demo', 'demo123');
  const db = await getDB();
  const order = {
    mode: 'Abholung', status: 'neu', version: 1, createdAt: date, updatedAt: date, promisedAt: null, request: false,
    customer: { name: 'Synthetische Kundendaten', phone: '012345678', note: 'Fixture-PII' }, address: null,
    items: [], subtotal: 1000, fee: 0, deposit: 0, total: 1000, pay: 'Bar', when: '', history: [],
  };
  db.orders.push({ ...order, id: 'o_live', code: '9001', test: false }, { ...order, id: 'o_test', code: '9002', test: true });
  const openAllDay = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i, { open: '00:00', close: '23:59' }]));
  db.settings.hours = { pickup: openAllDay, delivery: openAllDay };
  db.counters.order = 9002;
  await writeDB(db);
});

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
  }
  for (const fixture of [smtpFixture, smtpWrongName]) {
    if (fixture) await new Promise((resolve) => fixture.server.close(resolve));
  }
  if (mariaFixture) await mariaFixture.stop();
  if (stripeFixture) await new Promise((resolve) => stripeFixture.close(resolve));
  if (dir) await fs.rm(dir, { recursive: true, force: true });
});

test('Die kanonische Herkunft wird für den Login geprüft und ein Datenstore-Ausfall verständlich gemeldet', async () => {
  const endpoint = '/api/auth/login';
  await expectStatus(endpoint, 400, { method: 'POST', body: {}, headers: { Origin: base, 'Sec-Fetch-Site': 'same-origin' } });
  const denied = await expectStatus(endpoint, 403, { method: 'POST', body: {}, headers: { Origin: 'https://other.invalid' } });
  assert.match((await denied.json()).error, /Website-Adresse/);

  const stop = () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
  await stop();
  try {
    await launchNext({ ADMIN_ORIGIN: base + '/' });
    await expectStatus(endpoint, 400, { method: 'POST', body: {}, headers: { Origin: base } });
    if (production) {
      await stop();
      await launchNext({ ADMIN_ORIGIN: '' });
      const publicOrigin = 'https://doenerstation-hoexter.de';
      const throughProxy = (origin, extra = {}) => new Promise((resolve, reject) => {
        const req = httpRequest(base + endpoint, { method: 'POST', headers: {
          Host: new URL(publicOrigin).host, Origin: origin,
          'Content-Type': 'application/json', 'Content-Length': '2', ...extra,
        } }, (res) => { res.resume(); resolve(res.statusCode); });
        req.setTimeout(5000, () => req.destroy(new Error('Zeitlimit im Proxy-Test')));
        req.once('error', reject);
        req.end('{}');
      });
      assert.equal(await throughProxy(publicOrigin), 400);
      assert.equal(await throughProxy('https://other.invalid', { 'X-Forwarded-Host': 'other.invalid' }), 403);
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) await stop();
    await launchNext();
  }
  const snapshot = await fs.readFile(dbFile);
  try {
    await fs.writeFile(dbFile, '{"version":', { mode: 0o600 });
    const unavailable = await expectStatus(endpoint, 503, { method: 'POST', body: { username: 'test', password: 'synthetisch' } });
    assert.match((await unavailable.json()).error, /Datenspeicher/);
  } finally { await fs.writeFile(dbFile, snapshot, { mode: 0o600 }); }
});

test('Direkte Adminseiten und geschützte APIs erfordern eine gültige Sitzung', async () => {
  assert(!output.includes(accountPassword));
  assert(!output.includes(masterPassword));
  if (production) {
    const chunks = path.join(dir, '.next/static/chunks');
    for (const file of (await fs.readdir(chunks)).filter((name) => name.endsWith('.js'))) {
      const javascript = await fs.readFile(path.join(chunks, file), 'utf8');
      assert(!javascript.includes(accountPassword));
      assert(!javascript.includes(masterPassword));
    }
  }
  const direct = await expectStatus('/admin/users', 307);
  assert.match(direct.headers.get('location'), /\/admin$/);
  for (const route of ['/api/orders', '/api/orders/o_live', '/api/admin/log', '/api/admin/products', '/api/admin/categories',
    '/api/admin/mail', '/api/admin/zones', '/api/admin/settings', '/api/admin/users']) await expectStatus(route, 401);
  const response = await expectStatus('/api/orders', 200, { session: staff });
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('content-security-policy'), /object-src 'none'/);
  const search = await expectStatus('/api/orders', 200, { session: staff, headers: { 'X-Order-Search': encodeURIComponent('Synthetische Kundendaten') } });
  assert.equal((await search.json()).orders.length, 1);
  assert.equal((await (await expectStatus('/api/orders', 200, { session: staff, headers: { 'X-Order-Search': 'kein-treffer' } })).json()).orders.length, 0);
  await expectStatus('/admin/products', 307, { session: staff });
  const directAuthorized = await expectStatus('/admin/orders', 200, { session: staff });
  assert.match(directAuthorized.headers.get('cache-control'), /no-store/);
  await expectStatus('/api/admin/products', 403, { session: staff });
  await expectStatus('/api/admin/mail', 403, { session: staff });
});

test('Demo-Bestellungen und Live-Bestellungen sind in Listen, Details und Aktionen getrennt', async () => {
  for (const [session, own, other] of [[demo, 'o_test', 'o_live'], [staff, 'o_live', 'o_test']]) {
    const { orders } = await (await expectStatus('/api/orders', 200, { session })).json();
    assert.deepEqual(orders.map((order) => order.id), [own]);
    assert.deepEqual(Object.keys(orders[0].customer), ['name']);
    await expectStatus('/api/orders/' + own, 200, { session });
    await expectStatus('/api/orders/' + other, 404, { session });
    await expectStatus('/api/orders/' + other, 404, { session, method: 'PATCH', body: { version: 1, status: 'in_bearbeitung' } });
  }
  await expectStatus('/api/orders/9001', 404, { session: demo });
  await expectStatus('/api/orders/o_test', 200, { session: demo, method: 'PATCH', body: { version: 1, status: 'in_bearbeitung' } });
  await expectStatus('/api/admin/modes', 403, { session: demo, method: 'POST', body: { mode: 'pickup', action: 'off' } });
  await expectStatus('/api/admin/log', 403, { session: demo });
  await expectStatus('/api/orders', 403, { session: demo, method: 'POST', body: {} });
});

test('Master-Freigabe gilt nur für die freigegebene Sitzung und läuft ab', async () => {
  await expectStatus('/api/admin/settings', 200, { session: webmaster });
  await expectStatus('/api/admin/settings', 423, { session: otherWebmaster });
  await expectStatus('/api/admin/settings', 403, { session: admin });
  await unlock(otherWebmaster);
  const db = await getDB();
  const csrf = otherWebmaster.csrf;
  db.sessions.find((session) => session.csrf === csrf).masterUntil = new Date(Date.now() - 5000).toISOString();
  await writeDB(db);
  await expectStatus('/api/admin/settings', 423, { session: otherWebmaster });
  await expectStatus('/api/admin/settings', 200, { session: webmaster });
});

test('Privilegierte Konten und Demo-Konten sind vor Änderungen durch Administratoren geschützt', async () => {
  for (const session of [webmaster, demo]) {
    const target = '/api/admin/users/' + session.user.id;
    await expectStatus(target, 403, { session: admin, method: 'PATCH', body: { password: passwordAfterReset } });
    await expectStatus(target, 403, { session: admin, method: 'DELETE' });
  }
  await expectStatus('/api/admin/users', 403, { method: 'POST', session: admin,
    body: { username: 'second-admin', role: 'admin', password: accountPassword } });
  await expectStatus('/api/admin/users/' + webmaster.user.id, 403, { session: webmaster, method: 'PATCH', body: { active: false } });
  await expectStatus('/api/admin/users/' + demo.user.id, 403, { session: webmaster, method: 'PATCH', body: { active: false } });
});

test('Passwortwechsel und Logout entziehen bestehende Sitzungen, abgelaufene Cookies bleiben ungültig', async () => {
  const route = '/api/admin/users/' + staffId;
  await expectStatus(route, 400, { session: admin, method: 'PATCH', body: { active: false, password: 'kurz' } });
  await expectStatus('/api/auth/me', 200, { session: staff });
  await expectStatus(route, 200, { session: admin, method: 'PATCH', body: { password: passwordAfterReset } });
  await expectStatus('/api/auth/me', 401, { session: staff });
  staff = await login('fixture-staff', passwordAfterReset);
  await expectStatus('/api/auth/logout', 403, { session: staff, method: 'POST', useCsrf: false });
  await expectStatus('/api/auth/me', 200, { session: staff });
  await expectStatus('/api/auth/logout', 200, { session: staff, method: 'POST' });
  await expectStatus('/api/auth/me', 401, { session: staff });
  staff = await login('fixture-staff', passwordAfterReset);
  const db = await getDB();
  db.sessions.find((session) => session.csrf === staff.csrf).expiresAt = '2000-01-01T00:00:00.000Z';
  await writeDB(db);
  await expectStatus('/api/auth/me', 401, { session: staff });
  staff = await login('fixture-staff', passwordAfterReset);
});

test('Deaktivierte Demo-Sitzungen bleiben nach erneuter Aktivierung widerrufen', async () => {
  await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'PUT', body: { demoEnabled: false } });
  await expectStatus('/api/auth/me', 401, { session: demo });
  await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'PUT', body: { demoEnabled: true } });
  await expectStatus('/api/auth/me', 401, { session: demo });
  demo = await login('demo', 'demo123');
});

test('CSRF, JSON-Validierung, Katalog und Bestellstatus werden serverseitig geprüft', async () => {
  const route = '/api/orders/o_live';
  const edit = { body: { version: 1, status: 'in_bearbeitung' }, method: 'PATCH', session: staff };
  await expectStatus(route, 403, { ...edit, useCsrf: false });
  await expectStatus(route, 403, { ...edit, headers: { Origin: 'https://other.invalid' } });
  await expectStatus(route, 400, { ...edit, body: { status: 'in_bearbeitung' } });
  await expectStatus(route, 422, { ...edit, body: { version: 1, status: 'abgeschlossen' } });
  await expectStatus(route, 200, edit);
  await expectStatus(route, 409, edit);
  await expectStatus(route, 422, { ...edit, body: { version: 2, status: 'unterwegs' } });
  await expectStatus('/api/admin/products', 400, { session: admin, method: 'POST', body: null });
  await expectStatus('/api/admin/products', 400, { session: admin, method: 'POST', body: { name: 'Negativ', base: -1 } });
  await expectStatus('/api/admin/products', 400, { session: admin, method: 'POST', body: { name: 'Ungültiges Bild', img: 'https://other.invalid/image.webp' } });
  await expectStatus('/api/admin/zones/1', 400, { session: admin, method: 'PATCH', body: { fee: -100 } });
  await expectStatus('/api/admin/products/kebab', 400, { session: admin, method: 'PATCH', body: { base: -1 } });
});

test('Der öffentliche Katalog ist lesbar. Änderungen erfordern eine berechtigte Sitzung und CSRF-Schutz', async () => {
  const product = '/api/admin/products/kebab';
  const category = '/api/admin/categories/klassik';
  const patch = { method: 'PATCH', body: { name: 'Synthetische Änderung', base: 1 } };
  for (const [collection, entity] of [['/api/admin/categories', category], ['/api/admin/products', product]]) {
    await expectStatus(collection, 401, { method: 'POST', body: { name: 'Synthetisch' } });
    await expectStatus(entity, 401, { method: 'DELETE' });
    await expectStatus(entity, 401, patch);
    for (const session of [staff, demo]) {
      await expectStatus(collection, 403, { method: 'POST', session, body: { name: 'Synthetisch' } });
      await expectStatus(entity, 403, { ...patch, session });
      await expectStatus(entity, 403, { method: 'DELETE', session });
    }
    await expectStatus(entity, 403, { ...patch, session: admin, useCsrf: false });
    await expectStatus(entity, 403, { ...patch, session: admin, headers: { Origin: 'https://other.invalid' } });
  }
  await expectStatus('/api/public/config', 405, { method: 'POST', body: { categories: [], products: [] } });
  const createCategory = await expectStatus('/api/admin/categories', 201, { session: admin, method: 'POST', body: { name: 'Synthetische Speisekarte' } });
  const { category: created } = await createCategory.json();
  const createProduct = await expectStatus('/api/admin/products', 201, { session: admin, method: 'POST',
    body: { name: 'Synthetisches Produkt', sec: created.id, base: 300, groups: [] } });
  const { product: stored } = await createProduct.json();
  const readCatalog = async () => (await (await expectStatus('/api/public/config', 200)).json()).catalog;
  const visible = await readCatalog();
  assert(visible.categories.some((entry) => entry.id === created.id));
  assert(visible.products.some((entry) => entry.id === stored.id && entry.base === 300));
  await expectStatus('/api/admin/categories/' + created.id, 200, { session: admin, method: 'PATCH', body: { active: false } });
  const hidden = await readCatalog();
  assert(!hidden.categories.some((entry) => entry.id === created.id));
  assert(!hidden.products.some((entry) => entry.id === stored.id));
});

test('Bestellpreise stammen aus dem Katalog und Lieferanfragen respektieren die Einstellungen', async () => {
  const response = await expectStatus('/api/admin/products', 201, { session: admin, method: 'POST',
    body: { name: 'Fixture-Warenkorb', base: 1000, deposit: 8, sec: 'klassik', groups: [] } });
  const { product } = await response.json();
  const body = { mode: 'Abholung', name: 'Synthetisch', phone: '01234765432', email: 'kunde@beispiel.de', pay: 'Bar',
    items: [{ pid: product.id, qty: 2, unitPrice: 1, sel: {} }], total: 1, fee: 1 };
  const order = await expectStatus('/api/orders', 201, { method: 'POST', body });
  const first = (await order.json()).order;
  assert.equal(first.total, 2016);
  assert.match(first.code, /^\d{8}-0001$/);
  await expectStatus('/api/orders', 400, { method: 'POST', body: { ...body, request: true } });
  await expectStatus('/api/orders', 400, { method: 'POST', body: { ...body, test: true } });
  await expectStatus('/api/orders', 400, { method: 'POST', body: { ...body, items: [{ pid: product.id, qty: 1, sel: { unbekannt: ['x'] } }] } });
  await expectStatus('/api/orders', 400, { method: 'POST', body: { ...body, mode: 'Lieferung', ort: 'Boffzen', street: 'Teststraße', hnr: '10', plz: '37671' } });
  await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'PUT', body: { requestEnabled: false } });
  await expectStatus('/api/orders', 400, { method: 'POST', body: { ...body, request: true, mode: 'Lieferung', ort: 'Boffzen', street: 'Teststraße', hnr: '10', plz: '37691' } });
  await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'PUT', body: { requestEnabled: true } });
  const requestOrder = await expectStatus('/api/orders', 201, { method: 'POST', body: { ...body, request: true, mode: 'Lieferung', ort: 'Boffzen', street: 'Teststraße', hnr: '10', plz: '37691' } });
  assert.equal((await requestOrder.json()).order.total, 2416);
});

test('Integrationsgrenzen verwerfen nicht freigegebene Ziele und geben gespeicherte Geheimnisse nicht aus', async () => {
  for (const kind of ['smtp', 'mariadb']) {
    await expectStatus('/api/admin/integrations', 400, { method: 'POST', session: webmaster,
      body: { kind, host: 'blocked.invalid', port: 587, user: 'fixture', pass: 'test-secret', database: 'fixture' } });
  }
  await expectStatus('/api/admin/integrations', 400, { method: 'POST', session: webmaster,
    body: { kind: 'telegram', botToken: 'ungültig', chatId: '12345' } });
  const response = await expectStatus('/api/admin/settings', 200, { method: 'PUT', session: webmaster,
    body: { smtp: { enabled: false, host: 'smtp.invalid', pass: 'test-secret' } } });
  assert.equal((await response.json()).settings.smtp.hasPass, true);
  assert.equal((await getDB()).settings.smtp.pass.includes('test-secret'), false);
  const data = await (await expectStatus('/api/admin/settings', 200, { session: webmaster })).json();
  assert.equal(Object.hasOwn(data.settings.smtp, 'pass'), false);
  await expectStatus('/api/admin/settings', 400, { method: 'PUT', session: webmaster,
    body: { acceptingOrders: false, smtp: { host: 'another.invalid' } } });
  assert.equal((await getDB()).settings.acceptingOrders, true);
  const external = await (await expectStatus('/api/public/config', 200)).json();
  assert.equal(Object.hasOwn(external, 'smtp'), false);
  assert.equal(Object.hasOwn(external, 'users'), false);
});

test('SMTP verlangt Ziel-Freigabe und akzeptiert nur ein passendes Zertifikat', async () => {
  const body = { kind: 'smtp', host: 'localhost', port: smtpFixture.port, secure: true,
    user: 'fixture@example.invalid', pass: 'smtp-fixture-only', to: 'recipient@example.invalid' };
  const send = (payload, status) => expectStatus('/api/admin/integrations', status, { method: 'POST', session: webmaster, body: payload });
  await send(body, 502);
  assert.equal(smtpMessages, 0);
  await expectStatus('/api/admin/settings', 200, { method: 'PUT', session: webmaster, body: { allowPrivateHosts: true } });
  await send({ ...body, port: smtpWrongName.port }, 502);
  assert.equal(smtpMessages, 0);
  await send(body, 200);
  assert.equal(smtpMessages, 1);
});

test('Uploads beschränken den Body, dekodieren Bilder und liefern ausschließlich das neue Bildformat', async () => {
  const send = async (data, type, status) => {
    const body = new FormData();
    body.append('file', new Blob([data], { type }), 'test.png');
    return expectStatus('/api/admin/upload', status, { method: 'POST', session: admin, body });
  };
  await send(new Uint8Array(2 * 1024 * 1024 + 30_000), 'image/png', 413);
  await send(Uint8Array.from([137, 80, 78, 71]), 'image/png', 415);
  const png = await sharp({ create: { width: 5, height: 5, channels: 3, background: '#123456' } }).png().toBuffer();
  const { url } = await (await send(png, 'image/png', 200)).json();
  assert.match(url, /^\/img\/admin\/[a-f0-9]{32}\.webp$/);
  const served = await expectStatus(url, 200);
  assert.equal(served.headers.get('content-type'), 'image/webp');
  assert.equal((await sharp(Buffer.from(await served.arrayBuffer())).metadata()).format, 'webp');
});

test('Masterpasswort kann geändert werden und entzieht alle Freigaben', async () => {
  await unlock(webmaster);
  await unlock(otherWebmaster);
  await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'POST', body: { masterPassword, newMasterPassword: nextMasterPassword } });
  await expectStatus('/api/admin/settings', 423, { session: webmaster });
  await expectStatus('/api/admin/settings', 423, { session: otherWebmaster });
  await expectStatus('/api/admin/settings', 401, { session: webmaster, method: 'POST', body: { masterPassword } });
  await unlock(webmaster, nextMasterPassword);
});

test('Auditprotokoll ist zugriffsgeschützt und enthält weder Geheimnisse noch Kundendetails', async () => {
  await expectStatus('/api/admin/log', 403, { session: staff });
  await expectStatus('/api/admin/log', 405, { session: admin, method: 'DELETE' });
  const { entries, chain } = await (await expectStatus('/api/admin/log', 200, { session: admin })).json();
  assert.equal(chain.ok, true);
  assert(entries.some((entry) => entry.action === 'user.update' && entry.object === 'user:' + staffId && entry.detail.includes('Passwort zurückgesetzt')));
  assert(entries.some((entry) => entry.action === 'master.rotate' && entry.user === 'fixture-webmaster'));
  const log = JSON.stringify(entries);
  for (const secret of [accountPassword, masterPassword, nextMasterPassword, passwordAfterReset, 'test-secret', 'Fixture-PII', '012345678']) {
    assert.equal(log.includes(secret), false);
  }
});

test('Kontobezogenes Versuchslimit ist unabhängig von weitergeleiteten IP-Headern', async () => {
  for (let i = 0; i < 6; i++) {
    await expectStatus('/api/auth/login', i < 5 ? 401 : 429, { method: 'POST',
      headers: { 'X-Forwarded-For': '192.0.2.' + (10 + i) }, body: { username: 'fixture-staff', password: 'Falsches-Testpasswort' } });
  }
});

test('Auditprüfung akzeptiert die verbleibende Kette nach Ablauf älterer Einträge', async () => {
  const db = await getDB();
  // Simulate records already removed by a retention job.
  db.log = db.log.slice(1);
  assert.notEqual(db.log[0].prev, 'GENESIS');
  await writeDB(db);
  const { chain } = await (await expectStatus('/api/admin/log', 200, { session: admin })).json();
  assert.equal(chain.ok, true);
});

test('Bestellzentrale priorisiert Fälliges und schließt Abholung und Lieferung getrennt ab', async () => {
  const db = await getDB();
  const fixture = db.orders.find((order) => order.id === 'o_live');
  const overdue = { ...fixture, id: 'o_due_fixture', code: '8101', status: 'neu', version: 1, promisedMinutes: null,
    promisedAt: new Date(Date.now() - 3 * 60_000).toISOString(), history: [] };
  const delivery = { ...fixture, id: 'o_delivery_fixture', code: '8102', mode: 'Lieferung', status: 'neu', version: 1,
    promisedAt: null, promisedMinutes: null, request: true, history: [] };
  const scheduled = { ...overdue, id: 'o_board_scheduled', code: '8103', promisedAt: null, when: '2040-06-15 17:00' };
  db.orders.push(overdue, delivery, scheduled);
  await writeDB(db);

  const getQueue = async (view, session = staff) => (await expectStatus('/api/orders?view=' + view, 200, { session })).json();
  const active = await getQueue('active');
  assert.equal(active.orders[0].id, overdue.id);
  assert(active.stages.neu >= 2);
  assert.equal((await getQueue('active', demo)).orders.some((order) => order.id === overdue.id), false);
  assert.deepEqual(Object.keys(active.orders[0].customer), ['name']);
  const cards = await getQueue('active&cards=1');
  assert.equal(cards.orders[0].id, overdue.id);
  assert(Array.isArray(cards.orders[0].items));
  const demoCards = await getQueue('active&cards=1', demo);
  assert.equal(demoCards.orders.some((order) => order.id === overdue.id), false);

  const patch = async (id, body, status = 200) =>
    (await expectStatus('/api/orders/' + id, status, { session: staff, method: 'PATCH', body })).json();
  const { order: accepted } = await patch(overdue.id, { version: 1, status: 'in_bearbeitung', promisedMinutes: 25 });
  assert.equal(accepted.promisedMinutes, 25);
  assert(accepted.promiseSetAt);
  const due = (await getQueue('active')).orders.find((order) => order.id === overdue.id).dueAt;
  await patch(overdue.id, { version: 1, status: 'bereit' }, 409);
  await patch(overdue.id, { version: 2, status: 'unterwegs' }, 422);
  await patch(overdue.id, { version: 2, status: 'bereit' });
  assert.equal((await getQueue('active')).orders.find((order) => order.id === overdue.id).dueAt, due);
  await patch(overdue.id, { version: 3, status: 'abgeschlossen' });
  assert.equal((await getQueue('active')).orders.some((order) => order.id === overdue.id), false);
  assert.equal((await getQueue('archive')).orders.some((order) => order.id === overdue.id), true);

  await patch(delivery.id, { version: 1, status: 'in_bearbeitung' });
  await patch(delivery.id, { version: 2, status: 'bereit' }, 422);
  await patch(delivery.id, { version: 2, status: 'unterwegs' });
  await patch(delivery.id, { version: 3, status: 'abgeschlossen' });
  assert.equal((await getQueue('archive')).orders.some((order) => order.id === delivery.id), true);
  const scheduledDue = (await getQueue('active')).orders.find((order) => order.id === scheduled.id).dueAt;
  await patch(scheduled.id, { version: 1, status: 'in_bearbeitung', promisedMinutes: 20 });
  const scheduledCard = (await getQueue('active&cards=1')).orders.find((order) => order.id === scheduled.id);
  assert.equal(scheduledCard.promisedMinutes, 20);
  assert.equal(scheduledCard.dueAt, scheduledDue);
});

test('Neue Testbestellungen benötigen eine Demo-Sitzung und bleiben im Demo-Bestand', async () => {
  const endpoint = '/api/orders/demo';
  const options = { method: 'POST' };
  const existing = await getDB();
  const productionCounter = existing.counters.dailyOrders?.production;
  existing.counters.dailyOrders = { ...existing.counters.dailyOrders, demo: { day: '20000101', sequence: 87 } };
  await writeDB(existing);
  await expectStatus(endpoint, 401, options);
  await expectStatus(endpoint, 403, { ...options, session: admin });
  await expectStatus(endpoint, 403, { ...options, session: demo, useCsrf: false });
  const { order } = await (await expectStatus(endpoint, 201, { ...options, session: demo })).json();
  assert.equal(order.test, true);
  const berlinDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(order.createdAt)).replaceAll('-', '');
  assert.equal(order.code, berlinDay + '-0001');
  assert.equal(order.paymentStatus, 'offen');
  assert(order.items.length > 0);
  await expectStatus('/api/orders/' + order.id, 200, { session: demo });
  await expectStatus('/api/orders/' + order.id, 404, { session: staff });
  const { order: second } = await (await expectStatus(endpoint, 201, { ...options, session: demo, body: { mode: 'Lieferung' } })).json();
  assert.equal(second.code, berlinDay + '-0002');
  const stored = await getDB();
  assert.deepEqual(stored.counters.dailyOrders.production, productionCounter);
  assert.equal(stored.counters.order, existing.counters.order);
});

test('Zahlungsstatus bleibt unabhängig vom Auftragsfortschritt und erscheint mit den Kosten auf der Kachel', async () => {
  const overview = await expectStatus('/api/orders?view=active&cards=1', 200, { session: demo });
  const delivery = (await overview.json()).orders.find((order) => order.mode === 'Lieferung' && order.paymentStatus === 'offen');
  assert.equal(delivery.subtotal, 1900);
  assert.equal(delivery.fee, 300);
  assert.equal(delivery.deposit, 0);
  assert.equal(delivery.items[0].unitPrice, 800);
  assert.equal(delivery.items[0].total, 1600);
  assert.equal(delivery.total, 2200);
  const target = '/api/orders/' + delivery.id;
  const patch = (body, status = 200, session = demo) => expectStatus(target, status, { session, method: 'PATCH', body });
  await patch({ version: delivery.version, paymentStatus: 'bezahlt' }, 404, staff);
  await patch({ version: delivery.version, paymentStatus: 'unbekannt' }, 400);
  const paid = (await (await patch({ version: delivery.version, paymentStatus: 'bezahlt' })).json()).order;
  assert.equal(paid.status, 'neu');
  assert.equal(paid.paymentStatus, 'bezahlt');
  await patch({ version: delivery.version, paymentStatus: 'offen' }, 409);
  const inPrep = (await (await patch({ version: paid.version, status: 'in_bearbeitung', promisedMinutes: 20 })).json()).order;
  assert.equal(inPrep.paymentStatus, 'bezahlt');
  const reopened = (await (await patch({ version: inPrep.version, paymentStatus: 'offen' })).json()).order;
  assert.equal(reopened.status, 'in_bearbeitung');
  assert.equal(reopened.paymentStatus, 'offen');
});

test('Stripe gibt nur den zugeordneten und bezahlten Checkout frei und verarbeitet Wiederholungen und Erstattungen', async () => {
  const db = await getDB();
  const product = db.products.find((entry) => entry.name === 'Fixture-Warenkorb');
  const checkoutKey = 'a'.repeat(32);
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + 172_800_000));
  const orderBody = { mode: 'Abholung', name: 'Synthetische Zahlung', phone: '0123499999', email: 'kunde@beispiel.de', pay: 'Online', checkoutKey, expectedTotal: 1008,
    when: day + ' 12:00', items: [{ pid: product.id, qty: 1 }] };
  const submit = (body, status) => expectStatus('/api/orders', status, { method: 'POST', body });
  await submit(orderBody, 400);
  const settings = await expectStatus('/api/admin/settings', 200, { session: webmaster, method: 'PUT',
    body: { stripe: { enabled: true, secretKey: 'sk_test_' + 'x'.repeat(32), publishableKey: 'pk_test_' + 'y'.repeat(32) } } });
  assert.equal((await settings.json()).settings.stripe.enabled, true);
  await submit({ ...orderBody, expectedTotal: 100 }, 409);
  const result = await (await submit(orderBody, 201)).json();
  assert.match(result.clientSecret, /^pi_.*_secret_/);
  assert.equal(result.publishableKey, 'pk_test_' + 'y'.repeat(32));
  assert.equal(result.order.status, 'zahlung_ausstehend');
  const retry = await (await submit(orderBody, 201)).json();
  assert.equal(retry.order.id, result.order.id);
  assert.equal(stripeCreates, 1);
  const orderId = result.order.id;
  const list = async () => (await (await expectStatus('/api/orders?view=active', 200, { session: staff })).json()).orders;
  assert.equal((await list()).some((entry) => entry.id === orderId), false);
  await expectStatus('/api/orders/' + orderId + '/confirm', 410, { method: 'POST', body: {} });
  await expectStatus('/api/orders/' + orderId + '/payment-status', 404, { method: 'POST', body: { checkoutKey: 'b'.repeat(32) } });
  await expectStatus('/api/orders/' + orderId, 422, { session: staff, method: 'PATCH', body: { version: 1, paymentStatus: 'bezahlt' } });
  const intent = [...stripeSessions.values()][0];
  const paid = { ...intent, status: 'succeeded' };
  async function sendEvent(type, object, signed, status) {
    const payload = JSON.stringify({ id: 'evt_synthetic', type, livemode: false, data: { object } });
    const signature = signed ? Stripe.webhooks.generateTestHeaderString({ payload, secret: fixtureWebhookSecret }) : 'ungültig';
    const response = await fetch(base + '/api/orders/stripe-webhook', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature }, body: payload,
    });
    assert.equal(response.status, status);
  }
  await sendEvent('payment_intent.succeeded', paid, false, 400);
  await sendEvent('payment_intent.succeeded', { ...paid, amount: 1 }, true, 400);
  assert.equal((await list()).some((entry) => entry.id === orderId), false);
  await sendEvent('payment_intent.succeeded', paid, true, 200);
  await sendEvent('payment_intent.succeeded', paid, true, 200);
  assert.equal((await list()).some((entry) => entry.id === orderId), true);
  const current = (await (await expectStatus('/api/orders/' + orderId, 200, { session: staff })).json()).order;
  assert.equal(current.paymentStatus, 'bezahlt');
  assert.equal(current.version, 2);
  assert.equal(Object.hasOwn(current, 'checkout'), false);
  await expectStatus('/api/orders/' + orderId, 422, { session: staff, method: 'PATCH', body: { version: 2, status: 'storniert' } });
  const refund = { livemode: false, metadata: paid.metadata, payment_intent: paid.id, amount: 1008, currency: 'eur' };
  await sendEvent('charge.refunded', { ...refund, amount_refunded: 400 }, true, 200);
  await sendEvent('charge.refunded', { ...refund, amount_refunded: 1008 }, true, 200);
  const state = (await (await expectStatus('/api/orders/' + orderId + '/payment-status', 200, {
    method: 'POST', body: { checkoutKey },
  })).json());
  assert.deepEqual(state, { status: 'storniert', paymentStatus: 'erstattet' });
  const failedKey = 'c'.repeat(32);
  const failed = await (await submit({ ...orderBody, checkoutKey: failedKey }, 201)).json();
  const pending = [...stripeSessions.values()].find((entry) => entry.metadata?.order_id === failed.order.id);
  await sendEvent('payment_intent.payment_failed', { ...pending, status: 'requires_payment_method' }, true, 200);
  assert.equal((await list()).some((entry) => entry.id === failed.order.id), false);
  await sendEvent('payment_intent.succeeded', { ...pending, status: 'succeeded' }, true, 200);
  assert.deepEqual((await (await expectStatus('/api/orders/' + failed.order.id + '/payment-status', 200, {
    method: 'POST', body: { checkoutKey: failedKey },
  })).json()), { status: 'neu', paymentStatus: 'bezahlt' });
  const canceledKey = 'd'.repeat(32);
  const canceledBody = { ...orderBody, checkoutKey: canceledKey };
  const canceled = await (await submit(canceledBody, 201)).json();
  const canceledIntent = [...stripeSessions.values()].find((entry) => entry.metadata?.order_id === canceled.order.id);
  await sendEvent('payment_intent.canceled', { ...canceledIntent, status: 'canceled' }, true, 200);
  await sendEvent('payment_intent.canceled', { ...canceledIntent, status: 'canceled' }, true, 200);
  assert.deepEqual((await (await expectStatus('/api/orders/' + canceled.order.id + '/payment-status', 200, {
    method: 'POST', body: { checkoutKey: canceledKey },
  })).json()), { status: 'zahlung_abgebrochen', paymentStatus: 'offen' });
  assert.equal((await (await submit(canceledBody, 409)).json()).restartCheckout, true);

});

test('Lieferung, Mindestwert, Katalog, Öffnungszeiten und parallele Bestellwiederholung', async () => {
  const product = (await getDB()).products.find((item) => item.name === 'Fixture-Warenkorb');
  const body = { mode: 'Lieferung', name: 'Synthetische Lieferung', phone: '01234111999', pay: 'Bar',
    ort: 'Boffzen', street: 'Fixtureweg', hnr: '5', plz: '37691', items: [{ pid: product.id, qty: 6, sel: {} }] };
  const submit = (body, status) => expectStatus('/api/orders', status, { method: 'POST', body });
  await submit({ ...body, ort: 'Unbekannt' }, 400);
  await submit({ ...body, items: [{ pid: product.id, qty: 1 }] }, 400);
  await submit({ ...body, expectedTotal: 1 }, 409);
  await expectStatus('/api/admin/modes', 200, { method: 'POST', session: staff, body: { mode: 'delivery', action: 'off' } });
  await submit(body, 409);
  await expectStatus('/api/admin/modes', 200, { method: 'POST', session: staff, body: { mode: 'delivery', action: 'on' } });
  const future = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + 2 * 86_400_000));
  const setSpecial = (delivery, status = 200) => expectStatus('/api/admin/settings', status, {
    method: 'PUT', session: webmaster, body: { specialHours: { pickup: {}, delivery } },
  });
  await setSpecial({ '2026-02-31': null }, 400);
  await setSpecial({ [future]: null });
  await submit({ ...body, when: future + ' 12:00' }, 409);
  await setSpecial({ [future]: { open: '11:00', close: '13:00' } });
  await submit({ ...body, when: future + ' 15:00' }, 409);
  assert.deepEqual((await (await expectStatus('/api/public/config', 200)).json()).specialHours.delivery[future], { open: '11:00', close: '13:00' });
  await setSpecial({});
  const same = { ...body, checkoutKey: randomBytes(16).toString('hex') };
  const responses = await Promise.all([request('/api/orders', { method: 'POST', body: same }), request('/api/orders', { method: 'POST', body: same })]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  const [{ order }, retry] = await Promise.all(responses.map((response) => response.json()));
  assert.equal(order.id, retry.order.id);
  assert.equal(order.total, 6448);
  assert.equal((await getDB()).orders.filter((item) => item.id === order.id).length, 1);
  await submit({ ...same, street: 'Neu' }, 409);
  const tracking = (token, status) => expectStatus('/api/orders/tracking', status, { method: 'POST', body: { token } });
  await tracking('f'.repeat(64), 404);
  const changes = await Promise.all([15, 20].map((promisedMinutes) => request('/api/orders/' + order.id, {
    method: 'PATCH', session: staff, body: { version: 1, status: 'in_bearbeitung', promisedMinutes },
  })));
  assert.deepEqual(changes.map((item) => item.status).sort(), [200, 409]);
  const publicStatus = await (await tracking(order.trackingToken, 200)).json();
  assert.equal(publicStatus.status, 'in_bearbeitung');
  assert.equal(publicStatus.code, order.code);
  assert.match(publicStatus.promisedAt, /^\d{4}-/);
  assert.equal(publicStatus.address, undefined);
  assert.equal(publicStatus.customer, undefined);
  const config = await (await expectStatus('/api/public/config', 200)).json();
  assert.equal(config.catalog.products.find((item) => item.id === product.id).base, 1000);
  await expectStatus('/api/admin/products/' + product.id, 200, { session: admin, method: 'PATCH', body: { active: false } });
  await submit(body, 400);
  await submit(same, 200);
  assert.equal((await (await expectStatus('/api/public/config', 200)).json()).catalog.products.some((item) => item.id === product.id), false);
  await expectStatus('/api/admin/products/' + product.id, 200, { session: admin, method: 'PATCH', body: { active: true } });
});

async function until(read, predicate) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail('Warteschlangenzustand nicht erreicht');
}

test('Verifizierte Adresse, lokaler SMTP-Fehler, persistenter Versand und Neustart', async () => {
  const settings = { enabled: true, host: 'localhost', port: smtpFixture.port, secure: true,
    user: 'fixture@example.invalid', from: 'fixture@example.invalid', orderEmail: 'orders@example.invalid', pass: 'smtp-fixture-only' };
  const configure = (body) => expectStatus('/api/admin/settings', 200, { method: 'PUT', session: webmaster, body });
  await configure({ smtp: settings, allowPrivateHosts: true });
  const product = (await getDB()).products.find((item) => item.name === 'Fixture-Warenkorb');
  const body = { mode: 'Abholung', name: 'Mail-Testname', email: 'buyer@example.invalid', phone: '01234945612',
    pay: 'Bar', checkoutKey: randomBytes(16).toString('hex'), items: [{ pid: product.id, qty: 1 }] };
  const emailRequest = { email: body.email, checkoutKey: body.checkoutKey };
  await expectStatus('/api/orders/confirm-email', 403, { method: 'POST', session: demo, body: emailRequest });
  await expectStatus('/api/orders', 422, { method: 'POST', body, headers: { Cookie: 'ds_email=buyer%40example.invalid' } });
  await expectStatus('/api/orders/confirm-email', 202, { method: 'POST', body: emailRequest });
  await until(() => Promise.resolve(smtpData), (messages) => messages.some((mail) => mail.includes('/email-bestaetigen#')));
  const content = smtpData.find((mail) => mail.includes('/email-bestaetigen#')).replace(/=\n/g, '');
  const token = content.match(/email-bestaetigen#([a-f0-9]{64})/)[1];
  const verification = await expectStatus('/api/orders/confirm-email', 200, { method: 'POST', body: { token } });
  assert.match(verification.headers.get('set-cookie'), /HttpOnly/i);
  const cookie = verification.headers.get('set-cookie').split(';')[0];
  await expectStatus('/api/orders/confirm-email', 404, { method: 'POST', body: { token } });
  await expectStatus('/api/orders', 422, {
    method: 'POST', body: { ...body, checkoutKey: randomBytes(16).toString('hex') }, headers: { Cookie: cookie },
  });
  let blockedOrderMail;
  let order;
  holdSmtpMessage = (mail, finish, socket) => {
    if (!mail.includes('-1-received@')) return false;
    blockedOrderMail = { finish, socket };
    return true;
  };
  try {
    const response = await expectStatus('/api/orders', 201, { method: 'POST', body, headers: { Cookie: cookie } });
    ({ order } = await response.json());
    await until(() => Promise.resolve(blockedOrderMail), Boolean);
    const urgent = 'urgent-buyer@example.invalid';
    await expectStatus('/api/orders/confirm-email', 202, {
      method: 'POST', body: { email: urgent, checkoutKey: randomBytes(16).toString('hex') },
    });
    await until(() => Promise.resolve(smtpData), (messages) =>
      messages.some((mail) => mail.includes(urgent) && mail.includes('/email-bestaetigen#')));
    assert.equal(blockedOrderMail.socket.destroyed, false);
  } finally {
    holdSmtpMessage = undefined;
    smtpReject = true;
    blockedOrderMail?.finish();
  }
  const mailId = order.id + '-1-received';
  const jobs = async () => (await getDB()).mailQueue;
  const failed = await until(jobs, (entries) => entries?.some((job) => job.id === mailId && job.attempts === 1));
  assert.equal(failed.find((job) => job.id === mailId).state, 'pending');
  assert.match(failed.find((job) => job.id === mailId).payload.html, /Bestellung verfolgen/);
  assert.match(failed.find((job) => job.id === mailId).payload.text, /pro Stück/);
  await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
  const pending = await getDB();
  pending.mailQueue.find((job) => job.id === mailId).dueAt = Date.now();
  await writeDB(pending);
  smtpReject = false;
  await launchNext();
  const completed = await until(jobs, (entries) => entries.some((job) => job.id === mailId && job.state === 'sent'));
  assert.equal(completed.find((job) => job.id === mailId).attempts, 2);
  assert.equal(completed.find((job) => job.id === mailId).payload, undefined);
  const duplicate = smtpData.filter((mail) => mail.includes('ds-' + mailId));
  assert.equal(duplicate.length, 1);
  const overview = await (await expectStatus('/api/admin/mail', 200, { session: admin })).text();
  assert(!overview.includes(body.email));
  assert(!overview.includes(order.trackingToken));
  await expectStatus('/api/admin/mail', 409, { method: 'POST', session: admin, body: { id: mailId } });
  const followup = { ...body, phone: '01234945613', checkoutKey: randomBytes(16).toString('hex') };
  const submit = (body) => request('/api/orders', { method: 'POST', body, headers: { Cookie: cookie } });
  assert.equal((await submit(followup)).status, 422);
  const move = (id, version, status, paymentStatus) => expectStatus('/api/orders/' + id, 200, {
    session: staff, method: 'PATCH', body: { version, status, paymentStatus },
  });
  await move(order.id, 1, 'in_bearbeitung');
  await move(order.id, 2, 'bereit');
  await move(order.id, 3, undefined, 'bezahlt');
  assert.equal((await submit(followup)).status, 422);
  await move(order.id, 4, 'abgeschlossen');

  const delivery = { ...followup, mode: 'Lieferung', ort: 'Boffzen', street: 'Teststraße', hnr: '10', plz: '37691',
    items: [{ pid: product.id, qty: 6 }] };
  const race = await Promise.all([submit(delivery), submit({ ...delivery, checkoutKey: randomBytes(16).toString('hex') })]);
  assert.deepEqual(race.map((response) => response.status).sort(), [201, 422]);
  const { order: second } = await race.find((response) => response.status === 201).json();
  await move(second.id, 1, 'storniert');
  const retry = await submit({ ...followup, checkoutKey: randomBytes(16).toString('hex') });
  assert.equal(retry.status, 422);
  assert.equal((await retry.json()).verifyEmail, true);
  await configure({ smtp: { enabled: false } });
});

test('Browser-Checkout auf Mobilgeräten und Bestellabfertigung auf dem Tablet', {
  skip: !process.env.BROWSER_TEST_MODULE,
}, async () => {
  const { chromium } = await import(process.env.BROWSER_TEST_MODULE);
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const isolate = async (viewport, touch = false) => {
    const context = await browser.newContext({ viewport, hasTouch: touch });
    await context.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(10_000);
    return { page, context };
  };
  try {
    const { page: mobile } = await isolate({ width: 390, height: 844 }, true);
    const ready = mobile.waitForResponse((response) => response.url().endsWith('/api/public/config') && response.ok());
    await mobile.goto(base);
    await ready;
    await mobile.getByRole('button', { name: 'Nur nötige', exact: true }).tap();
    const product = (await getDB()).products.find((item) => item.name === 'Fixture-Warenkorb');
    await mobile.locator('#tiles [data-c=klassik]').tap();
    await mobile.getByRole('button', { name: 'Fixture-Warenkorb wählen' }).tap();
    await mobile.locator('#sheetPanel [data-m=Abholung]').tap();
    await mobile.locator('#sheetPanel [data-act=m-ok]').tap();
    await mobile.locator('#barBottom [data-act=open-cart]').tap();
    try { await mobile.locator('#cartPanel [data-s="2"]').tap(); }
    catch (error) { throw new Error(JSON.stringify({ errors, panel: await mobile.locator('#cartPanel').textContent() }), { cause: error }); }
    const emailField = mobile.getByRole('textbox', { name: 'E-Mail-Adresse' });
    assert((await emailField.boundingBox())?.height >= 44);
    assert.equal(await emailField.getAttribute('aria-describedby'), 'cEmailHint');
    await mobile.locator('#cName').fill('Browser Testabholung');
    await mobile.locator('#cPhone').fill('01234444441');
    await mobile.locator('#toStep3').tap();
    const placed = mobile.waitForResponse((response) => response.url().endsWith('/api/orders') && response.request().method() === 'POST');
    await mobile.getByRole('button', { name: 'Zahlungspflichtig bestellen' }).tap();
    const result = await placed;
    assert.equal(result.status(), 201, result.ok() ? '' : await result.text());
    const { order } = await result.json();
    assert.equal(order.total, product.base + product.deposit);
    await mobile.getByRole('link', { name: 'Aktuellen Status ansehen' }).tap();
    await mobile.getByRole('heading', { name: 'Eingegangen' }).waitFor();
    assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

    const configureMail = (enabled) => expectStatus('/api/admin/settings', 200, {
      method: 'PUT', session: webmaster, body: { smtp: { enabled } },
    });
    await configureMail(true);
    const { page: delivery } = await isolate({ width: 1440, height: 900 });
    const deliveryConfig = delivery.waitForResponse((response) => response.url().endsWith('/api/public/config') && response.ok());
    await delivery.goto(base);
    await deliveryConfig;
    await delivery.getByRole('button', { name: 'Ablehnen', exact: true }).click();
    await delivery.locator('#tiles [data-c=klassik]').click();
    await delivery.getByRole('button', { name: 'Fixture-Warenkorb wählen' }).click();
    await delivery.locator('#sheetPanel [data-m=Lieferung]').click();
    await delivery.locator('#mOrt').selectOption('Boffzen');
    await delivery.locator('#sheetPanel [data-act=m-ok]').click();
    await delivery.getByRole('button', { name: 'Warenkorb öffnen' }).click();
    for (let count = 0; count < 5; count++) await delivery.locator('#cartPanel [data-act=q-inc]').click();
    await delivery.locator('#cartPanel [data-s="2"]').click();
    await delivery.locator('#cStreet').fill('Browserstraße');
    await delivery.locator('#cHnr').fill('12');
    await delivery.locator('#cPlz').fill('37691');
    await delivery.locator('#cName').fill('Browser Testlieferung');
    await delivery.locator('#cPhone').fill('01234444442');
    const browserEmail = 'browser-buyer@example.invalid';
    await delivery.getByRole('textbox', { name: 'E-Mail-Adresse' }).fill(browserEmail);
    await delivery.locator('#toStep3').click();
    const requestedMail = smtpData.length;
    await delivery.getByRole('button', { name: 'Zahlungspflichtig bestellen' }).click();
    await delivery.getByRole('status').filter({ hasText: 'Bestätigungslink angefordert' }).waitFor();
    const findConfirmMail = (messages) => messages.slice(requestedMail)
      .find((message) => message.includes(browserEmail) && message.includes('/email-bestaetigen#'));
    const messages = await until(() => Promise.resolve(smtpData), findConfirmMail);
    const token = findConfirmMail(messages).replace(/=\n/g, '').match(/email-bestaetigen#([a-f0-9]{64})/)[1];
    await delivery.goto(base + '/email-bestaetigen#' + token);
    await delivery.getByRole('button', { name: 'E-Mail-Adresse bestätigen' }).click();
    await delivery.getByRole('link', { name: 'Zurück zur Bestellung' }).click();
    await delivery.getByText(browserEmail, { exact: false }).waitFor();
    const deliveryPlaced = delivery.waitForResponse((response) => response.url().endsWith('/api/orders') && response.request().method() === 'POST');
    await delivery.getByRole('button', { name: 'Zahlungspflichtig bestellen' }).click();
    const deliveryResult = await deliveryPlaced;
    assert.equal(deliveryResult.status(), 201, deliveryResult.ok() ? '' : await deliveryResult.text());
    assert.equal((await deliveryResult.json()).order.total, 6448);
    await delivery.getByRole('link', { name: 'Aktuellen Status ansehen' }).click();
    await delivery.getByRole('heading', { name: 'Eingegangen' }).waitFor();
    await configureMail(false);

    const { page: tablet } = await isolate({ width: 820, height: 1180 }, true);
    await tablet.goto(base + '/admin');
    await tablet.getByLabel('Benutzername').fill('fixture-admin');
    await tablet.getByLabel('Passwort', { exact: true }).fill(accountPassword);
    await tablet.getByRole('button', { name: 'Anmelden' }).tap();
    await tablet.waitForURL('**/admin/dashboard');
    await tablet.goto(base + '/admin/orders');
    const card = tablet.locator('article').filter({ hasText: 'Browser Testabholung' });
    const accept = card.getByRole('button', { name: 'Mit 20 Minuten annehmen' });
    await accept.waitFor();
    const dimensions = await accept.boundingBox();
    assert(dimensions && dimensions.height >= 44 && dimensions.width >= 44);
    await accept.tap();
    await card.getByRole('button', { name: 'Abholbereit', exact: true }).tap();
    await card.getByRole('button', { name: 'Abgeholt', exact: true }).tap();
    await mobile.reload();
    await mobile.getByRole('heading', { name: 'Abgeschlossen' }).waitFor();
    const deliveryCard = tablet.locator('article').filter({ hasText: 'Browser Testlieferung' });
    await deliveryCard.getByRole('button', { name: 'Mit 30 Minuten annehmen' }).tap();
    await deliveryCard.getByRole('button', { name: 'Fahrer unterwegs', exact: true }).tap();
    await deliveryCard.getByRole('button', { name: 'Geliefert', exact: true }).tap();
    await delivery.reload();
    await delivery.getByRole('heading', { name: 'Abgeschlossen' }).waitFor();

    const { page: desktop } = await isolate({ width: 1440, height: 900 });
    let mapRequests = 0;
    await desktop.route(/^https:\/\/www\.google\.com\/maps\?/, (route) => {
      mapRequests++;
      return route.fulfill({ contentType: 'text/html', body: '<p>Lokale Karten-Attrappe</p>' });
    });
    await desktop.goto(base);
    const cookieBanner = desktop.getByRole('region', { name: 'Cookie-Einstellungen' });
    const embeddedMap = desktop.locator('#anfahrt iframe');
    await cookieBanner.waitFor();
    assert.equal(await embeddedMap.count(), 0);
    assert.equal(mapRequests, 0);
    await cookieBanner.getByRole('button', { name: 'Ablehnen', exact: true }).click();
    await desktop.reload();
    await desktop.locator('#anfahrt').getByText('Standort auf der Karte ansehen').waitFor();
    assert.equal(await cookieBanner.count(), 0);
    assert.equal(mapRequests, 0);
    await desktop.goto(base + '/cookies');
    await desktop.getByRole('button', { name: 'Entscheidung bearbeiten' }).click();
    await cookieBanner.getByText('Aktuelle Auswahl: Ablehnen', { exact: true }).waitFor();
    await cookieBanner.getByRole('button', { name: 'Alle erlauben', exact: true }).click();
    await desktop.goto(base);
    await desktop.locator('#anfahrt').scrollIntoViewIfNeeded();
    await embeddedMap.contentFrame().getByText('Lokale Karten-Attrappe').waitFor();
    assert.equal(mapRequests, 1);
    await desktop.locator('footer').getByRole('button', { name: 'Cookie-Einstellungen' }).click();
    await cookieBanner.getByRole('button', { name: 'Nur nötige', exact: true }).click();
    await embeddedMap.waitFor({ state: 'detached' });
    await desktop.reload();
    assert.equal(await embeddedMap.count(), 0);
    assert.equal(mapRequests, 1);
    const categories = desktop.locator('#tiles');
    await categories.locator('.tile.feat').waitFor();
    for (const [width, columns] of [[1440, 5], [820, 3], [390, 2]]) {
      await desktop.setViewportSize({ width, height: 900 });
      const { gridWidth, feature, cards } = await categories.evaluate((grid) => {
        const bounds = (tile) => tile.getBoundingClientRect().toJSON();
        return {
          gridWidth: grid.getBoundingClientRect().width,
          feature: bounds(grid.querySelector('.tile.feat')),
          cards: Array.from(grid.querySelectorAll('.t-main .tile'), bounds),
        };
      });
      assert(Math.abs(feature.width - gridWidth) < 1);
      assert(feature.bottom < cards[0].top);
      assert(cards.slice(0, columns).every((card) => card.top === cards[0].top));
      assert(cards[columns].top > cards[0].top);
    }
    await desktop.setViewportSize({ width: 1440, height: 900 });
    const berlinDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
    const today = berlinDate.format(new Date());
    const holidayOpening = berlinDate.format(new Date(Date.now() + 2 * 86_400_000));
    const vacationEnd = berlinDate.format(new Date(Date.now() + 3 * 86_400_000));
    await expectStatus('/api/admin/settings', 200, {
      method: 'PUT', session: webmaster, body: {
        vacations: [{ from: today, to: vacationEnd, note: 'Wir machen eine kurze Pause.' }],
        specialHours: { pickup: { [holidayOpening]: { open: '14:00', close: '17:00' } }, delivery: {} },
      },
    });
    await desktop.reload();
    await desktop.locator('.hero-hours-notice').getByText('Betriebsurlaub', { exact: true }).waitFor();
    await desktop.locator('#oeffnungszeiten').getByText(/Abholung 14:00–17:00 Uhr/).waitFor();
    await desktop.locator('#oeffnungszeiten').getByText('Wir machen eine kurze Pause.').waitFor();
    assert.equal(await desktop.locator('footer').getByText('Heute geschlossen', { exact: true }).count(), 2);
    await desktop.goto(base + '/impressum');
    await desktop.getByRole('heading', { name: 'Impressum', level: 1 }).waitFor();
    await desktop.locator('footer').getByText('Betriebsurlaub', { exact: true }).waitFor();
    await desktop.getByRole('navigation', { name: 'Rechtliches' }).getByRole('link', { name: 'Datenschutz' }).click();
    await desktop.getByRole('heading', { name: 'Datenschutzerklärung', level: 1 }).waitFor();
    await desktop.getByRole('navigation', { name: 'Rechtliches' }).getByRole('link', { name: 'Cookies' }).click();
    await desktop.getByRole('heading', { name: 'Cookie-Richtlinie', level: 1 }).waitFor();
    assert(await desktop.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const { page: unavailable, context: unavailableContext } = await isolate({ width: 390, height: 844 }, true);
    await unavailableContext.route('**/api/public/config', (route) => route.fulfill({ status: 503, json: { error: 'Testausfall' } }));
    await unavailable.goto(base);
    await unavailable.getByText('Die Speisekarte ist gerade nicht erreichbar.').waitFor();
    assert.equal(await unavailable.locator('#tiles button').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('Defekte Datendatei bleibt bei einem Schreibversuch unverändert', async () => {
  await expectStatus('/api/health', 200);
  const valid = await fs.readFile(dbFile);
  const corrupt = '{"version":1,"users":';
  try {
    await fs.writeFile(dbFile, corrupt, { mode: 0o600 });
    await expectStatus('/api/orders', 500, { method: 'POST', body: { mode: 'Abholung', name: 'Synthetisch', phone: '012345678', email: 'kunde@beispiel.de', items: [{ pid: 'fixture', qty: 1 }] } });
    assert.equal(await fs.readFile(dbFile, 'utf8'), corrupt);
    await expectStatus('/api/health', 503);
  } finally { await fs.writeFile(dbFile, valid, { mode: 0o600 }); }
});

async function startMariaFixture() {
  const installation = process.env.MARIADB_TEST_BASE;
  const temporary = await fs.mkdtemp('/tmp/ds-maria-');
  const data = path.join(temporary, 'data');
  const socket = path.join(temporary, 'db.sock');
  const bootstrap = path.join(installation, 'scripts', 'mariadb-install-db');
  const prepared = spawnSync(bootstrap, ['--no-defaults', '--basedir=' + installation, '--datadir=' + data,
    '--auth-root-authentication-method=normal', '--skip-test-db'], { encoding: 'utf8', timeout: 60_000 });
  if (prepared.status !== 0) {
    await fs.rm(temporary, { recursive: true, force: true });
    assert.fail(prepared.error?.message || prepared.stdout + prepared.stderr);
  }
  const port = await freePort();
  const loopback = await lookup('localhost', { all: true });
  assert(loopback.every(({ address }) => address === '127.0.0.1' || address === '::1'));
  const server = spawn(path.join(installation, 'bin', 'mariadbd'), [
    '--no-defaults', '--basedir=' + installation, '--datadir=' + data, '--socket=' + socket,
    '--port=' + port, '--bind-address=' + loopback[0].address, '--skip-name-resolve',
    '--pid-file=' + path.join(temporary, 'db.pid'), '--tls-version=TLSv1.2,TLSv1.3',
    '--ssl-cert=' + smtpFixture.cert, '--ssl-key=' + path.join(dir, 'localhost.key'),
    '--max-allowed-packet=64M',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let diagnostics = '';
  server.stderr.on('data', (data) => { diagnostics += data.toString(); });
  const sql = (statement) => spawnSync(path.join(installation, 'bin', 'mariadb'), [
    '--no-defaults', '--socket=' + socket, '-uroot', '--batch', '--skip-column-names', '-e', statement,
  ], { encoding: 'utf8', timeout: 5000 });
  const stop = async () => {
    if (server.exitCode === null && server.signalCode === null) await new Promise((resolve) => { server.once('exit', resolve); server.kill(); });
    await fs.rm(temporary, { recursive: true, force: true });
  };
  mariaFixture = { stop };
  for (let attempt = 0; attempt < 120; attempt++) {
    if (sql('SELECT 1').status === 0) break;
    if (server.exitCode !== null || attempt === 119) assert.fail('MariaDB-Fixture startet nicht: ' + diagnostics);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const created = sql("CREATE DATABASE fixture_shop; CREATE USER 'fixture_shop'@'%' IDENTIFIED BY 'fixture-only-123!' REQUIRE SSL; GRANT SELECT, INSERT, UPDATE, CREATE ON fixture_shop.* TO 'fixture_shop'@'%';");
  assert.equal(created.status, 0, created.stderr);
  return { port, sql, stop };
}

test('MariaDB übernimmt den geprüften Datenbestand, danach laufen Schreibzugriffe und Neustarts ohne lokale Daten',
  { skip: !process.env.MARIADB_TEST_BASE }, async () => {
    const maria = await startMariaFixture();
    const migrationEnv = {
      ADMIN_STORE: 'mariadb', DS_MARIADB_HOST: 'localhost', DS_MARIADB_PORT: String(maria.port),
      DS_MARIADB_DATABASE: 'fixture_shop', DS_MARIADB_USER: 'fixture_shop', DS_MARIADB_PASSWORD: 'fixture-only-123!',
      ADMIN_MARIADB_TARGETS: 'localhost:' + maria.port,
    };
    const stopNext = () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
    const dataDir = path.dirname(dbFile);
    const uploadsDir = path.join(dataDir, 'uploads');
    const files = await fs.readdir(uploadsDir);
    assert(files.length > 0);
    const oldAsset = '/img/admin/' + files[0];
    const expectedAsset = Buffer.from(await (await expectStatus(oldAsset, 200)).arrayBuffer());
    const snapshot = await fs.readFile(dbFile);
    const keyFile = path.join(dataDir, '.key');
    await fs.writeFile(keyFile, 'f'.repeat(64), { mode: 0o600 });
    await stopNext();
    await launchNext({ ...migrationEnv, DS_MARIADB_PASSWORD: 'falsches-fixture-passwort' });
    await expectStatus('/api/health', 503);
    assert.deepEqual(await fs.readFile(dbFile), snapshot);
    assert.deepEqual(await fs.readdir(uploadsDir), files);
    await stopNext();
    await launchNext(migrationEnv);
    await expectStatus('/api/health', 200);
    await unlock(webmaster, nextMasterPassword);
    const active = await (await expectStatus('/api/admin/settings', 200, { session: webmaster })).json();
    assert.equal(active.settings.mariadb.activeStore, true);
    assert.equal(active.settings.mariadb.pass, undefined);
    await expectStatus('/api/admin/integrations', 200, { session: webmaster, method: 'POST', body: { kind: 'mariadb' } });
    await expectStatus('/api/admin/settings', 409, { session: webmaster, method: 'PUT', body: { mariadb: { host: 'different.invalid' } } });
    await assert.rejects(fs.stat(dbFile), { code: 'ENOENT' });
    await assert.rejects(fs.stat(keyFile), { code: 'ENOENT' });
    assert.deepEqual(await fs.readdir(uploadsDir), []);
    assert.deepEqual(Buffer.from(await (await expectStatus(oldAsset, 200)).arrayBuffer()), expectedAsset);
    await expectStatus('/api/orders/o_live', 200, { session: admin });
    await expectStatus('/api/orders/o_live', 404, { session: demo });
    const created = await expectStatus('/api/admin/categories', 201, { session: admin, method: 'POST', body: { name: 'MariaDB Speisekarte' } });
    const { category: mariaCategory } = await created.json();
    await expectStatus('/api/admin/categories/' + mariaCategory.id, 403, {
      method: 'PATCH', session: demo, body: { active: false },
    });
    await expectStatus('/api/admin/products', 201, { session: admin, method: 'POST', body: {
      name: 'Nur in MariaDB', sec: mariaCategory.id, base: 1234, groups: [],
    } });
    const video = new FormData();
    video.set('file', new Blob([Buffer.from('0000ftypfixture')], { type: 'video/mp4' }), 'fixture.mp4');
    const upload = await expectStatus('/api/admin/upload', 200, { session: admin, method: 'POST', body: video });
    const { url } = await upload.json();
    const asset = await expectStatus(url, 206, { headers: { Range: 'bytes=-7' } });
    assert.equal(await asset.text(), 'fixture');
    const newProduct = (await (await expectStatus('/api/public/config', 200)).json()).catalog.products.find((product) => product.name === 'Nur in MariaDB');
    const orderBody = { mode: 'Abholung', name: 'MariaDB Testauftrag', phone: '01234998765', pay: 'Bar',
      items: [{ pid: newProduct.id, qty: 1 }], checkoutKey: randomBytes(16).toString('hex') };
    const repeated = await Promise.all([1, 2].map(() => request('/api/orders', { method: 'POST', body: orderBody })));
    assert.deepEqual(repeated.map((response) => response.status).sort(), [200, 201]);
    const [orderA, orderB] = await Promise.all(repeated.map((response) => response.json()));
    assert.equal(orderA.order.id, orderB.order.id);
    const changes = await Promise.all([15, 20].map((promisedMinutes) => request('/api/orders/' + orderA.order.id, {
      method: 'PATCH', session: admin, body: { version: 1, status: 'in_bearbeitung', promisedMinutes },
    })));
    assert.deepEqual(changes.map((response) => response.status).sort(), [200, 409]);
    const stored = maria.sql("SELECT verified, (SELECT COUNT(*) FROM fixture_shop.ds_uploads) FROM fixture_shop.ds_store WHERE id = 1;");
    assert.equal(stored.stdout.trim(), '1\t' + (files.length + 1));
    await stopNext();
    await launchNext(migrationEnv);
    await expectStatus('/api/health', 200);
    const catalog = await (await expectStatus('/api/public/config', 200)).json();
    assert(catalog.catalog.categories.some((category) => category.id === mariaCategory.id && category.name === 'MariaDB Speisekarte'));
    assert(catalog.catalog.products.some((product) => product.name === 'Nur in MariaDB' && product.sec === mariaCategory.id));
    await expectStatus(url, 200);
    await assert.rejects(fs.stat(dbFile), { code: 'ENOENT' });
    assert.deepEqual(await fs.readdir(uploadsDir), []);
    assert.equal((await (await expectStatus('/api/orders/' + orderA.order.id, 200, { session: admin })).json()).order.version, 2);
    if (production) {
      await stopNext();
      await launchNext({ ADMIN_STORE: '' });
      await expectStatus('/api/health', 503);
      await assert.rejects(fs.stat(dbFile), { code: 'ENOENT' });
      await stopNext();
      await launchNext(migrationEnv);
    }
    await maria.stop();
    mariaFixture = undefined;
    await expectStatus('/api/health', 503);
    await assert.rejects(fs.stat(dbFile), { code: 'ENOENT' });
  });
