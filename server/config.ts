import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Config = { token: string; port: number };

export function loadConfig(dataDir: string, env: NodeJS.ProcessEnv = process.env): Config {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'config.json');
  let stored: Config;
  if (existsSync(file)) {
    stored = JSON.parse(readFileSync(file, 'utf8')) as Config;
  } else {
    stored = { token: randomBytes(32).toString('hex'), port: 7777 };
    writeFileSync(file, JSON.stringify(stored, null, 2));
  }
  return {
    token: env.DEVHUB_TOKEN ?? stored.token,
    port: Number(env.DEVHUB_PORT ?? stored.port),
  };
}
