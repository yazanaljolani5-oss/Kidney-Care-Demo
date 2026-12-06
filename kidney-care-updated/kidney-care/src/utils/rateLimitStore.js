import net from 'node:net';
import tls from 'node:tls';
import { logger } from './logger.js';

/**
 * Lightweight Redis RESP2 command runner (zero external dependencies)
 * used for distributed rate limiting when REDIS_URL is configured.
 */
function encodeResp(args) {
  let out = `*${args.length}\r\n`;
  for (const a of args) {
    const s = String(a);
    out += `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
  }
  return out;
}

function sendRedisPipeline(redisUrl, commands) {
  return new Promise((resolve, reject) => {
    const url = new URL(redisUrl);
    const isTls = url.protocol === 'rediss:';
    const host = url.hostname || '127.0.0.1';
    const port = Number(url.port) || (isTls ? 6380 : 6379);
    const password = decodeURIComponent(url.password || '');
    const dbIndex = url.pathname && url.pathname.length > 1 ? parseInt(url.pathname.slice(1), 10) : 0;

    const connect = isTls ? tls.connect : net.connect;
    const socket = connect({ host, port, ...(isTls ? { servername: host } : {}) });
    socket.setTimeout(2500);

    const queue = [];
    if (password) queue.push(['AUTH', ...(url.username ? [decodeURIComponent(url.username), password] : [password])]);
    if (Number.isInteger(dbIndex) && dbIndex > 0) queue.push(['SELECT', dbIndex]);
    const authOffset = queue.length;
    queue.push(...commands);

    let buf = '';
    const responses = [];

    const finish = (err) => {
      try { socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(responses.slice(authOffset));
    };

    socket.on('timeout', () => finish(new Error('Redis timeout')));
    socket.on('error', (err) => finish(err));
    socket.on('connect', () => {
      socket.write(queue.map(encodeResp).join(''));
    });

    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (buf.length > 0) {
        const idx = buf.indexOf('\r\n');
        if (idx === -1) break;
        const prefix = buf[0];
        const line = buf.slice(1, idx);
        if (prefix === '+' || prefix === ':') {
          responses.push(prefix === ':' ? Number(line) : line);
          buf = buf.slice(idx + 2);
        } else if (prefix === '-') {
          return finish(new Error(`Redis error: ${line}`));
        } else if (prefix === '$') {
          const len = Number(line);
          if (len === -1) {
            responses.push(null);
            buf = buf.slice(idx + 2);
          } else {
            const totalLen = idx + 2 + len + 2;
            if (buf.length < totalLen) break;
            responses.push(buf.slice(idx + 2, idx + 2 + len));
            buf = buf.slice(totalLen);
          }
        } else {
          responses.push(line);
          buf = buf.slice(idx + 2);
        }
        if (responses.length >= queue.length) {
          return finish(null);
        }
      }
    });
  });
}

/**
 * express-rate-limit compatible distributed Store backed by Redis (with automatic memory fallback).
 */
export function createRateLimitStore(redisUrl, prefix = 'kc:rl:') {
  if (!redisUrl) return undefined;

  let windowMs = 15 * 60 * 1000;
  const fallback = new Map();

  function memIncrement(key) {
    const now = Date.now();
    const cur = fallback.get(key);
    if (!cur || cur.resetTime <= now) {
      const next = { totalHits: 1, resetTime: now + windowMs };
      fallback.set(key, next);
      return { totalHits: 1, resetTime: new Date(next.resetTime) };
    }
    cur.totalHits += 1;
    return { totalHits: cur.totalHits, resetTime: new Date(cur.resetTime) };
  }

  return {
    localKeys: false,
    prefix,
    init(options) {
      if (options?.windowMs) windowMs = options.windowMs;
    },
    async increment(key) {
      const fullKey = `${prefix}${key}`;
      try {
        const [hits, pttl] = await sendRedisPipeline(redisUrl, [
          ['INCR', fullKey],
          ['PTTL', fullKey],
        ]);
        let ttl = Number(pttl);
        if (Number(hits) === 1 || ttl < 0) {
          await sendRedisPipeline(redisUrl, [['PEXPIRE', fullKey, windowMs]]);
          ttl = windowMs;
        }
        return {
          totalHits: Number(hits),
          resetTime: new Date(Date.now() + Math.max(1000, ttl)),
        };
      } catch (err) {
        logger.warn('redis_rate_limit_fallback', { error: err.message });
        return memIncrement(fullKey);
      }
    },
    async decrement(key) {
      const fullKey = `${prefix}${key}`;
      try {
        await sendRedisPipeline(redisUrl, [['DECR', fullKey]]);
      } catch {
        const cur = fallback.get(fullKey);
        if (cur && cur.totalHits > 0) cur.totalHits -= 1;
      }
    },
    async resetKey(key) {
      const fullKey = `${prefix}${key}`;
      try {
        await sendRedisPipeline(redisUrl, [['DEL', fullKey]]);
      } catch {
        fallback.delete(fullKey);
      }
    },
  };
}
