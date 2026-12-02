import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { startStack, stopStack, reseed, api, tokenFor, auth, PASSWORD, EMAILS } from './helpers.js';

before(startStack);
after(stopStack);
beforeEach(reseed);

describe('Authentication', () => {
  test('student registration hashes the password and sets an HttpOnly cookie (201)', async () => {
    const res = await api().post('/api/auth/register').send({
      name: 'Sara Ahmed', email: 'sara.ahmed@seecs.edu.pk', cmsId: '512345',
      department: 'BS Computer Science - CS14A', password: 'Strong#Pass1',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.role, 'student');
    assert.equal(res.body.data.user.passwordHash, undefined, 'hash must never be returned');
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('ls_token='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);

    const stored = await mongoose.connection.collection('users').findOne({ email: 'sara.ahmed@seecs.edu.pk' });
    assert.match(stored.passwordHash, /^\$2[aby]\$12\$/, 'bcrypt hash with cost 12');
    assert.notEqual(stored.passwordHash, 'Strong#Pass1');
  });

  test('invalid registration input returns 422 with a message per field', async () => {
    const res = await api().post('/api/auth/register').send({ name: 'X', email: 'nope', cmsId: '12ab', password: 'short' });
    assert.equal(res.status, 422);
    assert.equal(res.body.error.code, 'VALIDATION_FAILED');
    for (const f of ['name', 'email', 'cmsId', 'department', 'password']) assert.ok(res.body.error.fields[f], `field ${f}`);
  });

  test('duplicate CMS ID is a 409 conflict', async () => {
    const res = await api().post('/api/auth/register').send({
      name: 'Imposter', email: 'other@seecs.edu.pk', cmsId: '501399', department: 'BS Computer Science - CS14A', password: 'Strong#Pass1',
    });
    assert.equal(res.status, 409);
    assert.ok(res.body.error.fields.cmsId);
  });

  test('wrong password and unknown email return the same 401', async () => {
    const wrong = await api().post('/api/auth/login').send({ email: EMAILS.student, password: 'Wrong#Pass1' });
    const unknown = await api().post('/api/auth/login').send({ email: 'ghost@seecs.edu.pk', password: PASSWORD });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error.message, unknown.body.error.message);
  });

  test('NoSQL operator injection in login is rejected, not executed', async () => {
    const res = await api().post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    assert.ok([401, 422].includes(res.status), `got ${res.status}`);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  test('protected routes need a token (401) and reject forged tokens (401)', async () => {
    const none = await api().get('/api/auth/me');
    assert.equal(none.status, 401);
    assert.equal(none.body.error.code, 'UNAUTHENTICATED');

    const forged = jwt.sign({ sub: new mongoose.Types.ObjectId().toString(), role: 'superadmin' }, 'attacker-secret-attacker-secret-1234');
    const bad = await api().get('/api/labs').set(auth(forged));
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error.code, 'TOKEN_INVALID');
  });

  test('login → /me → logout clears the cookie', async () => {
    const token = await tokenFor('instructorLab1');
    const me = await api().get('/api/auth/me').set(auth(token));
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.role, 'instructor');
    assert.equal(me.body.data.user.lab.code, 'LAB-01');
    const out = await api().post('/api/auth/logout');
    assert.equal(out.status, 204);
    assert.match(out.headers['set-cookie'][0], /ls_token=;/);
  });
});

describe('HTTP behaviour', () => {
  test('unknown route is a JSON 404', async () => {
    const res = await api().get('/api/nope');
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
  });

  test('malformed JSON is a 400', async () => {
    const res = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });

  test('invalid ObjectId is a 400, missing record is a 404', async () => {
    const token = await tokenFor('student');
    const bad = await api().get('/api/equipment/not-an-id').set(auth(token));
    assert.equal(bad.status, 400);
    const missing = await api().get(`/api/equipment/${new mongoose.Types.ObjectId()}`).set(auth(token));
    assert.equal(missing.status, 404);
  });
});
