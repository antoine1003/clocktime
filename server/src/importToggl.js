import crypto from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { DateTime } from 'luxon';
import { withTx, bad } from './db.js';
import { setEntryTags } from './entries.js';

// Colonnes de l'export "Detailed report" de Toggl Track (EN + FR)
const ALIASES = {
  project: ['project', 'projet'],
  client: ['client'],
  description: ['description'],
  task: ['task', 'tâche', 'tache'],
  startDate: ['start date', 'date de début', 'date de debut'],
  startTime: ['start time', 'heure de début', 'heure de debut'],
  endDate: ['end date', 'date de fin'],
  endTime: ['end time', 'heure de fin'],
  tags: ['tags', 'étiquettes', 'etiquettes'],
};

const DATE_FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'dd.MM.yyyy', 'MM/dd/yyyy', 'd/M/yyyy'];
const TIME_FORMATS = ['HH:mm:ss', 'H:mm:ss', 'HH:mm', 'H:mm'];

function parseLocal(date, time, zone) {
  for (const df of DATE_FORMATS) {
    for (const tf of TIME_FORMATS) {
      const dt = DateTime.fromFormat(`${date.trim()} ${time.trim()}`, `${df} ${tf}`, { zone });
      if (dt.isValid) return dt.toUTC();
    }
  }
  return null;
}

export default async function importRoutes(app) {
  app.post('/import/toggl', async (req) => {
    const file = await req.file({ limits: { fileSize: 25 * 1024 * 1024 } });
    if (!file) throw bad('Fichier CSV requis');
    const buffer = await file.toBuffer();
    const zone = file.fields.timezone?.value || 'Europe/Paris';
    if (!DateTime.local().setZone(zone).isValid) throw bad('Fuseau horaire invalide');

    let records;
    try {
      records = parse(buffer, {
        columns: (h) => h.map((x) => x.trim().toLowerCase()),
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        delimiter: [',', ';'],
      });
    } catch (e) {
      throw bad(`CSV illisible : ${e.message}`);
    }
    if (!records.length) throw bad('Le fichier est vide');

    const headers = Object.keys(records[0]);
    const col = {};
    for (const [key, names] of Object.entries(ALIASES)) col[key] = headers.find((h) => names.includes(h));
    const missing = ['startDate', 'startTime', 'endDate', 'endTime'].filter((k) => !col[k]);
    if (missing.length) throw bad('Colonnes de dates introuvables : est-ce bien un export "Detailed" de Toggl ?');

    const stats = { total: records.length, imported: 0, skipped: 0, projectsCreated: 0, errors: [] };

    await withTx(async (conn) => {
      const projects = new Map();
      const [existing] = await conn.query('SELECT id, name FROM projects');
      existing.forEach((p) => projects.set(p.name.toLowerCase(), p.id));

      const palette = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#06b6d4', '#8b5cf6', '#ef4444', '#84cc16'];

      for (const [i, row] of records.entries()) {
        const line = i + 2;
        const start = parseLocal(row[col.startDate] || '', row[col.startTime] || '', zone);
        const end = parseLocal(row[col.endDate] || '', row[col.endTime] || '', zone);
        if (!start || !end) { stats.errors.push(`Ligne ${line} : date invalide`); continue; }
        if (end < start) { stats.errors.push(`Ligne ${line} : fin avant début`); continue; }

        const projectName = (row[col.project] || '').trim();
        let projectId = null;
        if (projectName) {
          projectId = projects.get(projectName.toLowerCase());
          if (!projectId) {
            const [res] = await conn.query('INSERT INTO projects (name, client, color) VALUES (?, ?, ?)', [
              projectName.slice(0, 190),
              (row[col.client] || '').trim().slice(0, 190) || null,
              palette[projects.size % palette.length],
            ]);
            projectId = res.insertId;
            projects.set(projectName.toLowerCase(), projectId);
            stats.projectsCreated++;
          }
        }

        const title = (row[col.description] || '').trim().slice(0, 255);
        const task = col.task ? (row[col.task] || '').trim() : '';
        const startSql = start.toFormat('yyyy-LL-dd HH:mm:ss');
        const endSql = end.toFormat('yyyy-LL-dd HH:mm:ss');
        const key = crypto.createHash('sha1').update(`${startSql}|${endSql}|${title}|${projectName}`).digest('hex');

        const [res] = await conn.query(
          'INSERT IGNORE INTO entries (title, description, project_id, start_time, end_time, import_key) VALUES (?, ?, ?, ?, ?, ?)',
          [title, task || null, projectId, startSql, endSql, key],
        );
        if (!res.affectedRows) { stats.skipped++; continue; }
        stats.imported++;

        const tags = col.tags ? (row[col.tags] || '').split(',').map((t) => t.trim()).filter(Boolean) : [];
        if (tags.length) await setEntryTags(conn, res.insertId, tags);
      }
    });

    stats.errors = stats.errors.slice(0, 25);
    return stats;
  });
}
