// Loads config.json + .env once and exposes a single resolved config object.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, '.env') });

const file = path.join(__dirname, 'config.json');
let json = {};
try {
  json = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`[config] could not read ${file}:`, err.message);
  process.exit(1);
}

export const ROOT = __dirname;
export const PROFILE_PATH = path.join(__dirname, 'profile.txt');
export const DATA_DIR = path.join(__dirname, 'data');
export const DB_PATH = path.join(DATA_DIR, 'linkedin-agent.sqlite');

export const config = {
  port: json.port ?? 8787,
  digestIntervalCron: json.digestIntervalCron ?? '0 8,18 * * *',
  sendEmptyDigest: json.sendEmptyDigest ?? false,
  relevanceThreshold: json.relevanceThreshold ?? 60,
  retentionDays: json.retentionDays ?? 7,
  classifyConcurrency: json.classifyConcurrency ?? 2,
  ollama: {
    baseUrl: json.ollama?.baseUrl ?? 'http://localhost:11434',
    model: json.ollama?.model ?? 'llama3.1:8b',
    timeoutMs: json.ollama?.timeoutMs ?? 60000,
  },
  ingestToken: process.env.INGEST_TOKEN ?? '',
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 465),
    secure: (process.env.SMTP_SECURE ?? 'true') === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  digestTo: process.env.DIGEST_TO,
  digestFrom: process.env.DIGEST_FROM ?? process.env.SMTP_USER,
};

// Read the user's profile text fresh each call so edits take effect without restart.
export function readProfile() {
  try {
    const raw = fs.readFileSync(PROFILE_PATH, 'utf8');
    return raw
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n')
      .trim();
  } catch {
    return '';
  }
}
