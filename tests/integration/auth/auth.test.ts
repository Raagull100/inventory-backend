import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../../../src/config/env';
import { db } from '../../../src/db';
import { users } from '../../../src/db/schema';
import { closeTestDb, resetAndSeedAuthUsers } from '../../helpers/testDb';
import { app } from '../../../src/app';

describe('Auth integration (real PostgreSQL)', () => {
  beforeAll(async () => {
    await resetAndSeedAuthUsers();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('POST /auth/login authenticates ADMIN and omits passwordHash', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'Admin@123' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      email: 'admin@inventory.local',
      role: 'ADMIN',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('POST /auth/login authenticates STAFF', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('STAFF');
  });

  it('POST /auth/login rejects invalid credentials (wrong password and unknown email) with 401', async () => {
    const wrongPass = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'WrongPassword' });

    expect(wrongPass.status).toBe(401);
    expect(wrongPass.body.error.code).toBe('INVALID_CREDENTIALS');

    const unknownEmail = await request(app)
      .post('/auth/login')
      .send({ email: 'nobody@inventory.local', password: 'Admin@123' });

    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('POST /auth/login normalizes email whitespace and uppercase', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: '  ADMIN@Inventory.LOCAL  ', password: 'Admin@123' });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('admin@inventory.local');
    expect(res.body.user.role).toBe('ADMIN');
  });

  it('POST /auth/login rejects malformed email with 400', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'not-an-email', password: '123' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /auth/login rejects missing fields, unknown fields (400), and malformed JSON (400 INVALID_JSON)', async () => {
    const res = await request(app).post('/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');

    const unknownFieldRes = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'Admin@123', role: 'ADMIN' });
    expect(unknownFieldRes.status).toBe(400);
    expect(unknownFieldRes.body.error.code).toBe('VALIDATION_ERROR');

    const malformedJsonRes = await request(app)
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "admin@inventory.local"');
    expect(malformedJsonRes.status).toBe(400);
    expect(malformedJsonRes.body.error.code).toBe('INVALID_JSON');
  });

  it('GET /auth/me rejects valid JWT for a missing/deleted user with 401', async () => {
    const ghostToken = jwt.sign(
      { sub: '00000000-0000-4000-8000-000000000999', email: 'ghost@inventory.local', role: 'STAFF' },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${ghostToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /auth/me returns profile for valid Bearer token', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });

    const meRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.user).toMatchObject({
      email: 'staff@inventory.local',
      role: 'STAFF',
    });
    expect(meRes.body.user.passwordHash).toBeUndefined();
  });

  it('GET /auth/me rejects missing or tampered JWT with 401', async () => {
    const missingRes = await request(app).get('/auth/me');
    expect(missingRes.status).toBe(401);

    const badRes = await request(app)
      .get('/auth/me')
      .set('Authorization', 'Bearer tampered.jwt.token');
    expect(badRes.status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: '00000000-0000-4000-8000-000000000001', email: 'admin@inventory.local', role: 'ADMIN' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);

    // Malformed auth scheme (Basic instead of Bearer)
    const basicRes = await request(app)
      .get('/auth/me')
      .set('Authorization', 'Basic dXNlcjpwYXNz');
    expect(basicRes.status).toBe(401);

    // Correctly signed JWT with malformed non-UUID sub -> 401 (not 400)
    const badSubToken = jwt.sign(
      { sub: 'not-a-uuid', email: 'admin@inventory.local', role: 'ADMIN' },
      env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    const badSubRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${badSubToken}`);
    expect(badSubRes.status).toBe(401);
    expect(badSubRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('reflects DB role change immediately even with an older JWT', async () => {
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });
    const oldStaffToken = loginRes.body.token;
    const staffId = loginRes.body.user.id;

    // Promote STAFF -> ADMIN in DB
    await db.update(users).set({ role: 'ADMIN' }).where(eq(users.id, staffId));
    try {
      const meRes = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${oldStaffToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.role).toBe('ADMIN');
    } finally {
      await db.update(users).set({ role: 'STAFF' }).where(eq(users.id, staffId));
    }
  });

  it('GET /health returns 200 when DB is connected and 503 when DB is unavailable', async () => {
    const okRes = await request(app).get('/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body).toEqual({ status: 'ok', database: 'connected' });

    const spy = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('DB down'));
    try {
      const failRes = await request(app).get('/health');
      expect(failRes.status).toBe(503);
      expect(failRes.body).toEqual({ status: 'error', database: 'disconnected' });
    } finally {
      spy.mockRestore();
    }
  });
});
