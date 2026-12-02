const { test, after } = require('node:test');
const assert = require('node:assert');
const { getApp, actor, auth } = require('./helpers/appHarness');

const h = getApp();
after(() => h.stop());

test('GET /tajamo3 serves signup page with Montréal & Laval branding, strict rule, and CSP nonce', async () => {
  const res = await fetch(h.base + '/tajamo3');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /تجمع شباب العرب — مونتريال ولافال/);
  assert.match(html, /ممنوع الحديث في السياسة/);
  assert.match(html, /صفحة إنسانية واجتماعية لمساعدة بعضنا في الغربة/);
  assert.match(html, /<script nonce="[A-Za-z0-9+/=]+">/);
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
  assert.match(csv, /full_name,whatsapp,city,field_skills/);
  assert.match(csv, /أحمد علي/);
});
