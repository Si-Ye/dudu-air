import { createServer, createConnection } from 'node:net';

export async function delayProxy(t, port, rtt) {
  const sockets = new Set();
  let packet = 0;
  const proxy = createServer(source => {
    const upstream = createConnection({ host: '127.0.0.1', port });
    for (const socket of [source, upstream]) sockets.add(socket);
    const forward = (from, to) => {
      const queue = [];
      let timer;
      function flush() {
        timer = undefined;
        const now = performance.now();
        while (queue.length && queue[0].due <= now) {
          const { data } = queue.shift();
          if (!to.destroyed) to.write(data);
        }
        if (queue.length) timer = setTimeout(flush, Math.max(1, Math.ceil(queue[0].due - now)));
      }
      from.on('data', data => {
        // TCP preserves byte order even when jitter gives adjacent chunks the same deadline.
        const due = performance.now() + rtt / 2 + [-8, 4, 9, -3][packet++ % 4];
        queue.push({ data, due });
        if (timer === undefined) flush();
      });
      from.once('error', () => to.destroy());
      from.once('close', () => {
        clearTimeout(timer);
        queue.length = 0;
        if (!to.destroyed) to.destroy();
        sockets.delete(from);
      });
    };
    forward(source, upstream);
    forward(upstream, source);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => proxy.close(resolve));
  });
  return `ws://127.0.0.1:${proxy.address().port}/ws`;
}
