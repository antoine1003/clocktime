import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForDb, migrate } from './db.js';
import authRoutes, { ensureAdmin, setSession } from './auth.js';
import entriesRoutes from './entries.js';
import metaRoutes from './meta.js';
import importRoutes from './importToggl.js';
import reminderRoutes, { startReminders } from './reminders.js';

const isProd = process.env.NODE_ENV === 'production';
if (isProd && !process.env.JWT_SECRET) throw new Error('JWT_SECRET manquant');

const app = Fastify({ logger: true, trustProxy: true });

await app.register(cookie);
await app.register(jwt, { secret: process.env.JWT_SECRET || 'dev-secret-change-me', cookie: { cookieName: 'token', signed: false } });
await app.register(rateLimit, { global: false });
await app.register(multipart);

app.setErrorHandler((err, req, reply) => {
  if (err.code === 'ER_NO_REFERENCED_ROW_2') err = Object.assign(new Error('Projet introuvable'), { statusCode: 400 });
  const status = err.statusCode || 500;
  if (status >= 500) req.log.error(err);
  reply.status(status).send({ error: status >= 500 ? 'Erreur serveur' : err.message });
});

app.get('/api/health', async () => ({ ok: true }));

await app.register(
  async (api) => {
    api.addHook('onRequest', async (req, reply) => {
      if (req.url.startsWith('/api/auth/login')) return;
      try { await req.jwtVerify(); } catch { return reply.status(401).send({ error: 'Non authentifié' }); }
      // Session glissante : on renouvelle le cookie s'il a plus d'un jour
      if (req.user.iat && Date.now() / 1000 - req.user.iat > 86400) setSession(app, reply, req.user);
    });
    await api.register(authRoutes);
    await api.register(entriesRoutes);
    await api.register(metaRoutes);
    await api.register(importRoutes);
    await api.register(reminderRoutes);
  },
  { prefix: '/api' },
);

// Front React compilé (servi par le même conteneur)
const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
if (fs.existsSync(publicDir)) {
  await app.register(fastifyStatic, { root: publicDir });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Introuvable' });
    return reply.sendFile('index.html');
  });
}

await waitForDb();
await migrate();
await ensureAdmin();
await app.listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' });
startReminders(app.log);
