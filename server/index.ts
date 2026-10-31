import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { allowedOrigins, buildApp } from './app.ts';
import { createBus } from './bus.ts';
import { loadConfig } from './config.ts';
import { openDb, type Db } from './db.ts';
import { isAutostartInstalled } from './system.ts';
import { startTelemetry } from './telemetry/system.ts';

const root = resolve(import.meta.dirname, '..');
const dataDir = process.env.DEVHUB_DATA ?? join(root, 'data');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
const config = loadConfig(dataDir);
const dbPath = join(dataDir, 'devhub.db');
let db: Db | null = null;
let dbError: string | undefined;
try {
  db = openDb(dbPath);
} catch (err) {
  dbError = err instanceof Error ? err.message : String(err);
  console.error(`DEVHUB: banco indisponível (${dbPath}): ${dbError}`);
}
const bus = createBus();

const app = await buildApp({ db, bus, token: config.token, allowedOrigins: allowedOrigins(config.port, process.argv.includes('--dev')), dbError, dbPath, version, dataDir, checkAutostart: isAutostartInstalled });

const dist = join(root, 'web', 'dist');
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist, index: 'index.html' });
} else {
  app.get('/', async () => 'web/dist não encontrado. Rode "npm run build" ou use "npm run dev".');
}

const stopTelemetry = startTelemetry(bus);
await app.listen({ host: '127.0.0.1', port: config.port });
console.log(`DEVHUB pronto em http://127.0.0.1:${config.port}/auth?t=${config.token}`);

const shutdown = async () => {
  stopTelemetry();
  await app.close();
  db?.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
