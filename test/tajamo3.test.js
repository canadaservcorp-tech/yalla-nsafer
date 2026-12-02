const { test, after } = require('node:test');
const assert = require('node:assert');
const { getApp, actor, auth } = require('./helpers/appHarness');

const h = getApp();
after(() => h.stop());

test('GET /tajamo3 serves signup page with Montréal & Laval branding, strict rule, zero Yalla Nsafer branding, and CSP nonce', async () => {
  const res = await fetch(h.base + '/tajamo3');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /تجمع شباب العرب — مونتريال ولافال/);
  assert.match(html, /ممنوع الحديث في السياسة/);
  assert.match(html, /صفحة إنسانية واجتماعية لمساعدة بعضنا في الغربة/);
  assert.doesNotMatch(html, /Yalla Nsafer/i);
  assert.match(html, /<script nonce="[A-Za-z0-9+/=]+">/);
});

test('Dedicated tajamo3 host serves signup on / and allows CORS POST from tajamo3 origin', async () => {
  const res = await fetch(h.base + '/', {
    headers: { 'X-Forwarded-Host': 'tajamo3-montreal-laval.up.railway.app' },
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /تجمع شباب العرب — مونتريال ولافال/);
  assert.doesNotMatch(html, /Yalla Nsafer/i);

  const post = await fetch(h.base + '/api/tajamo3/join', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://tajamo3-montreal-laval.up.railway.app',
    },
    body: JSON.stringify({
      full_name: 'Karim Test',
      email: 'karim@example.com',
      whatsapp: '+1 514 555 0100',
      city: 'Montréal',
      field_skills: 'Driver',
      roles: ['job_seeker'],
      language: 'fr',
      consent: true,
    }),
  });
  assert.equal(post.status, 200);
});

test('GET /tajamo3/flyer and /api/tajamo3/qr.svg return 200', async () => {
  const flyer = await fetch(h.base + '/tajamo3/flyer');
  assert.equal(flyer.status, 200);
  const qr = await fetch(h.base + '/api/tajamo3/qr.svg?url=' + encodeURIComponent('https://www.yallansafir.com/tajamo3'));
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type') || '', /image\/svg\+xml/);
  const svg = await qr.text();
  assert.match(svg, /<svg/);
});

test('POST /api/tajamo3/join validates required fields and saves member', async () => {
  const bad = await fetch(h.base + '/api/tajamo3/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Karim', consent: false }),
  });
  assert.equal(bad.status, 400);

  const ok = await fetch(h.base + '/api/tajamo3/join', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: 'أحمد علي',
      email: 'ahmed@example.com',
      whatsapp: '+1 514 555 0199',
      city: 'Laval',
      field_skills: 'Electrician',
      roles: ['job_seeker', 'activities', 'invalid_role'],
      note: 'Available immediately',
      language: 'ar',
      consent: true,
    }),
  });
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.ok, true);
  assert.equal(typeof data.whatsapp_url, 'string');
});

test('GET /api/tajamo3/admin/members.csv is restricted to admin only', async () => {
  const unauth = await fetch(h.base + '/api/tajamo3/admin/members.csv');
  assert.equal(unauth.status, 401);

  const memberTok = actor(h, { id: 901, role: 'seeker' });
  const nonAdmin = await fetch(h.base + '/api/tajamo3/admin/members.csv', {
    headers: auth(memberTok),
  });
  assert.equal(nonAdmin.status, 403);

  const adminTok = actor(h, { id: 902, role: 'admin' });
  h.mock.__set('tajamo3_members', {
    data: [{
      created_at: '2026-12-02T13:00:00Z',
      full_name: 'أحمد علي',
      email: 'ahmed@example.com',
      whatsapp: '+1 514 555 0199',
      city: 'Laval',
      field_skills: 'Electrician',
      roles: ['job_seeker', 'activities'],
      note: 'Available immediately',
      language: 'ar',
      consent: true,
    }],
    error: null,
  });

  const adminRes = await fetch(h.base + '/api/tajamo3/admin/members.csv', {
    headers: auth(adminTok),
  });
  assert.equal(adminRes.status, 200);
  const csv = await adminRes.text();
  assert.match(csv, /full_name,email,whatsapp,city,field_skills/);
  assert.match(csv, /ahmed@example\.com/);
  assert.match(csv, /أحمد علي/);
});

test('Grand Montréal daily jobs digest filters strictly to Grand Montréal (Canada) and formats WhatsApp message', async () => {
  const digest = require('../lib/tajamo3JobsDigest');
  const nowIso = new Date().toISOString();
  const sample = [
    { id: 1, title: 'Software Engineer', employer: 'MTL Tech', country: 'Canada', city: 'Montréal, QC', source_type: 'licensed_api', status: 'active', posted_at: nowIso, source_url: 'https://example.com/1' },
    { id: 2, title: 'Électricien', employer: 'Laval Elec', country: 'Canada', city: 'Laval, QC', source_type: 'licensed_api', status: 'active', posted_at: nowIso, source_url: 'https://example.com/2' },
    { id: 3, title: 'Warehouse Lead', employer: 'RiveSud Co', country: 'Canada', city: 'Longueuil, QC', source_type: 'licensed_api', status: 'active', posted_at: nowIso, source_url: 'https://example.com/3' },
    { id: 4, title: 'Boulanger', employer: 'Laval France', country: 'France', city: 'Laval', source_type: 'licensed_api', status: 'active', posted_at: nowIso, source_url: 'https://example.com/4' },
    { id: 5, title: 'Analyst', employer: 'Toronto Corp', country: 'Canada', city: 'Toronto, ON', source_type: 'licensed_api', status: 'active', posted_at: nowIso, source_url: 'https://example.com/5' },
    { id: 6, title: 'Fake Demo', employer: 'Seed', country: 'Canada', city: 'Montréal, QC', source_type: 'seed_demo', status: 'active', posted_at: nowIso, source_url: 'https://example.com/6' },
  ];

  const matched = sample.filter(digest.isGrandMontreal);
  assert.deepEqual(matched.map((j) => j.id), [1, 2, 3]);

  const msg = digest.formatWhatsAppDigest(sample);
  assert.match(msg, /Grand Montréal/);
  assert.match(msg, /Software Engineer/);
  assert.match(msg, /Laval, QC/);
  assert.match(msg, /Longueuil, QC/);
  assert.doesNotMatch(msg, /Laval France|Toronto Corp|Fake Demo|yallansafir|Yalla Nsafer/i);

  h.mock.__set('jobs', { data: sample, error: null });
  const r = await fetch(h.base + '/api/tajamo3/jobs/daily');
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.ok, true);
  assert.equal(body.count, 3);
  assert.match(body.whatsapp_share_url, /^https:\/\/wa\.me\/\?text=/);
});
