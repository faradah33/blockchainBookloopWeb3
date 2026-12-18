import process from 'node:process';
import { createPhantomAuthServer } from './phantomAuth.mjs';

try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const port = Number(process.env.PORT || process.env.BOOKLOOP_AUTH_PORT || 4174);
const host = process.env.BOOKLOOP_AUTH_HOST
  || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const server = createPhantomAuthServer();

server.listen(port, host, () => {
  console.log(`BookLoop wallet-auth API listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
