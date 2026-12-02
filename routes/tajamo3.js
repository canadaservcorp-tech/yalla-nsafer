const express = require('express');
const QRCode = require('qrcode');
const supabase = require('../db');
const { authenticate } = require('../lib/auth-mw');
const sec = require('../lib/security');

const router = express.Router();

const ALLOWED_ROLES = new Set(['job_seeker', 'hiring_sharing', 'advice_help', 'activities']);
const ALLOWED_LANGS = new Set(['ar', 'fr', 'en']);

function requireAdmin(req, res) {
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin only', code: 'ERR_FORBIDDEN' });
    return false;
  }
  return true;
}

function escapeCsv(val) {
  const str = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  if (safe.includes(',') || safe.includes('"')) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}

router.get('/config', (_req, res) => {
  res.json({
    ok: true,
    whatsapp_configured: Boolean(process.env.TAJAMO3_WHATSAPP_URL),
    community_name_ar: 'تجمع شباب العرب — مونتريال ولافال',
    community_name_lat: 'Tajamo3 Shabab l 3arab — Montréal & Laval',
  });
});

router.get('/qr.svg', async (req, res) => {
  const defaultTarget = `${(process.env.PUBLIC_URL || 'https://www.yallansafir.com').replace(/\/+$/, '')}/tajamo3`;
  const raw = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  let target = defaultTarget;
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        target = parsed.toString();
      }
    } catch {
      return res.status(400).type('text/plain').send('Invalid URL');
    }
  }
  try {
    const svg = await QRCode.toString(target, { type: 'svg', margin: 2, width: 240 });
    res.set('Cache-Control', 'public, max-age=3600');
    res.type('image/svg+xml').send(svg);
  } catch (err) {
    console.error('tajamo3 qr', err.message);
    res.status(500).type('text/plain').send('QR generation failed');
  }
});

router.post('/join', async (req, res) => {
  const body = req.body || {};
  if (body.bot_field) {
    return res.json({ ok: true, whatsapp_url: process.env.TAJAMO3_WHATSAPP_URL || '' });
  }

  const full_name = sec.clean(body.full_name, 120);
  const whatsapp = sec.clean(body.whatsapp, 40);
  const city = sec.clean(body.city, 60);
  const field_skills = sec.clean(body.field_skills, 200);
  const note = sec.clean(body.note, 400) || null;
  const language = ALLOWED_LANGS.has(body.language) ? body.language : 'ar';
  const consent = body.consent === true || body.consent === 'yes';

  const rawRoles = Array.isArray(body.roles) ? body.roles : [];
  const roles = rawRoles.filter((r) => typeof r === 'string' && ALLOWED_ROLES.has(r));

  if (!full_name || !whatsapp || !city || !field_skills || !consent) {
    return res.status(400).json({ error: 'Missing required fields or consent', code: 'ERR_BAD_INPUT' });
  }

  const { error } = await supabase.from('tajamo3_members').insert({
    full_name,
    whatsapp,
    city,
    field_skills,
    roles,
    note,
    language,
    consent: true,
  });

  if (error) {
    console.error('tajamo3 join insert', error.message);
    return res.status(500).json({ error: 'Could not save registration', code: 'ERR_SERVER' });
  }

  return res.json({
    ok: true,
    whatsapp_url: process.env.TAJAMO3_WHATSAPP_URL || '',
  });
});

router.get('/admin/members', authenticate, sec.requireActiveUser, async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const { data, error } = await supabase
    .from('tajamo3_members')
    .select('id, full_name, whatsapp, city, field_skills, roles, note, language, consent, created_at')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) {
    console.error('tajamo3 admin members', error.message);
    return res.status(500).json({ error: 'Could not load members', code: 'ERR_SERVER' });
  }
  res.json({ ok: true, members: data || [] });
});

router.get('/admin/members.csv', authenticate, sec.requireActiveUser, async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const { data, error } = await supabase
    .from('tajamo3_members')
    .select('created_at, full_name, whatsapp, city, field_skills, roles, note, language, consent')
    .order('created_at', { ascending: false })
    .limit(5000);
  if (error) {
    console.error('tajamo3 admin csv', error.message);
    return res.status(500).json({ error: 'Could not export members', code: 'ERR_SERVER' });
  }

  const headers = ['created_at', 'full_name', 'whatsapp', 'city', 'field_skills', 'roles', 'note', 'language', 'consent'];
  const lines = [headers.join(',')];
  for (const r of data || []) {
    lines.push([
      r.created_at,
      r.full_name,
      r.whatsapp,
      r.city,
      r.field_skills,
      Array.isArray(r.roles) ? r.roles.join(' | ') : '',
      r.note || '',
      r.language || 'ar',
      r.consent ? 'yes' : 'no',
    ].map(escapeCsv).join(','));
  }

  const csv = '\uFEFF' + lines.join('\n') + '\n';
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="tajamo3-montreal-laval-members.csv"');
  res.send(csv);
});

module.exports = router;
