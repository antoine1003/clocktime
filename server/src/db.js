import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'clocktime',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'clocktime',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  charset: 'utf8mb4',
});

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS projects (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(190) NOT NULL UNIQUE,
    client VARCHAR(190) NULL,
    color VARCHAR(7) NOT NULL DEFAULT '#6366f1',
    archived TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS tags (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS entries (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(255) NOT NULL DEFAULT '',
    description TEXT NULL,
    url VARCHAR(2048) NULL,
    project_id INT UNSIGNED NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NULL,
    import_key CHAR(40) NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_start (start_time),
    INDEX idx_end (end_time),
    INDEX idx_project (project_id),
    CONSTRAINT fk_entries_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS entry_tags (
    entry_id INT UNSIGNED NOT NULL,
    tag_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (entry_id, tag_id),
    CONSTRAINT fk_et_entry FOREIGN KEY (entry_id) REFERENCES entries(id) ON DELETE CASCADE,
    CONSTRAINT fk_et_tag FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Estimation d'un ticket (= toutes les sessions de même titre + projet). project_id 0 = sans projet.
  `CREATE TABLE IF NOT EXISTS task_estimates (
    title VARCHAR(255) NOT NULL,
    project_id INT UNSIGNED NOT NULL DEFAULT 0,
    hours DECIMAL(6,2) NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (title, project_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export async function waitForDb(retries = 40) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function ensureColumn(table, column, ddl) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column],
  );
  if (!rows.length) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

export async function migrate() {
  for (const sql of SCHEMA) await pool.query(sql);
  // Évolutions de schéma (bases déjà existantes) : tarif horaire facultatif
  await ensureColumn('projects', 'hourly_rate', 'DECIMAL(8,2) NULL');
  await ensureColumn('entries', 'hourly_rate', 'DECIMAL(8,2) NULL');
}

// Tarif horaire : null si vide, sinon nombre entre 0 et 99999
export function parseRate(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 99999) throw bad('Tarif horaire invalide');
  return Math.round(n * 100) / 100;
}
export const rateOut = (v) => (v == null ? null : Number(v));

export async function withTx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// --- helpers date : la base stocke tout en UTC (DATETIME) ---
export const toIso = (s) => (s ? s.replace(' ', 'T') + 'Z' : null);
export const toSql = (d) => {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) throw bad('Date invalide');
  return date.toISOString().slice(0, 19).replace('T', ' ');
};
export const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
