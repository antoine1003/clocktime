import bcrypt from 'bcryptjs';
import { pool, bad } from './db.js';

export async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return;
  const [rows] = await pool.query('SELECT id, password_hash FROM users WHERE email = ?', [email]);
  if (!rows.length) {
    await pool.query('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, await bcrypt.hash(password, 12)]);
  } else if (!(await bcrypt.compare(password, rows[0].password_hash))) {
    // Le mot de passe du .env fait foi : changer le .env puis redémarrer suffit à le modifier.
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 12), rows[0].id]);
  }
}

export function setSession(app, reply, user) {
  const token = app.jwt.sign({ id: user.id, email: user.email }, { expiresIn: '30d' });
  reply.setCookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export default async function authRoutes(app) {
  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { email = '', password = '' } = req.body || {};
      const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [String(email).trim().toLowerCase()]);
      const user = rows[0];
      const ok = user && (await bcrypt.compare(String(password), user.password_hash));
      if (!ok) throw bad('Identifiants incorrects', 401);
      setSession(app, reply, user);
      return { email: user.email };
    },
  );

  app.post('/auth/logout', async (req, reply) => {
    reply.clearCookie('token', { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', async (req) => ({ email: req.user.email }));
}
