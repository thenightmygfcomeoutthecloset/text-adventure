import { isIP } from 'node:net';

const DEEPSEEK_URL = 'https://api.deepseek.com/v1/chat/completions';
const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 160;
const TIMEOUT_MS = 80_000;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_IP = 40;
const MAX_CONCURRENT_PER_IP = 4;
const MAX_REQUESTS = 160;
const MAX_CONCURRENT = 24;
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant']);
const RESPONSE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

// These limits cover requests sharing this function instance.
let windowEndsAt = 0;
let requestsInWindow = 0;
let activeRequests = 0;
const requestsByIp = new Map();
const activeByIp = new Map();

function fail(status, code, message, headers) {
  return Response.json({ error: { code, message } }, {
    status,
    headers: { ...RESPONSE_HEADERS, ...headers },
  });
}

function rateLimited(seconds) {
  return fail(429, 'RATE_LIMIT', '剧情生成请求过于频繁，请稍后再试。', {
    'Retry-After': String(seconds),
  });
}

function reserveRequest(request) {
  const forwardedIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim();
  const ip = forwardedIp && isIP(forwardedIp) ? forwardedIp : 'unknown';
  const now = Date.now();
  if (now >= windowEndsAt) {
    windowEndsAt = now + WINDOW_MS;
    requestsInWindow = 0;
    requestsByIp.clear();
  }

  const requestCount = requestsByIp.get(ip) || 0;
  const activeCount = activeByIp.get(ip) || 0;
  if (requestCount >= MAX_REQUESTS_PER_IP || requestsInWindow >= MAX_REQUESTS) {
    return { response: rateLimited(Math.ceil((windowEndsAt - now) / 1000)) };
  }
  if (activeCount >= MAX_CONCURRENT_PER_IP || activeRequests >= MAX_CONCURRENT) {
    return { response: rateLimited(5) };
  }

  requestsByIp.set(ip, requestCount + 1);
  activeByIp.set(ip, activeCount + 1);
  requestsInWindow += 1;
  activeRequests += 1;
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      activeRequests -= 1;
      const remaining = activeByIp.get(ip) - 1;
      if (remaining === 0) activeByIp.delete(ip);
      else activeByIp.set(ip, remaining);
    },
  };
}

async function readBody(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return { data: JSON.parse(text + decoder.decode()) };
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        return { tooLarge: true };
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function relayBody(body, finish) {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          finish();
        } else {
          controller.enqueue(value);
        }
      } catch {
        finish();
        controller.error(new Error('剧情生成连接中断'));
      }
    },
    async cancel() {
      finish();
      await reader.cancel().catch(() => {});
    },
  });
}

function upstreamFailure(status) {
  if (status === 429) return rateLimited(15);
  if (status === 400 || status === 422) {
    return fail(400, 'MODEL_REJECTED', '模型无法处理当前剧情内容，请调整内容后重试。');
  }
  if (status === 401 || status === 402 || status === 403) {
    return fail(503, 'MODEL_UNAVAILABLE', '剧情服务暂不可用，请稍后重试。');
  }
  return fail(502, 'MODEL_ERROR', '剧情服务暂时连接不上，请稍后重试。');
}

export default {
  async fetch(request) {
    const key = process.env.DEEPSEEK_API_KEY?.trim();
    if (request.method === 'GET') {
      return Response.json({ available: Boolean(key) }, { headers: RESPONSE_HEADERS });
    }
    if (request.method !== 'POST') {
      return fail(405, 'METHOD_NOT_ALLOWED', '此请求方式不受支持。', { Allow: 'GET, POST' });
    }

    const origin = request.headers.get('origin');
    const fetchSite = request.headers.get('sec-fetch-site');
    if ((origin && origin !== new URL(request.url).origin) || (fetchSite && fetchSite !== 'same-origin')) {
      return fail(403, 'ORIGIN_FORBIDDEN', '请从异界卷页面发起剧情请求。');
    }
    if (!key) return fail(503, 'CHAT_NOT_CONFIGURED', '剧情服务尚未配置。');
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return fail(415, 'UNSUPPORTED_MEDIA_TYPE', '剧情请求必须使用 JSON 格式。');
    }
    if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
      return fail(413, 'BODY_TOO_LARGE', '剧情上下文过长，请缩短内容后重试。');
    }
    if (!request.body) return fail(400, 'INVALID_JSON', '剧情请求格式有误。');

    let body;
    try {
      body = await readBody(request.body);
    } catch {
      return fail(400, 'INVALID_JSON', '剧情请求格式有误。');
    }
    if (body.tooLarge) return fail(413, 'BODY_TOO_LARGE', '剧情上下文过长，请缩短内容后重试。');
    const { messages, stream = true } = body.data ?? {};
    if (
      typeof stream !== 'boolean' ||
      !Array.isArray(messages) ||
      messages.length === 0 ||
      messages.length > MAX_MESSAGES ||
      !messages.every(message =>
        ALLOWED_ROLES.has(message?.role) && typeof message.content === 'string' &&
        (message.role !== 'user' || message.content.length > 0))
    ) {
      return fail(400, 'INVALID_MESSAGES', '剧情请求需要有效的文本消息。');
    }

    const { response, release } = reserveRequest(request);
    if (response) return response;
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = AbortSignal.any([request.signal, timeout]);
    const finish = () => {
      signal.removeEventListener('abort', finish);
      release();
    };
    signal.addEventListener('abort', finish, { once: true });

    try {
      const upstream = await fetch(DEEPSEEK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model: 'deepseek-flash',
          thinking: { type: 'disabled' },
          messages: messages.map(({ role, content }) => ({ role, content })),
          stream,
          temperature: 0.8,
          max_tokens: 2048,
          top_p: 0.9,
        }),
      });
      const contentType = stream ? 'text/event-stream' : 'application/json';
      const actualType = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (!upstream.ok || !upstream.body || actualType !== contentType) {
        void upstream.body?.cancel().catch(() => {});
        finish();
        return upstreamFailure(upstream.status);
      }
      return new Response(relayBody(upstream.body, finish), {
        headers: { ...RESPONSE_HEADERS, 'Content-Type': `${contentType}; charset=utf-8` },
      });
    } catch {
      finish();
      if (timeout.aborted) return fail(504, 'MODEL_TIMEOUT', '剧情生成超时，请重试。');
      return upstreamFailure(502);
    }
  },
};
