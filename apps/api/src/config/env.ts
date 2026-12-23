import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Loads key=value pairs from apps/api/.env without overriding any variables
 * already present in process.env (e.g. test harnesses or container env).
 */
function loadDotEnvFile(): void {
  const candidates = [
    path.resolve(__dirname, '../../.env'),
    path.resolve(process.cwd(), '.env'),
  ];

  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
    break;
  }
}

loadDotEnvFile();

const DEV_JWT_SECRET = 'lms-dev-access-secret-change-in-production-32chars';
const DEV_JWT_REFRESH_SECRET = 'lms-dev-refresh-secret-change-in-production-32chars';

export const EnvSchema = z
  .object({
    DATABASE_URL: z.string().min(1).default('file:./dev.db?connection_limit=1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    HOST: z.string().min(1).default('0.0.0.0'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    JWT_SECRET: z.string().min(16).default(DEV_JWT_SECRET),
    JWT_REFRESH_SECRET: z.string().min(16).default(DEV_JWT_REFRESH_SECRET),
    JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'production') {
      return;
    }
    if (data.JWT_SECRET === DEV_JWT_SECRET || data.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be a non-default secret of at least 32 characters in production',
      });
    }
    if (data.JWT_REFRESH_SECRET === DEV_JWT_REFRESH_SECRET || data.JWT_REFRESH_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message:
          'JWT_REFRESH_SECRET must be a non-default secret of at least 32 characters in production',
      });
    }
    if (data.JWT_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must differ from JWT_SECRET in production',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(overrides?: Partial<Record<keyof Env, string | number>>): Env {
  const merged: Record<string, unknown> = {
    DATABASE_URL: process.env.DATABASE_URL,
    PORT: process.env.PORT,
    HOST: process.env.HOST,
    NODE_ENV: process.env.NODE_ENV,
    CORS_ORIGIN: process.env.CORS_ORIGIN,
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN,
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN,
    ...overrides,
  };
  return EnvSchema.parse(merged);
}

export const env: Env = loadEnv();
