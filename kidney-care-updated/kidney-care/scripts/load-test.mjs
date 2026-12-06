import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';

async function runLoadTest() {
  const db = createDatabase(':memory:');
  await db.ready();
  const app = createApp(db, { isTest: true });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'KidneyCare' },
      body: JSON.stringify({ email: 'admin@kidneycare.demo', password: 'demo123' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = (loginRes.headers.getSetCookie?.() || []).find((c) => c.startsWith('kc_session='))?.split(';')[0] || '';

    const TOTAL_REQUESTS = 300;
    const CONCURRENCY = 50;
    const latencies = [];
    let failures = 0;

    const endpoints = [
      { path: '/api/v1/health', headers: {} },
      { path: '/', headers: {} },
      { path: '/api/v1/patients', headers: { Cookie: cookie } },
    ];

    const t0 = performance.now();
    let idx = 0;

    async function worker() {
      while (idx < TOTAL_REQUESTS) {
        const myIdx = idx++;
        const ep = endpoints[myIdx % endpoints.length];
        const reqStart = performance.now();
        try {
          const res = await fetch(`${baseUrl}${ep.path}`, { headers: ep.headers });
          await res.arrayBuffer();
          if (res.status !== 200) failures++;
        } catch {
          failures++;
        } finally {
          latencies.push(performance.now() - reqStart);
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    const totalMs = performance.now() - t0;
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const max = latencies[latencies.length - 1] || 0;
    const rps = Math.round((TOTAL_REQUESTS / totalMs) * 1000);

    console.log(
      `Load Test (${TOTAL_REQUESTS} reqs @ ${CONCURRENCY} concurrency): ` +
        `failures=${failures}, rps=${rps} req/s, p50=${p50.toFixed(1)}ms, p95=${p95.toFixed(1)}ms, max=${max.toFixed(1)}ms`
    );
    assert.equal(failures, 0, `Expected 0 failed requests under load, got ${failures}`);
  } finally {
    server.close();
    await db.close();
  }
}

runLoadTest().catch((err) => {
  console.error('Load Test Failed:', err);
  process.exit(1);
});
