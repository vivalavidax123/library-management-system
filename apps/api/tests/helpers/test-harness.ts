import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const API_ROOT = path.resolve(__dirname, '../..');

export interface TestContext {
  app: FastifyInstance;
  dbPath: string;
  dbUrl: string;
  cleanup: () => Promise<void>;
}

function removeDbFiles(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
}

export async function createIsolatedTestApp(
  suiteName: string,
  options: { seed?: boolean } = {},
): Promise<TestContext> {
  const { seed = true } = options;
  const safeName = suiteName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
  const dbFileName = `test-${safeName}-${process.pid}-${Date.now()}.db`;
  const dbPath = path.resolve(API_ROOT, 'prisma', dbFileName);
  const dbUrl = `file:./${dbFileName}?connection_limit=1`;

  removeDbFiles(dbPath);

  const envVars = {
    ...process.env,
    DATABASE_URL: dbUrl,
    NODE_ENV: 'test',
  };

  execSync('npx prisma db push --force-reset --skip-generate', {
    cwd: API_ROOT,
    env: envVars,
    stdio: 'pipe',
  });

  if (seed) {
    execSync('npx tsx prisma/seed.ts', {
      cwd: API_ROOT,
      env: envVars,
      stdio: 'pipe',
    });
  }

  const app = await buildApp({
    env: {
      DATABASE_URL: dbUrl,
      NODE_ENV: 'test',
    },
    logger: false,
  });
  await app.ready();

  return {
    app,
    dbPath,
    dbUrl,
    cleanup: async () => {
      await app.close();
      removeDbFiles(dbPath);
    },
  };
}

export interface AuthSession {
  accessToken: string;
  refreshCookie: string;
  rawSetCookie: string;
  user: {
    id: string;
    email: string;
    cardNumber: string;
    fullName: string;
    role: string;
    status: string;
    createdAt: string;
  };
}

export async function loginAs(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<AuthSession> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  if (res.statusCode !== 200) {
    throw new Error(`loginAs(${email}) failed with ${res.statusCode}: ${res.body}`);
  }
  const body = res.json();
  const setCookie = res.headers['set-cookie'];
  const rawSetCookie = Array.isArray(setCookie) ? (setCookie[0] ?? '') : (setCookie ?? '');
  const refreshCookie = rawSetCookie.split(';')[0] ?? '';

  return {
    accessToken: body.accessToken as string,
    refreshCookie,
    rawSetCookie,
    user: body.user,
  };
}

export async function registerMember(
  app: FastifyInstance,
  email: string,
  fullName: string,
  password = 'Password123!',
): Promise<AuthSession> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { email, password, fullName },
  });
  if (res.statusCode !== 201) {
    throw new Error(`registerMember(${email}) failed with ${res.statusCode}: ${res.body}`);
  }
  const body = res.json();
  const setCookie = res.headers['set-cookie'];
  const rawSetCookie = Array.isArray(setCookie) ? (setCookie[0] ?? '') : (setCookie ?? '');
  const refreshCookie = rawSetCookie.split(';')[0] ?? '';

  return {
    accessToken: body.accessToken as string,
    refreshCookie,
    rawSetCookie,
    user: body.user,
  };
}
