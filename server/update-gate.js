import http from 'node:http';
import { performance } from 'node:perf_hooks';

// Only the local updater inside the container can reach this Unix socket.
// A lease expires if the updater dies before Swarm replaces the old process.
export function updateGate(socket, busy, leaseMs = 120_000) {
  let until = 0;
  const draining = () => performance.now() < until;
  if (!socket) return { draining, close() {} };
  const control = http.createServer((req, res) => {
    res.setHeader('Connection', 'close');
    if (req.url !== '/idle' || !['GET', 'POST'].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    // No await between checking the authoritative rooms and closing admissions.
    if (busy() || draining()) {
      res.writeHead(409).end('busy');
      return;
    }
    if (req.method === 'POST') until = performance.now() + leaseMs;
    res.writeHead(200).end(req.method === 'POST' ? 'draining' : 'idle');
  });
  control.listen(socket).unref();
  return { draining, close: () => control.close() };
}
