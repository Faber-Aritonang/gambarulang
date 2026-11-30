import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DielineSpecSchema, type DielineSpec } from '@/types/dieline';
import { LIMITS } from '@/lib/geometry/config';
import type { ValidationResult } from '@/lib/validation';

export type JobStatus = 'uploaded' | 'analyzing' | 'ready' | 'failed';

export type Job = {
  id: string;
  createdAt: number;
  hash: string | null;
  status: JobStatus;
  sourceName: string;
  width: number | null;
  height: number | null;
  spec: DielineSpec | null;
  validation: ValidationResult | null;
  revision: number;
  model: string | null;
  error: string | null;
};

type Row = {
  id: string;
  created_at: number;
  hash: string | null;
  status: string;
  source_name: string;
  width: number | null;
  height: number | null;
  spec: string | null;
  validation: string | null;
  revision: number;
  model: string | null;
  error: string | null;
};

const DATA_DIR = process.env.DIELINE_DATA_DIR
  ? path.resolve(process.env.DIELINE_DATA_DIR)
  : path.join(process.cwd(), '.data');

let database: DatabaseSync | null = null;

function db(): DatabaseSync {
  if (database) return database;
  mkdirSync(DATA_DIR, { recursive: true });
  const instance = new DatabaseSync(path.join(DATA_DIR, 'dieline.db'));
  instance.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      hash TEXT,
      status TEXT NOT NULL,
      source_name TEXT NOT NULL DEFAULT '',
      width INTEGER,
      height INTEGER,
      spec TEXT,
      validation TEXT,
      revision INTEGER NOT NULL DEFAULT 1,
      model TEXT,
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS jobs_created_at ON jobs (created_at);
    CREATE INDEX IF NOT EXISTS jobs_hash ON jobs (hash);
  `);
  database = instance;
  return instance;
}

function parseSpec(value: string | null): DielineSpec | null {
  if (!value) return null;
  try {
    const parsed = DielineSpecSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function parseValidation(value: string | null): ValidationResult | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as ValidationResult;
  } catch {
    return null;
  }
}

function toJob(row: Row): Job {
  return {
    id: row.id,
    createdAt: row.created_at,
    hash: row.hash,
    status: row.status as JobStatus,
    sourceName: row.source_name,
    width: row.width,
    height: row.height,
    spec: parseSpec(row.spec),
    validation: parseValidation(row.validation),
    revision: row.revision,
    model: row.model,
    error: row.error,
  };
}

export function jobDir(id: string): string {
  return path.join(DATA_DIR, 'jobs', id);
}

export function sourcePath(id: string): string {
  return path.join(jobDir(id), 'source.png');
}

export function apiPath(id: string): string {
  return path.join(jobDir(id), 'api.png');
}

export async function saveJobFiles(
  id: string,
  files: { full: Buffer; api: Buffer },
): Promise<void> {
  await mkdir(jobDir(id), { recursive: true });
  await writeFile(sourcePath(id), files.full);
  await writeFile(apiPath(id), files.api);
}

export async function readSource(id: string): Promise<Buffer | null> {
  try {
    return await readFile(sourcePath(id));
  } catch {
    return null;
  }
}

export async function readApiImage(id: string): Promise<Buffer | null> {
  try {
    return await readFile(apiPath(id));
  } catch {
    return null;
  }
}

export function createJob(input: {
  hash: string;
  sourceName: string;
  width: number;
  height: number;
}): Job {
  const id = randomUUID();
  const createdAt = Date.now();
  db()
    .prepare(
      `INSERT INTO jobs (id, created_at, hash, status, source_name, width, height, revision)
       VALUES (?, ?, ?, 'uploaded', ?, ?, ?, 1)`,
    )
    .run(id, createdAt, input.hash, input.sourceName, input.width, input.height);

  return {
    id,
    createdAt,
    hash: input.hash,
    status: 'uploaded',
    sourceName: input.sourceName,
    width: input.width,
    height: input.height,
    spec: null,
    validation: null,
    revision: 1,
    model: null,
    error: null,
  };
}

export function getJob(id: string): Job | null {
  const row = db().prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Row | undefined;
  return row ? toJob(row) : null;
}

export function findByHash(hash: string): Job | null {
  const row = db()
    .prepare(`SELECT * FROM jobs WHERE hash = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1`)
    .get(hash) as Row | undefined;
  return row ? toJob(row) : null;
}

export function updateJob(
  id: string,
  patch: {
    status?: JobStatus;
    spec?: DielineSpec | null;
    validation?: ValidationResult | null;
    model?: string | null;
    error?: string | null;
    revision?: number;
  },
): Job | null {
  const current = getJob(id);
  if (!current) return null;

  const next = {
    status: patch.status ?? current.status,
    spec: patch.spec !== undefined ? patch.spec : current.spec,
    validation: patch.validation !== undefined ? patch.validation : current.validation,
    model: patch.model !== undefined ? patch.model : current.model,
    error: patch.error !== undefined ? patch.error : current.error,
    revision: patch.revision ?? current.revision,
  };

  db()
    .prepare(
      `UPDATE jobs SET status = ?, spec = ?, validation = ?, model = ?, error = ?, revision = ? WHERE id = ?`,
    )
    .run(
      next.status,
      next.spec ? JSON.stringify(next.spec) : null,
      next.validation ? JSON.stringify(next.validation) : null,
      next.model,
      next.error,
      next.revision,
      id,
    );

  return getJob(id);
}

export function bumpRevision(id: string): number {
  const current = getJob(id);
  if (!current) return 1;
  const revision = current.revision + 1;
  db().prepare('UPDATE jobs SET revision = ? WHERE id = ?').run(revision, id);
  return revision;
}

/** Files and rows older than the TTL are removed; called on every request. */
export function purgeExpired(): void {
  const cutoff = Date.now() - LIMITS.jobTtlMs;
  const rows = db().prepare('SELECT id FROM jobs WHERE created_at < ?').all(cutoff) as Array<{
    id: string;
  }>;
  if (rows.length === 0) return;

  const remove = db().prepare('DELETE FROM jobs WHERE id = ?');
  for (const row of rows) {
    remove.run(row.id);
    rmSync(jobDir(row.id), { recursive: true, force: true });
  }
  console.info(JSON.stringify({ event: 'jobs.purged', count: rows.length }));
}
