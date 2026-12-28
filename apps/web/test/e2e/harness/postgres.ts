import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { describe } from 'vitest';

const CONTAINER_NAME = 'osi-owe-yeah-e2e-pg';
// Below the dynamic port range (49152+), which Windows/Hyper-V may reserve in blocks.
const HOST_PORT = 25_810;
const SERVER_URL = `postgres://postgres:postgres@127.0.0.1:${HOST_PORT}`;
const ADMIN_URL = `${SERVER_URL}/postgres`;

/** The container's default database: empty in a fresh container, so the ui suite migrates it. */
export const DEFAULT_DATABASE_URL = ADMIN_URL;

/** Returns true when a usable Docker CLI is available on the host. */
export function isDockerAvailable(): boolean {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * `describe` when Docker is available, `describe.skip` locally without it.
 * In CI a missing Docker fails the suite instead of skipping it silently.
 */
export function describeWithDocker(): typeof describe | typeof describe.skip {
  if (isDockerAvailable()) {
    return describe;
  }
  if (process.env.CI) {
    throw new Error('Docker is required in CI (skipping is only allowed locally)');
  }
  return describe.skip;
}

/** Starts a disposable `postgres:18-alpine` container and waits until it accepts queries. */
export async function startPostgres(): Promise<void> {
  stopPostgres();
  execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--name',
      CONTAINER_NAME,
      '-e',
      'POSTGRES_PASSWORD=postgres',
      '-p',
      `${HOST_PORT}:5432`,
      'postgres:18-alpine',
    ],
    { stdio: 'ignore' },
  );

  const deadline = Date.now() + 60_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const sql = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
    try {
      await sql`SELECT 1`;
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => {
        setTimeout(resolve, 1000);
      });
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  throw new Error(`Postgres did not become ready in time: ${String(lastError)}`);
}

/**
 * Stops and removes the disposable Postgres container, if it exists, with the anonymous volume
 * the image creates for its data directory, so test runs don't fill the Docker disk.
 */
export function stopPostgres(): void {
  try {
    execFileSync('docker', ['rm', '-f', '-v', CONTAINER_NAME], { stdio: 'ignore' });
  } catch {
    // Nothing to remove.
  }
}

/** Creates a fresh, empty database and returns its URL, so each test starts unmigrated. */
export async function provisionEmptyDatabase(): Promise<string> {
  const name = `owe_yeah_${randomUUID().replaceAll('-', '_')}`;
  const sql = postgres(ADMIN_URL, { max: 1 });

  try {
    await sql.unsafe(`CREATE DATABASE "${name}"`);
    return `${SERVER_URL}/${name}`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The operator's request scripts, in `deploy/osieka-dev/requests`. */
export type RequestScript =
  | 'allow.sql'
  | 'block.sql'
  | 'erase.sql'
  | 'erase-account.sql'
  | 'erase-revisions.sql'
  | 'export.sql'
  | 'find.sql';

/** What an operator's request script printed: its output, and the notices it raised. */
export type RequestOutput = { output: string; notices: string };

/**
 * Runs the operator's request script `script` on the database at `databaseUrl` as the operator
 * does: fed to `psql` in the container, with `vars` as its variables and `flags` before them.
 * Throws with what `psql` said when the script fails.
 */
export function runRequest(
  databaseUrl: string,
  script: RequestScript,
  vars: Readonly<Record<string, string>>,
  flags: ReadonlyArray<string> = [],
): RequestOutput {
  const database = new URL(databaseUrl).pathname.slice(1);
  const input = readFileSync(
    new URL(`../../../../../deploy/osieka-dev/requests/${script}`, import.meta.url),
  );
  const variables = Object.entries(vars).flatMap(([name, value]) => ['-v', `${name}=${value}`]);
  const psql = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      CONTAINER_NAME,
      'psql',
      '-U',
      'postgres',
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      ...flags,
      ...variables,
    ],
    { input, encoding: 'utf8' },
  );
  if (psql.status !== 0) {
    throw new Error(`${script} failed: ${psql.stderr.trim()}`);
  }
  return { output: psql.stdout.trim(), notices: psql.stderr.trim() };
}

/** Puts `email` on the Allowlist as the operator does, with `allow.sql`: what `psql` said. */
export function allow(databaseUrl: string, email: string): string {
  return runRequest(databaseUrl, 'allow.sql', { email }).output;
}
