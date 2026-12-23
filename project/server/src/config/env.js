/**
 * Central, validated configuration. Every secret comes from the environment
 * (never from source control). The API refuses to boot in production with weak secrets.
 */

const isTest = process.env.NODE_ENV === 'test';
const isProd = process.env.NODE_ENV === 'production';

function read(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

export const env = Object.freeze({
  nodeEnv: read('NODE_ENV', 'development'),
  isProd,
  isTest,
  port: Number(read('PORT', 4000)),
  mongoUri: read('MONGODB_URI', 'mongodb://localhost:27017/labshaib?replicaSet=rs0&directConnection=true'),
  jwtSecret: read('JWT_SECRET', isProd ? undefined : 'dev-only-insecure-secret-change-me-0123456789'),
  jwtExpiresIn: read('JWT_EXPIRES_IN', '8h'),
  clientOrigin: read('CLIENT_ORIGIN', 'http://localhost:5173'),
  cookieSecure: read('COOKIE_SECURE', isProd ? 'true' : 'false') === 'true',
  seedOnStart: read('SEED_ON_START', 'false') === 'true',
  seedPassword: read('SEED_DEMO_PASSWORD', 'LabShaib@2026'),
  timezone: read('TZ', 'Asia/Karachi'),
});

export function assertSafeConfig() {
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters.');
  }
  if (env.isProd && env.jwtSecret.startsWith('dev-only')) {
    throw new Error('Refusing to start in production with the development JWT secret.');
  }
}
