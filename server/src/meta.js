import { pool, bad, parseRate, rateOut } from './db.js';

const color = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : undefined);

export default async function metaRoutes(app) {
  // ---- Projets ----
  app.get('/projects', async () => {
    const [rows] = await pool.query(
      `SELECT p.id, p.name, p.client, p.color, p.archived, p.hourly_rate,
              (SELECT COUNT(*) FROM entries e WHERE e.project_id = p.id) AS entryCount
       FROM projects p ORDER BY p.archived, p.name`,
    );
    return rows.map(({ hourly_rate, ...r }) => ({ ...r, hourlyRate: rateOut(hourly_rate), archived: !!r.archived }));
  });

  app.post('/projects', async (req) => {
    const { name, client, color: c, hourlyRate } = req.body || {};
    if (!name || !String(name).trim()) throw bad('Nom requis');
    try {
      const [res] = await pool.query('INSERT INTO projects (name, client, color, hourly_rate) VALUES (?, ?, ?, ?)', [
        String(name).trim().slice(0, 190), client ? String(client).slice(0, 190) : null, color(c) || '#6366f1', parseRate(hourlyRate),
      ]);
      return { id: res.insertId };
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw bad('Ce projet existe déjà', 409);
      throw e;
    }
  });

  app.patch('/projects/:id', async (req) => {
    const b = req.body || {};
    const sets = []; const params = [];
    if (b.name !== undefined) { if (!String(b.name).trim()) throw bad('Nom requis'); sets.push('name = ?'); params.push(String(b.name).trim().slice(0, 190)); }
    if (b.client !== undefined) { sets.push('client = ?'); params.push(b.client ? String(b.client).slice(0, 190) : null); }
    if (b.color !== undefined && color(b.color)) { sets.push('color = ?'); params.push(b.color); }
    if (b.hourlyRate !== undefined) { sets.push('hourly_rate = ?'); params.push(parseRate(b.hourlyRate)); }
    if (b.archived !== undefined) { sets.push('archived = ?'); params.push(b.archived ? 1 : 0); }
    if (sets.length) {
      try { await pool.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]); }
      catch (e) { if (e.code === 'ER_DUP_ENTRY') throw bad('Ce projet existe déjà', 409); throw e; }
    }
    return { ok: true };
  });

  app.delete('/projects/:id', async (req) => {
    await pool.query('DELETE FROM projects WHERE id = ?', [req.params.id]);
    return { ok: true };
  });

  // ---- Tags ----
  app.get('/tags', async () => {
    const [rows] = await pool.query(
      'SELECT t.id, t.name, (SELECT COUNT(*) FROM entry_tags et WHERE et.tag_id = t.id) AS entryCount FROM tags t ORDER BY t.name',
    );
    return rows;
  });

  app.patch('/tags/:id', async (req) => {
    const name = String(req.body?.name || '').trim().slice(0, 100);
    if (!name) throw bad('Nom requis');
    try { await pool.query('UPDATE tags SET name = ? WHERE id = ?', [name, req.params.id]); }
    catch (e) { if (e.code === 'ER_DUP_ENTRY') throw bad('Ce tag existe déjà', 409); throw e; }
    return { ok: true };
  });

  app.delete('/tags/:id', async (req) => {
    await pool.query('DELETE FROM tags WHERE id = ?', [req.params.id]);
    return { ok: true };
  });
}
