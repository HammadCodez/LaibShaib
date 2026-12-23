/**
 * Express application factory (no listen() here, so tests and serverless hosts can import it).
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import authRoutes from './routes/auth.js';
import labRoutes from './routes/labs.js';
import userRoutes from './routes/users.js';
import equipmentRoutes from './routes/equipment.js';
import reservationRoutes from './routes/reservations.js';
import waitlistRoutes from './routes/waitlist.js';
import analyticsRoutes from './routes/analytics.js';
import maintenanceRoutes from './routes/maintenance.js';
import notificationRoutes from './routes/notifications.js';
import reportRoutes from './routes/reports.js';
import { notFound, errorHandler } from './middleware/errors.js';

// NoSQL-injection guard: user input is coerced to strings / ObjectIds (utils/input.js) before it
// reaches any filter, so {"$gt": ""} payloads become literal text. strictQuery drops unknown paths.
mongoose.set('strictQuery', true);

/**
 * When the React build is present (single-service hosting such as Render), Express also serves the
 * website, so the SameSite=Strict cookie works on one origin. In Docker, nginx does this instead.
 */
function serveWebsite(app) {
  const dist = path.resolve(import.meta.dirname, '../../client/dist');
  if (!env.isProd || !existsSync(path.join(dist, 'index.html'))) return;
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api') ? res.sendFile(path.join(dist, 'index.html')) : next()));
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind nginx / Vercel: rate limiting uses the real client IP
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(cors({ origin: env.clientOrigin.split(',').map((o) => o.trim()), credentials: true }));
  // Small JSON bodies everywhere, except the photo upload route (resized image, ≤ 1 MB decoded).
  const smallJson = express.json({ limit: '20kb' });
  const photoJson = express.json({ limit: '1600kb' });
  app.use((req, res, next) => (req.method === 'PUT' && /^\/api\/equipment\/[^/]+\/image$/.test(req.path) ? photoJson : smallJson)(req, res, next));
  app.use(cookieParser());
  if (!env.isTest) app.use(morgan(env.isProd ? 'combined' : 'dev'));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/api/health', (_req, res) => {
    const db = ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState] ?? 'unknown';
    res.status(db === 'connected' ? 200 : 503).json({ ok: db === 'connected', data: { service: 'labshaib-api', db, time: new Date().toISOString() } });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/labs', labRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/equipment', equipmentRoutes);
  app.use('/api/reservations', reservationRoutes);
  app.use('/api/waitlist', waitlistRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/maintenance', maintenanceRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/reports', reportRoutes);
  serveWebsite(app);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
