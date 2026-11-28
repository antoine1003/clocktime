import { pool, withTx, toIso, toSql, bad, parseRate, rateOut } from './db.js';

export function normalizeUrl(value) {
  if (value == null) return null;
  let url = String(value).trim();
  if (!url) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\//i.test(url)) throw bad('URL invalide (http/https uniquement)');
  if (url.length > 2048) throw bad('URL trop longue');
  return url;
}

export async function resolveTagIds(conn, names) {
  const seen = new Map();
  for (const raw of names || []) {
    const name = String(raw).trim().slice(0, 100);
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  const list = [...seen.values()];
  if (!list.length) return [];
  await conn.query('INSERT IGNORE INTO tags (name) VALUES ?', [list.map((n) => [n])]);
  const [rows] = await conn.query('SELECT id FROM tags WHERE name IN (?)', [list]);
  return rows.map((r) => r.id);
}

export async function setEntryTags(conn, entryId, names) {
  const ids = await resolveTagIds(conn, names);
  await conn.query('DELETE FROM entry_tags WHERE entry_id = ?', [entryId]);
  if (ids.length) await conn.query('INSERT IGNORE INTO entry_tags (entry_id, tag_id) VALUES ?', [ids.map((t) => [entryId, t])]);
}

// Estimation d'un ticket (titre + projet) : partagée par toutes ses sessions. null = suppression.
export function parseEstimate(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 9999) throw bad('Estimation invalide (heures, entre 0 et 9999)');
  return Math.round(n * 100) / 100;
}

export async function setTaskEstimate(conn, title, projectId, hours) {
  const t = String(title ?? '').slice(0, 255);
  if (!t.trim()) return; // pas de ticket sans titre
  const key = projectId ? Number(projectId) : 0;
  if (hours == null) await conn.query('DELETE FROM task_estimates WHERE title = ? AND project_id = ?', [t, key]);
  else await conn.query('INSERT INTO task_estimates (title, project_id, hours) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE hours = VALUES(hours)', [t, key, hours]);
}

const serialize = (r, tags) => ({
  id: r.id,
  title: r.title,
  description: r.description || '',
  url: r.url || '',
  projectId: r.project_id,
  projectName: r.project_name || null,
  projectColor: r.project_color || null,
  hourlyRate: rateOut(r.hourly_rate),
  projectRate: rateOut(r.project_rate),
  estimateHours: r.estimate_hours == null ? null : Number(r.estimate_hours),
  start: toIso(r.start_time),
  end: toIso(r.end_time),
  tags: tags || [],
});

async function loadEntries(where, params, limit = 5000) {
  const [rows] = await pool.query(
    `SELECT e.*, p.name AS project_name, p.color AS project_color, p.hourly_rate AS project_rate, te.hours AS estimate_hours
     FROM entries e LEFT JOIN projects p ON p.id = e.project_id
     LEFT JOIN task_estimates te ON te.title = e.title AND te.project_id = COALESCE(e.project_id, 0)
     WHERE ${where} ORDER BY e.start_time DESC LIMIT ${Number(limit)}`,
    params,
  );
  if (!rows.length) return [];
  const [tagRows] = await pool.query(
    'SELECT et.entry_id, t.id, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id IN (?) ORDER BY t.name',
    [rows.map((r) => r.id)],
  );
  const byEntry = new Map();
  for (const t of tagRows) {
    if (!byEntry.has(t.entry_id)) byEntry.set(t.entry_id, []);
    byEntry.get(t.entry_id).push({ id: t.id, name: t.name });
  }
  return rows.map((r) => serialize(r, byEntry.get(r.id)));
}

const loadOne = async (id) => (await loadEntries('e.id = ?', [id]))[0];

function readFields(body, { partial }) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  if (has('title')) out.title = String(body.title ?? '').slice(0, 255);
  if (has('description')) out.description = body.description ? String(body.description) : null;
  if (has('url')) out.url = normalizeUrl(body.url);
  if (has('projectId')) out.project_id = body.projectId ? Number(body.projectId) : null;
  if (has('hourlyRate')) out.hourly_rate = parseRate(body.hourlyRate);
  if (!partial) {
    out.title ??= '';
  }
  return out;
}

export default async function entriesRoutes(app) {
  app.get('/entries', async (req) => {
    const { from, to, title, projectId } = req.query;
    const conds = ['1=1'];
    const params = [];
    if (title !== undefined) { conds.push('e.title = ?'); params.push(String(title)); }
    if (projectId === 'none') conds.push('e.project_id IS NULL');
    else if (projectId) { conds.push('e.project_id = ?'); params.push(Number(projectId)); }
    if (from) { conds.push('(e.end_time IS NULL OR e.end_time >= ?)'); params.push(toSql(from)); }
    if (to) { conds.push('e.start_time < ?'); params.push(toSql(to)); }
    return loadEntries(conds.join(' AND '), params);
  });

  // Facturation : temps et montant par client / projet / tâche sur une période (tarif de l'entrée, sinon du projet)
  app.get('/billing', async (req) => {
    const { from, to } = req.query;
    if (!from || !to) throw bad('from et to requis');
    const sec = 'TIMESTAMPDIFF(SECOND, e.start_time, COALESCE(e.end_time, UTC_TIMESTAMP()))';
    const rate = 'COALESCE(e.hourly_rate, p.hourly_rate)';
    const [rows] = await pool.query(
      `SELECT p.id AS project_id, p.name AS project_name, p.client, p.color AS project_color, e.title,
              COUNT(*) AS sessions,
              SUM(${sec}) AS seconds,
              SUM(CASE WHEN ${rate} IS NULL THEN 0 ELSE ${sec} END) AS billed_seconds,
              SUM(CASE WHEN ${rate} IS NULL THEN 0 ELSE ${sec} * ${rate} / 3600 END) AS amount,
              MIN(${rate}) AS min_rate, MAX(${rate}) AS max_rate
       FROM entries e LEFT JOIN projects p ON p.id = e.project_id
       WHERE e.start_time >= ? AND e.start_time < ?
       GROUP BY p.id, p.name, p.client, p.color, e.title
       ORDER BY p.client IS NULL, p.client, p.name, e.title`,
      [toSql(from), toSql(to)],
    );
    return rows.map((r) => ({
      projectId: r.project_id,
      projectName: r.project_name,
      client: r.client,
      projectColor: r.project_color,
      title: r.title,
      sessions: Number(r.sessions),
      seconds: Number(r.seconds),
      billedSeconds: Number(r.billed_seconds),
      amount: Number(r.amount || 0),
      minRate: rateOut(r.min_rate),
      maxRate: rateOut(r.max_rate),
    }));
  });

  // Tâches = entrées regroupées par (titre, projet) : temps cumulé sur toutes les sessions
  app.get('/tasks', async (req) => {
    const { q, projectId, from, to } = req.query;
    const conds = ["e.title <> ''"];
    const params = [];
    if (q && q.trim()) {
      const like = '%' + q.trim().replace(/[\\%_]/g, '\\$&') + '%';
      conds.push(`(e.title LIKE ? OR e.description LIKE ? OR e.url LIKE ? OR p.name LIKE ?
        OR EXISTS (SELECT 1 FROM entry_tags x JOIN tags t ON t.id = x.tag_id WHERE x.entry_id = e.id AND t.name LIKE ?))`);
      params.push(like, like, like, like, like);
    }
    if (projectId === 'none') conds.push('e.project_id IS NULL');
    else if (projectId) { conds.push('e.project_id = ?'); params.push(Number(projectId)); }
    const where = conds.join(' AND ');
    // Période : un ticket appartient à la période de sa DERNIÈRE session, avec tout son temps
    const having = [];
    if (from) { having.push('MAX(e.start_time) >= ?'); params.push(toSql(from)); }
    if (to) { having.push('MAX(e.start_time) < ?'); params.push(toSql(to)); }
    const havingSql = having.length ? `HAVING ${having.join(' AND ')}` : '';

    // Mode paginé (écran Tâches) : ?paged=1&limit=&offset=&sort=. Sans paged, liste complète (autocomplétion).
    const paged = req.query.paged === '1';
    const limit = paged ? Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200) : 1000;
    const offset = paged ? Math.max(parseInt(req.query.offset, 10) || 0, 0) : 0;
    // Tri par colonne (?sort=<colonne>&dir=asc|desc)
    const SORT = {
      title: 'e.title', project: 'project_name', sessions: 'sessions', first: 'first_start',
      last: 'last_start', time: 'total_seconds', amount: 'total_amount',
      estimate: 'estimate_hours', variance: 'variance_ratio',
    };
    const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
    const sortKey = SORT[req.query.sort] ? req.query.sort : 'last';
    // Tickets sans estimation toujours en fin de liste quand on trie par estimation / écart
    const nullsLast = sortKey === 'estimate' || sortKey === 'variance' ? 'estimate_hours IS NULL, ' : '';
    const order = `${nullsLast}${SORT[sortKey]} ${dir}, e.title ASC, e.project_id`;
    const secExpr = 'TIMESTAMPDIFF(SECOND, e.start_time, COALESCE(e.end_time, UTC_TIMESTAMP()))';
    const groupSql = `SELECT e.title, e.project_id, p.name AS project_name, p.color AS project_color,
              COUNT(*) AS sessions,
              SUM(${secExpr}) AS total_seconds,
              SUM(${secExpr} * COALESCE(e.hourly_rate, p.hourly_rate, 0) / 3600) AS total_amount,
              MIN(e.start_time) AS first_start, MAX(e.start_time) AS last_start,
              MAX(e.end_time IS NULL) AS running,
              MAX(te.hours) AS estimate_hours,
              SUM(${secExpr}) / (MAX(te.hours) * 3600) AS variance_ratio
       FROM entries e LEFT JOIN projects p ON p.id = e.project_id
       LEFT JOIN task_estimates te ON te.title = e.title AND te.project_id = COALESCE(e.project_id, 0)
       WHERE ${where}
       GROUP BY e.title, e.project_id, p.name, p.color
       ${havingSql}`;
    const [rows] = await pool.query(`${groupSql} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params);

    // Tags uniquement pour les tâches de la page
    let tagRows = [];
    if (rows.length) {
      const pairs = rows.map(() => '(e.title = ? AND e.project_id <=> ?)').join(' OR ');
      const pairParams = rows.flatMap((r) => [r.title, r.project_id]);
      [tagRows] = await pool.query(
        `SELECT e.title, e.project_id, GROUP_CONCAT(DISTINCT t.name ORDER BY t.name SEPARATOR '\n') AS tags
         FROM entries e JOIN entry_tags et ON et.entry_id = e.id JOIN tags t ON t.id = et.tag_id
         WHERE (${pairs}) GROUP BY e.title, e.project_id`,
        pairParams,
      );
    }
    const key = (t, pid) => `${String(t).toLowerCase()}|${pid ?? ''}`;
    const tagMap = new Map(tagRows.map((r) => [key(r.title, r.project_id), r.tags.split('\n')]));
    const items = rows.map((r) => ({
      title: r.title,
      projectId: r.project_id,
      projectName: r.project_name,
      projectColor: r.project_color,
      sessions: Number(r.sessions),
      totalSeconds: Number(r.total_seconds),
      totalAmount: Number(r.total_amount || 0),
      firstStart: toIso(r.first_start),
      lastStart: toIso(r.last_start),
      running: !!Number(r.running),
      estimateHours: r.estimate_hours == null ? null : Number(r.estimate_hours),
      tags: tagMap.get(key(r.title, r.project_id)) || [],
    }));
    if (!paged) return items;

    // Totaux sur l'ensemble du filtre (pas seulement la page affichée)
    const [[t]] = await pool.query(
      `SELECT COUNT(*) AS tasks, COALESCE(SUM(sessions), 0) AS sessions, COALESCE(SUM(total_seconds), 0) AS seconds, COALESCE(SUM(total_amount), 0) AS amount,
              COALESCE(SUM(estimate_hours * 3600), 0) AS est_seconds,
              COALESCE(SUM(CASE WHEN estimate_hours IS NULL THEN 0 ELSE total_seconds END), 0) AS est_spent,
              COUNT(estimate_hours) AS est_tasks
       FROM (${groupSql}) g`,
      params,
    );
    return {
      items,
      total: Number(t.tasks),
      totals: {
        sessions: Number(t.sessions), seconds: Number(t.seconds), amount: Number(t.amount),
        // Bilan d'estimation : uniquement les tickets estimés
        estimatedTasks: Number(t.est_tasks), estimatedSeconds: Number(t.est_seconds), estimatedSpentSeconds: Number(t.est_spent),
      },
    };
  });

  // Estimation d'un ticket (titre + projet), partagée par toutes ses sessions. hours vide = suppression.
  app.put('/tasks/estimate', async (req) => {
    const body = req.body || {};
    const title = String(body.title ?? '').slice(0, 255);
    if (!title.trim()) throw bad('Titre requis');
    const projectKey = body.projectId ? Number(body.projectId) : 0;
    if (!Number.isInteger(projectKey) || projectKey < 0) throw bad('Projet invalide');
    const hours = parseEstimate(body.hours);
    await setTaskEstimate(pool, title, projectKey, hours);
    return { estimateHours: hours };
  });

  // Démarre un chrono immédiatement (les champs sont facultatifs et modifiables ensuite)
  app.post('/entries/start', async (req) => {
    const body = req.body || {};
    const fields = readFields(body, { partial: false });
    // Début rétroactif : « j'ai oublié de lancer, j'ai commencé il y a 1 h »
    let customStart = null;
    if (body.start) {
      if (new Date(body.start).getTime() > Date.now() + 60000) throw bad('Le début ne peut pas être dans le futur');
      customStart = toSql(body.start);
    }
    const id = await withTx(async (conn) => {
      await conn.query('UPDATE entries SET end_time = UTC_TIMESTAMP() WHERE end_time IS NULL');
      const [res] = await conn.query(
        'INSERT INTO entries (title, description, url, project_id, hourly_rate, start_time) VALUES (?, ?, ?, ?, ?, COALESCE(?, UTC_TIMESTAMP()))',
        [fields.title, fields.description ?? null, fields.url ?? null, fields.project_id ?? null, fields.hourly_rate ?? null, customStart],
      );
      if (body.tags) await setEntryTags(conn, res.insertId, body.tags);
      if (body.estimateHours !== undefined) await setTaskEstimate(conn, fields.title, fields.project_id, parseEstimate(body.estimateHours));
      return res.insertId;
    });
    return loadOne(id);
  });

  // Saisie manuelle
  app.post('/entries', async (req) => {
    const body = req.body || {};
    if (!body.start || !body.end) throw bad('start et end requis');
    const start = toSql(body.start);
    const end = toSql(body.end);
    if (end < start) throw bad('La fin doit être après le début');
    const fields = readFields(body, { partial: false });
    const id = await withTx(async (conn) => {
      const [res] = await conn.query(
        'INSERT INTO entries (title, description, url, project_id, hourly_rate, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [fields.title, fields.description ?? null, fields.url ?? null, fields.project_id ?? null, fields.hourly_rate ?? null, start, end],
      );
      if (body.tags) await setEntryTags(conn, res.insertId, body.tags);
      if (body.estimateHours !== undefined) await setTaskEstimate(conn, fields.title, fields.project_id, parseEstimate(body.estimateHours));
      return res.insertId;
    });
    return loadOne(id);
  });

  // Arrête un chrono. Corps facultatif { end } : heure de fin réelle si on a oublié d'arrêter.
  app.post('/entries/:id/stop', async (req) => {
    const entry = await loadOne(req.params.id);
    if (!entry) throw bad('Introuvable', 404);
    if (entry.end) return entry;
    let end = null;
    if (req.body?.end) {
      end = toSql(req.body.end);
      if (end < toSql(entry.start)) throw bad('La fin doit être après le début');
      if (new Date(req.body.end).getTime() > Date.now() + 60000) throw bad('La fin ne peut pas être dans le futur');
    }
    await pool.query('UPDATE entries SET end_time = COALESCE(?, UTC_TIMESTAMP()) WHERE id = ? AND end_time IS NULL', [end, req.params.id]);
    return loadOne(req.params.id);
  });

  // Relance une tâche existante (copie titre, projet, tags, url…)
  app.post('/entries/:id/continue', async (req) => {
    const source = await loadOne(req.params.id);
    if (!source) throw bad('Introuvable', 404);
    const id = await withTx(async (conn) => {
      await conn.query('UPDATE entries SET end_time = UTC_TIMESTAMP() WHERE end_time IS NULL');
      const [res] = await conn.query(
        'INSERT INTO entries (title, description, url, project_id, hourly_rate, start_time) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())',
        [source.title, source.description || null, source.url || null, source.projectId, source.hourlyRate],
      );
      await setEntryTags(conn, res.insertId, source.tags.map((t) => t.name));
      return res.insertId;
    });
    return loadOne(id);
  });

  app.patch('/entries/:id', async (req) => {
    const body = req.body || {};
    const fields = readFields(body, { partial: true });
    const sets = [];
    const params = [];
    for (const [col, val] of Object.entries(fields)) { sets.push(`${col} = ?`); params.push(val); }
    if (body.start !== undefined) { sets.push('start_time = ?'); params.push(toSql(body.start)); }
    if (body.end !== undefined) { sets.push('end_time = ?'); params.push(body.end ? toSql(body.end) : null); }
    await withTx(async (conn) => {
      if (sets.length) {
        const [res] = await conn.query(`UPDATE entries SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
        if (!res.affectedRows) {
          const [exists] = await conn.query('SELECT id FROM entries WHERE id = ?', [req.params.id]);
          if (!exists.length) throw bad('Introuvable', 404);
        }
      }
      if (body.tags !== undefined) await setEntryTags(conn, req.params.id, body.tags);
      const [chk] = await conn.query(
        'SELECT title, project_id, start_time, end_time, start_time > UTC_TIMESTAMP() + INTERVAL 1 MINUTE AS in_future FROM entries WHERE id = ?',
        [req.params.id],
      );
      if (!chk.length) throw bad('Introuvable', 404);
      // Estimation du ticket auquel appartient la session (après un éventuel changement de titre/projet)
      if (body.estimateHours !== undefined) await setTaskEstimate(conn, chk[0].title, chk[0].project_id, parseEstimate(body.estimateHours));
      if (!chk[0].end_time && Number(chk[0].in_future)) throw bad('Le début ne peut pas être dans le futur');
      if (chk[0].end_time && chk[0].end_time < chk[0].start_time) throw bad('La fin doit être après le début');
    });
    return loadOne(req.params.id);
  });

  app.delete('/entries/:id', async (req) => {
    await pool.query('DELETE FROM entries WHERE id = ?', [req.params.id]);
    return { ok: true };
  });
}
