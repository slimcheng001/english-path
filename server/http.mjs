export class HttpError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function json(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers
  });
  res.end(payload);
}

export function addSecurityHeaders(res) {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cross-origin-resource-policy", "same-site");
}

export async function readJson(req, maxBytes = 65536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new HttpError(413, "payload_too_large", `请求体超过 ${maxBytes} 字节上限`);
    }
    chunks.push(chunk);
  }
  // 没有请求体时（例如 POST /api/auth/logout）不强制 Content-Type。
  if (size === 0) return {};
  const contentType = String(req.headers["content-type"] || "");
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "请求头必须声明 application/json");
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "请求体不是合法 JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "invalid_json", "请求体必须是 JSON 对象");
  }
  return parsed;
}

export function createRouter() {
  const routes = [];
  const register = (method, pattern, handler) => {
    routes.push({ method, parts: pattern.split("/").filter(Boolean), handler });
  };
  const match = (method, pathname) => {
    const segments = pathname.split("/").filter(Boolean);
    for (const route of routes) {
      if (route.method !== method) continue;
      if (route.parts.length !== segments.length) continue;
      const params = {};
      let matched = true;
      for (let i = 0; i < segments.length; i += 1) {
        const part = route.parts[i];
        if (part.startsWith(":")) {
          params[part.slice(1)] = decodeURIComponent(segments[i]);
        } else if (part !== segments[i]) {
          matched = false;
          break;
        }
      }
      if (matched) return { handler: route.handler, params };
    }
    return null;
  };
  return {
    get: (pattern, handler) => register("GET", pattern, handler),
    post: (pattern, handler) => register("POST", pattern, handler),
    put: (pattern, handler) => register("PUT", pattern, handler),
    delete: (pattern, handler) => register("DELETE", pattern, handler),
    match,
    get size() {
      return routes.length;
    }
  };
}

export function createRateLimiter({ windowMs = 60000, max = 10 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      bucket = { start: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 5000) {
      for (const [bucketKey, value] of buckets) {
        if (now - value.start >= windowMs * 2) buckets.delete(bucketKey);
      }
    }
    const allowed = bucket.count <= max;
    return {
      allowed,
      retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((bucket.start + windowMs - now) / 1000))
    };
  };
}

export function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return String(req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

export function serializeError(error) {
  if (error instanceof HttpError) {
    return { status: error.status, body: { ok: false, error: error.code, message: error.message, details: error.details } };
  }
  return {
    status: 500,
    body: { ok: false, error: "internal_error", message: "服务器内部错误" }
  };
}
