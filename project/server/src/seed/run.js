/**
 * CLI: npm run seed — wipes the LabShaib collections and loads the demo data.
 */
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { seedDemo } from './seed.js';

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 15000 });
  await mongoose.syncIndexes();
  const counts = await seedDemo();
  console.log('[LabShaib seed] done', counts);
  console.log(`[LabShaib seed] demo password for every account: value of SEED_DEMO_PASSWORD (${env.seedPassword === 'LabShaib@2026' ? 'default from .env.example' : 'custom'})`);
} catch (err) {
  console.error('[LabShaib seed] failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
