import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createServer } from 'vite';

// Use the same UI checks against native ES modules, on an ephemeral loopback port.
const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } });
try {
  await server.listen();
  const test = spawn(process.execPath, ['tests/offline.mjs'], {
    cwd: root, stdio: 'inherit', env: { ...process.env, TEST_URL: server.resolvedUrls.local[0] },
  });
  const [status] = await once(test, 'exit');
  process.exitCode = status ?? 1;
} finally {
  await server.close();
}
