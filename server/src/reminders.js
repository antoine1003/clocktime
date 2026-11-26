import { pool, toIso, bad } from './db.js';

const cfg = () => ({
  token: process.env.TELEGRAM_BOT_TOKEN || '',
  chatId: process.env.TELEGRAM_CHAT_ID || '',
  api: process.env.TELEGRAM_API_BASE || 'https://api.telegram.org',
  afterHours: Number(process.env.REMINDER_AFTER_HOURS ?? 3),
  repeatHours: Number(process.env.REMINDER_REPEAT_HOURS ?? 2),
  appUrl: process.env.APP_URL || '',
});

export const telegramConfigured = () => {
  const c = cfg();
  return Boolean(c.token && c.chatId);
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const fmtDuration = (ms) => {
  const min = Math.floor(ms / 60000);
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
};

// Envoie un message via l'API Bot Telegram (le token n'est jamais journalisé)
export async function sendTelegram(text) {
  const c = cfg();
  const res = await fetch(`${c.api}/bot${c.token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: c.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Telegram a répondu ${res.status}${body.description ? ` : ${body.description}` : ''}`);
  }
}

const sent = new Map();   // id de l'entrée -> date du dernier rappel
const failed = new Map(); // id de l'entrée -> date du dernier échec (on réessaie après 10 min)

async function check(log) {
  const c = cfg();
  const [rows] = await pool.query(
    `SELECT e.id, e.title, e.start_time, p.name AS project_name
     FROM entries e LEFT JOIN projects p ON p.id = e.project_id
     WHERE e.end_time IS NULL`,
  );
  const now = Date.now();
  const live = new Set(rows.map((r) => r.id));
  for (const map of [sent, failed]) for (const id of map.keys()) if (!live.has(id)) map.delete(id);

  for (const r of rows) {
    const elapsed = now - Date.parse(toIso(r.start_time));
    if (elapsed < c.afterHours * 3600000) continue;
    const last = sent.get(r.id);
    const due = last === undefined || (c.repeatHours > 0 && now - last >= c.repeatHours * 3600000);
    if (!due) continue;
    if (failed.has(r.id) && now - failed.get(r.id) < 600000) continue;

    const lines = [
      '⏱ <b>Chrono toujours en cours</b>',
      `« ${esc(r.title || '(sans titre)')} »${r.project_name ? ` · ${esc(r.project_name)}` : ''}`,
      `Démarré il y a ${fmtDuration(elapsed)}. Pense à l'arrêter si tu as fini.`,
    ];
    if (c.appUrl) lines.push(esc(c.appUrl));
    try {
      await sendTelegram(lines.join('\n'));
      sent.set(r.id, now);
      failed.delete(r.id);
    } catch (e) {
      failed.set(r.id, now);
      log.error(`Rappel Telegram impossible : ${e.message}`);
    }
  }
}

export function startReminders(log) {
  const c = cfg();
  if (!telegramConfigured() || !(c.afterHours > 0)) {
    log.info('Rappels Telegram désactivés (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, REMINDER_AFTER_HOURS)');
    return;
  }
  log.info(`Rappels Telegram activés : après ${c.afterHours} h, puis toutes les ${c.repeatHours} h`);
  const run = () => check(log).catch((e) => log.error(`Vérification des rappels : ${e.message}`));
  setTimeout(run, 5000).unref();
  setInterval(run, 60000).unref();
}

export default async function reminderRoutes(app) {
  app.get('/reminders/status', async () => {
    const c = cfg();
    return { configured: telegramConfigured(), afterHours: c.afterHours, repeatHours: c.repeatHours };
  });

  app.post('/reminders/test', async () => {
    if (!telegramConfigured()) throw bad('Telegram non configuré (TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID)');
    try {
      await sendTelegram('✅ <b>Clocktime</b> : les notifications Telegram fonctionnent.');
    } catch (e) {
      throw bad(e.message, 502);
    }
    return { ok: true };
  });
}
