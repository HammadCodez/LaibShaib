/**
 * Process entry point: validate config, connect to MongoDB, optionally seed, then listen.
 */
import mongoose from 'mongoose';
import { env, assertSafeConfig } from './config/env.js';
import { createApp } from './app.js';
import { seedIfEmpty } from './seed/seed.js';
import { startSweeper } from './services/lifecycle.js';

async function main() {
  assertSafeConfig();
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  console.log(`[LabShaib API] MongoDB connected (${mongoose.connection.name})`);
  await mongoose.syncIndexes();
  if (env.seedOnStart) await seedIfEmpty();

  const stopSweeper = startSweeper();
  const server = createApp().listen(env.port, () => console.log(`[LabShaib API] listening on :${env.port}`));

  const shutdown = async (signal) => {
    console.log(`[LabShaib API] ${signal} received, shutting down`);
    stopSweeper();
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[LabShaib API] failed to start:', err.message);
  process.exit(1);
});
