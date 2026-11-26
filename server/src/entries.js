import { pool, withTx, toIso, toSql, bad } from './db.js';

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

const serialize = (r, tags) => ({
  id: r.id,
  title: r.title,
  description: r.description || '',
  url: r.url || '',
  projectId: r.project_id,
  projectName: r.project_name || null,
  projectColor: r.project_color || null,
  start: toIso(r.start_time),
  end: toIso(r.end_time),
  tags: tags || [],
});

async function loadEntries(where, params, limit = 5000) {
  const [rows] = await pool.query(
    `SELECT e.*, p.name AS project_name, p.color AS project_color
     FROM entries e LEFT JOIN projects p ON p.id = e.project_id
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

  // Tâches = entrées regroupées par (titre, projet) : temps cumulé sur toutes les sessions
  app.get('/tasks', async (req) => {
    const { q, projectId, from } = req.query;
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
    if (from) { conds.push('e.start_time >= ?'); params.push(toSql(from)); }
    const where = conds.join(' AND ');

    const [rows] = await pool.query(
      `SELECT e.title, e.project_id, p.name AS project_name, p.color AS project_color,
              COUNT(*) AS sessions,
              SUM(TIMESTAMPDIFF(SECOND, e.start_time, COALESCE(e.end_time, UTC_TIMESTAMP()))) AS total_seconds,
              MIN(e.start_time) AS first_start, MAX(e.start_time) AS last_start,
              MAX(e.end_time IS NULL) AS running
       FROM entries e LEFT JOIN projects p ON p.id = e.project_id
       WHERE ${where}
       GROUP BY e.title, e.project_id, p.name, p.color
       ORDER BY last_start DESC LIMIT 1000`,
      params,
    );
    const [tagRows] = await pool.query(
      `SELECT e.title, e.project_id, GROUP_CONCAT(DISTINCT t.name ORDER BY t.name SEPARATOR '\n') AS tags
       FROM entries e LEFT JOIN projects p ON p.id = e.project_id
       JOIN entry_tags et ON et.entry_id = e.id JOIN tags t ON t.id = et.tag_id
       WHERE ${where} GROUP BY e.title, e.project_id`,
      params,
    );
    const key = (t, pid) => `${String(t).toLowerCase()}|${pid ?? ''}`;
    const tagMap = new Map(tagRows.map((r) => [key(r.title, r.project_id), r.tags.split('\n')]));
    return rows.map((r) => ({
      title: r.title,
      projectId: r.project_id,
      projectName: r.project_name,
      projectColor: r.project_color,
      sessions: Number(r.sessions),
      totalSeconds: Number(r.total_seconds),
      firstStart: toIso(r.first_start),
      lastStart: toIso(r.last_start),
      running: !!Number(r.running),
      tags: tagMap.get(key(r.title, r.project_id)) || [],
    }));
  });

  // Démarre un chrono immédiatement (les champs sont facultatifs et modifiables ensuite)
  app.post('/entries/start', async (req) => {
    const body = req.body || {};
    const fields = readFields(body, { partial: false });
    const id = await withTx(async (conn) => {
      await conn.query('UPDATE entries SET end_time = UTC_TIMESTAMP() WHERE end_time IS NULL');
      const [res] = await conn.query(
        'INSERT INTO entries (title, description, url, project_id, start_time) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
        [fields.title, fields.description ?? null, fields.url ?? null, fields.project_id ?? null],
      );
      if (body.tags) await setEntryTags(conn, res.insertId, body.tags);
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
        'INSERT INTO entries (title, description, url, project_id, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)',
        [fields.title, fields.description ?? null, fields.url ?? null, fields.project_id ?? null, start, end],
      );
      if (body.tags) await setEntryTags(conn, res.insertId, body.tags);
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
        'INSERT INTO entries (title, description, url, project_id, start_time) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())',
        [source.title, source.description || null, source.url || null, source.projectId],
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
      const [chk] = await conn.query('SELECT start_time, end_time FROM entries WHERE id = ?', [req.params.id]);
      if (!chk.length) throw bad('Introuvable', 404);
      if (chk[0].end_time && chk[0].end_time < chk[0].start_time) throw bad('La fin doit être après le début');
    });
    return loadOne(req.params.id);
  });

  app.delete('/entries/:id', async (req) => {
    await pool.query('DELETE FROM entries WHERE id = ?', [req.params.id]);
    return { ok: true };
  });
}
