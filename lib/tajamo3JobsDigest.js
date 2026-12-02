'use strict';

const email = require('./email');

const TAJAMO3_URL = process.env.TAJAMO3_PUBLIC_URL || 'https://tajamo3-montreal-laval.up.railway.app';
const MAX_DIGEST_JOBS = 15;

const GRAND_MONTREAL_CITIES = [
  'montreal', 'montreal-nord', 'montreal-est', 'montreal-ouest',
  'laval', 'chomedey', 'sainte-dorothee', 'fabreville', 'vimont', 'auteuil', 'duvernay', 'pont-viau',
  'longueuil', 'brossard', 'boucherville', 'saint-lambert', 'saint-hubert', 'greenfield park',
  'la prairie', 'candiac', 'chateauguay', 'saint-constant', 'sainte-julie', 'beloeil', 'chambly',
  'varennes', 'saint-bruno', 'carignan', 'delson', 'sainte-catherine', 'saint-philippe', 'mercier',
  'terrebonne', 'blainville', 'repentigny', 'mascouche', 'boisbriand', 'rosemere', 'sainte-therese',
  'saint-eustache', 'deux-montagnes', 'mirabel', 'lorraine', 'bois-des-filion', 'charlemagne',
  'assomption', 'oka', 'sainte-marthe-sur-le-lac', 'saint-jerome', 'saint-lin',
  'vaudreuil', 'ile-perrot', 'pincourt', 'hudson', 'saint-lazare', 'notre-dame-de-l-ile-perrot',
  'westmount', 'outremont', 'verdun', 'lasalle', 'lachine', 'saint-laurent', 'anjou', 'ahuntsic',
  'rosemont', 'cote-saint-luc', 'dorval', 'pointe-claire', 'kirkland', 'beaconsfield',
  'dollard-des-ormeaux', 'pierrefonds', 'roxboro', 'hampstead', 'mont-royal', 'town of mount royal',
  'senneville', 'sainte-anne-de-bellevue', 'baie-d-urfe', 'ile-bizard', 'rive-sud', 'rive-nord',
  'grand montreal', 'greater montreal',
];

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isGrandMontreal(job) {
  if (!job || job.source_type === 'seed_demo') return false;
  const country = norm(job.country);
  // Reject non-Canada rows (e.g. Laval, France or Montreal, Wisconsin).
  if (country && !country.includes('canada') && !country.includes('quebec') && country !== 'ca') {
    return false;
  }
  const cityRaw = [
    job.city,
    job.raw && job.raw.location && job.raw.location.display_name,
    job.raw && typeof job.raw.location === 'string' ? job.raw.location : '',
  ].filter(Boolean).join(' ');
  const city = norm(cityRaw);
  if (!city) return false;
  return GRAND_MONTREAL_CITIES.some((token) => {
    const re = new RegExp(`(^|[^a-z])${token.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}([^a-z]|$)`);
    return re.test(city);
  });
}

function formatWhatsAppDigest(jobs, dateObj = new Date()) {
  const list = (jobs || []).filter(isGrandMontreal).slice(0, MAX_DIGEST_JOBS);
  if (!list.length) return '';
  const dateLabel = dateObj.toISOString().slice(0, 10);
  const lines = [
    `*فرص عمل جديدة اليوم — Grand Montréal (${dateLabel})*`,
    `*Nouvelles offres d'emploi — Grand Montréal*`,
    '',
  ];
  list.forEach((j, idx) => {
    const num = idx + 1;
    const title = String(j.title || '').trim();
    const employer = j.employer ? ` — ${String(j.employer).trim()}` : '';
    const city = j.city ? ` (${String(j.city).trim()})` : '';
    const salary = j.salary_note ? ` | ${String(j.salary_note).trim()}` : '';
    lines.push(`${num}. *${title}*${employer}${city}${salary}`);
    if (j.source_url) lines.push(`   ${String(j.source_url).trim()}`);
  });
  lines.push('');
  lines.push(`تجمع شباب العرب — مونتريال ولافال (انضم أو شارك مع صديق):`);
  lines.push(TAJAMO3_URL);
  return lines.join('\n');
}

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendDigest(rows, opts = {}) {
  const gmJobs = (rows || []).filter(isGrandMontreal).slice(0, MAX_DIGEST_JOBS);
  if (!gmJobs.length) return { ok: true, count: 0, channels: [] };

  const text = formatWhatsAppDigest(gmJobs);
  const shareUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  const channels = [];

  // 1) Whapi.cloud direct WhatsApp Group post
  const whapiToken = process.env.WHAPI_TOKEN;
  const waGroupId = process.env.TAJAMO3_WA_GROUP_ID;
  if (whapiToken && waGroupId) {
    try {
      const r = await fetch('https://gate.whapi.cloud/messages/text', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${whapiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ to: waGroupId, body: text }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) channels.push('whapi');
      else console.error('tajamo3Digest whapi:', r.status, await r.text());
    } catch (e) {
      console.error('tajamo3Digest whapi error:', e.message);
    }
  }

  // 2) Green API direct WhatsApp Group post
  const greenId = process.env.GREEN_API_ID;
  const greenToken = process.env.GREEN_API_TOKEN;
  if (greenId && greenToken && waGroupId) {
    try {
      const url = `https://api.green-api.com/waInstance${encodeURIComponent(greenId)}/sendMessage/${encodeURIComponent(greenToken)}`;
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: waGroupId, message: text }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) channels.push('green-api');
      else console.error('tajamo3Digest green-api:', r.status, await r.text());
    } catch (e) {
      console.error('tajamo3Digest green-api error:', e.message);
    }
  }

  // 3) Generic webhook (Make / Zapier / n8n / Evolution API)
  const webhookUrl = process.env.TAJAMO3_WA_WEBHOOK_URL;
  if (webhookUrl) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.TAJAMO3_WA_WEBHOOK_SECRET) {
        headers.Authorization = `Bearer ${process.env.TAJAMO3_WA_WEBHOOK_SECRET}`;
      }
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          zone: 'Grand Montréal',
          count: gmJobs.length,
          text,
          whatsapp_share_url: shareUrl,
          jobs: gmJobs.map((j) => ({
            title: j.title,
            employer: j.employer,
            city: j.city,
            salary_note: j.salary_note,
            source_url: j.source_url,
            posted_at: j.posted_at,
          })),
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (r.ok) channels.push('webhook');
      else console.error('tajamo3Digest webhook:', r.status, await r.text());
    } catch (e) {
      console.error('tajamo3Digest webhook error:', e.message);
    }
  }

  // 4) Daily admin email with 1-tap WhatsApp forward button
  const digestEmail = opts.emailTo || process.env.TAJAMO3_DIGEST_EMAIL || process.env.ADMIN_EMAIL || '';
  if (digestEmail) {
    try {
      const itemsHtml = gmJobs.map((j) => (
        `<li style="margin-bottom:8px"><strong>${escHtml(j.title)}</strong>`
        + (j.employer ? ` — ${escHtml(j.employer)}` : '')
        + (j.city ? ` (${escHtml(j.city)})` : '')
        + (j.source_url ? ` — <a href="${escHtml(j.source_url)}">Apply</a>` : '')
        + '</li>'
      )).join('');
      const html = `
        <div style="font-family:system-ui,sans-serif;max-width:640px;margin:0 auto;color:#0f172a">
          <h2 style="color:#0f766e">Tajamo3 Shabab l 3arab — Grand Montréal (${gmJobs.length} new jobs)</h2>
          <p><a href="${escHtml(shareUrl)}" style="display:inline-block;background:#25d366;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">1-Tap Share to WhatsApp Group</a></p>
          <ol>${itemsHtml}</ol>
          <pre style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;white-space:pre-wrap;font-size:13px">${escHtml(text)}</pre>
        </div>
      `;
      await email.sendEmail(
        digestEmail,
        `Tajamo3 Grand Montréal: ${gmJobs.length} new job(s) today`,
        html
      );
      channels.push('email');
    } catch (e) {
      console.error('tajamo3Digest email error:', e.message);
    }
  }

  return { ok: true, count: gmJobs.length, channels, text, whatsapp_share_url: shareUrl };
}

module.exports = {
  isGrandMontreal,
  formatWhatsAppDigest,
  sendDigest,
  GRAND_MONTREAL_CITIES,
  MAX_DIGEST_JOBS,
};
