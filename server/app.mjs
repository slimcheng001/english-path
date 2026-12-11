import http from "node:http";
import crypto from "node:crypto";
import {
  readJson,
  json,
  HttpError,
  createRouter,
  createRateLimiter,
  clientIp,
  serializeError,
  addSecurityHeaders
} from "./http.mjs";
import {
  requireUser,
  getSessionUser,
  createSession,
  deleteSession,
  requestToken,
  hashPassword,
  verifyPassword,
  assertPasswordStrength,
  sessionCookie,
  clearSessionCookie
} from "./auth.mjs";
import { audit, nowIso } from "./db.mjs";
import { loadCurriculumSnapshot, historySummary } from "./curriculum.mjs";
import {
  generateDraft,
  reviseDraft,
  getDraft,
  listDrafts,
  reviewDraft,
  publishDraft,
  listPublished,
  getPublished,
  listVersions,
  rollbackCourse,
  nextWeekNumber
} from "./pipeline.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function enforceRate(limiter, key) {
  const result = limiter(key);
  if (result.allowed) return;
  throw new HttpError(429, "rate_limited", "请求过于频繁，请稍后再试", {
    retryAfterSeconds: result.retryAfterSeconds
  });
}

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role, createdAt: user.created_at };
}

export function createApp({ db, config, provider }) {
  const router = createRouter();
  const loginLimiter = createRateLimiter({ max: config.loginRate.max, windowMs: config.loginRate.windowMs });
  const generateLimiter = createRateLimiter({ max: 6, windowMs: 3600 * 1000 });
  const genericLimiter = createRateLimiter({ max: 240, windowMs: 60 * 1000 });

  const cookieOptions = () => ({
    secure: config.nodeEnv === "production" || Boolean(config.allowedOrigin.startsWith("https://")),
    maxAgeSeconds: Math.floor(config.sessionTtlHours * 3600)
  });

  router.get("/api/health", () => ({
    body: {
      ok: true,
      service: "english-path-api",
      version: "0.2.0",
      time: nowIso(),
      ai: { provider: config.ai.provider, model: config.ai.model },
      limits: { maxJsonBytes: config.maxJsonBytes, sessionTtlHours: config.sessionTtlHours }
    }
  }));

  router.post("/api/auth/bootstrap", ({ body }) => {
    const existing = db.prepare("SELECT COUNT(*) AS count FROM users").get();
    if (Number(existing.count) > 0) {
      throw new HttpError(409, "already_initialized", "已存在账号，请直接登录");
    }
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, "invalid_email", "邮箱格式不正确");
    assertPasswordStrength(body.password);
    const { hash, salt } = hashPassword(body.password);
    const at = nowIso();
    const result = db
      .prepare("INSERT INTO users(email, password_hash, password_salt, role, created_at) VALUES(?, ?, ?, 'owner', ?)")
      .run(email, hash, salt, at);
    const userId = Number(result.lastInsertRowid);
    const session = createSession(db, userId, config.sessionTtlHours);
    audit(db, { actor: email, action: "auth.bootstrap", target: `user:${userId}` });
    return {
      status: 201,
      body: { ok: true, user: { id: userId, email, role: "owner", createdAt: at }, token: session.token, expiresAt: session.expiresAt },
      headers: { "set-cookie": sessionCookie(session.token, cookieOptions()) }
    };
  });

  router.post("/api/auth/login", ({ req, body }) => {
    enforceRate(loginLimiter, `login:${clientIp(req)}`);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) throw new HttpError(400, "credentials_required", "需要邮箱和密码");
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    const invalid = () => new HttpError(401, "invalid_credentials", "邮箱或密码不正确");
    if (!user) throw invalid();
    if (!verifyPassword(password, user.password_hash, user.password_salt)) throw invalid();
    const session = createSession(db, user.id, config.sessionTtlHours);
    audit(db, { actor: email, action: "auth.login", target: `user:${user.id}` });
    return {
      body: { ok: true, user: publicUser(user), token: session.token, expiresAt: session.expiresAt },
      headers: { "set-cookie": sessionCookie(session.token, cookieOptions()) }
    };
  });

  router.post("/api/auth/logout", ({ req }) => {
    const token = requestToken(req);
    deleteSession(db, token);
    return { body: { ok: true }, headers: { "set-cookie": clearSessionCookie() } };
  });

  router.get("/api/me", ({ req }) => ({ body: { ok: true, user: publicUser(requireUser(db, req)) } }));

  router.get("/api/progress", ({ req }) => {
    const user = requireUser(db, req);
    const row = db.prepare("SELECT payload, revision, updated_at FROM progress_snapshots WHERE user_id = ?").get(user.id);
    if (!row) return { body: { ok: true, progress: null } };
    return {
      body: { ok: true, progress: { payload: JSON.parse(row.payload), revision: row.revision, updatedAt: row.updated_at } }
    };
  });

  router.put("/api/progress", ({ req, body }) => {
    const user = requireUser(db, req);
    if (!body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
      throw new HttpError(400, "invalid_payload", "payload 必须是对象");
    }
    const current = db.prepare("SELECT revision, payload FROM progress_snapshots WHERE user_id = ?").get(user.id);
    const baseRevision = Number.isInteger(body.baseRevision) ? body.baseRevision : null;
    if (current && baseRevision !== null && baseRevision !== current.revision) {
      throw new HttpError(409, "revision_conflict", "云端记录已被其他设备更新，请先合并", {
        currentRevision: current.revision,
        currentPayload: JSON.parse(current.payload)
      });
    }
    const revision = (current?.revision || 0) + 1;
    const at = nowIso();
    db.prepare(
      `INSERT INTO progress_snapshots(user_id, payload, revision, updated_at) VALUES(?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET payload = excluded.payload, revision = excluded.revision, updated_at = excluded.updated_at`
    ).run(user.id, JSON.stringify(body.payload), revision, at);
    audit(db, { actor: user.email, action: "progress.update", target: `user:${user.id}`, detail: { revision } });
    return { body: { ok: true, revision, updatedAt: at } };
  });

  router.post("/api/progress/weekly", ({ req, body }) => {
    const user = requireUser(db, req);
    const week = Number(body.week);
    if (!Number.isInteger(week) || week < 1 || week > 52) throw new HttpError(400, "invalid_week", "week 必须是 1—52 的整数");
    if (!body.payload || typeof body.payload !== "object") throw new HttpError(400, "invalid_payload", "payload 必须是对象");
    const at = nowIso();
    db.prepare("INSERT INTO weekly_reports(user_id, week, payload, created_at) VALUES(?, ?, ?, ?)").run(
      user.id,
      week,
      JSON.stringify(body.payload),
      at
    );
    audit(db, { actor: user.email, action: "progress.weekly", target: `week:${week}` });
    return { status: 201, body: { ok: true, week, createdAt: at } };
  });

  router.get("/api/progress/weekly", ({ req, url }) => {
    const user = requireUser(db, req);
    const weekParam = url.searchParams.get("week");
    const rows = weekParam
      ? db.prepare("SELECT id, week, payload, created_at FROM weekly_reports WHERE user_id = ? AND week = ? ORDER BY id DESC").all(user.id, Number(weekParam))
      : db.prepare("SELECT id, week, payload, created_at FROM weekly_reports WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(user.id);
    return {
      body: {
        ok: true,
        reports: rows.map((row) => ({ id: row.id, week: row.week, payload: JSON.parse(row.payload), createdAt: row.created_at }))
      }
    };
  });

  router.get("/api/curriculum/summary", ({ req }) => {
    requireUser(db, req);
    const snapshot = loadCurriculumSnapshot(config.curriculumDir);
    return {
      body: {
        ok: true,
        summary: historySummary(snapshot),
        nextWeek: nextWeekNumber(db, snapshot)
      }
    };
  });

  router.get("/api/courses", () => ({ body: { ok: true, courses: listPublished(db) } }));

  // 注意顺序：/api/courses/drafts 必须注册在 /api/courses/:courseId 之前，
  // 否则 "drafts" 会被当作 courseId 参数匹配。
  router.get("/api/courses/drafts", ({ req }) => {
    requireUser(db, req);
    return { body: { ok: true, drafts: listDrafts(db) } };
  });

  router.get("/api/courses/drafts/:id", ({ req, params }) => {
    requireUser(db, req);
    const draft = getDraft(db, params.id);
    if (!draft) throw new HttpError(404, "draft_not_found", "草稿不存在");
    return { body: { ok: true, draft } };
  });

  router.get("/api/courses/:courseId", ({ params }) => {
    const course = getPublished(db, params.courseId);
    if (!course) throw new HttpError(404, "course_not_found", "该课程尚未发布");
    return { body: { ok: true, course } };
  });

  router.get("/api/courses/:courseId/versions", ({ req, params }) => {
    requireUser(db, req);
    return { body: { ok: true, versions: listVersions(db, params.courseId) } };
  });

  router.post("/api/courses/generate", async ({ req, body }) => {
    const user = requireUser(db, req);
    enforceRate(generateLimiter, `generate:${user.id}`);
    const week = body.week === undefined ? undefined : Number(body.week);
    if (week !== undefined && (!Number.isInteger(week) || week < 1 || week > 52)) {
      throw new HttpError(400, "invalid_week", "week 必须是 1—52 的整数");
    }
    const result = await generateDraft({ db, config, provider, week, actor: user.email, userId: user.id });
    return { status: 201, body: { ok: true, ...result } };
  });

  router.post("/api/courses/drafts/:id/review", ({ req, params, body }) => {
    const user = requireUser(db, req);
    const approve = body.approve === true;
    const draft = reviewDraft({ db, config, draftId: params.id, approve, feedback: String(body.feedback || ""), actor: user.email });
    return { body: { ok: true, draft } };
  });

  router.post("/api/courses/drafts/:id/revise", async ({ req, params, body }) => {
    const user = requireUser(db, req);
    enforceRate(generateLimiter, `revise:${user.id}`);
    const result = await reviseDraft({
      db,
      config,
      provider,
      draftId: params.id,
      feedback: String(body.feedback || ""),
      actor: user.email,
      userId: user.id
    });
    return { body: { ok: true, ...result } };
  });

  router.post("/api/courses/drafts/:id/publish", ({ req, params, body }) => {
    const user = requireUser(db, req);
    const result = publishDraft({ db, config, draftId: params.id, confirm: body.confirm === true, actor: user.email });
    return { status: 201, body: { ok: true, published: result } };
  });

  router.post("/api/courses/:courseId/rollback", ({ req, params, body }) => {
    const user = requireUser(db, req);
    const version = Number(body.version);
    if (!Number.isInteger(version) || version < 1) throw new HttpError(400, "invalid_version", "version 必须是正整数");
    const result = rollbackCourse({ db, courseId: params.courseId, version, actor: user.email });
    return { body: { ok: true, rolledBack: result } };
  });

  const corsAllowed = (origin) => {
    if (!origin) return false;
    if (!config.allowedOrigin) return config.nodeEnv !== "production";
    return origin === config.allowedOrigin;
  };

  const handler = async (req, res) => {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    res.setHeader("x-request-id", requestId);
    addSecurityHeaders(res);

    const origin = req.headers.origin;
    if (corsAllowed(origin)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      res.setHeader("access-control-allow-methods", "GET,POST,PUT,DELETE,OPTIONS");
      res.setHeader("access-control-allow-headers", "content-type,authorization");
      res.setHeader("access-control-max-age", "600");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    } catch {
      json(res, 400, { ok: false, error: "bad_request", message: "请求地址不合法" });
      return;
    }

    const matched = router.match(req.method, url.pathname);
    if (!matched) {
      json(res, 404, { ok: false, error: "not_found", message: "接口不存在" });
      return;
    }

    try {
      enforceRate(genericLimiter, `ip:${clientIp(req)}`);
      const body = req.method === "POST" || req.method === "PUT" ? await readJson(req, config.maxJsonBytes) : {};
      const result = await matched.handler({ req, res, params: matched.params, url, body, requestId });
      const status = result?.status ?? 200;
      json(res, status, result?.body ?? { ok: true }, result?.headers ?? {});
    } catch (error) {
      const serialized = serializeError(error);
      const message = error instanceof HttpError ? error.message : error?.message || "unknown_error";
      console.error(
        JSON.stringify({
          level: "error",
          at: nowIso(),
          requestId,
          method: req.method,
          path: url.pathname,
          status: serialized.status,
          error: serialized.body.error,
          message: String(message).slice(0, 300),
          ms: Date.now() - startedAt
        })
      );
      if (!res.headersSent) json(res, serialized.status, serialized.body);
      else res.end();
    }
  };

  return { router, handler };
}

export function createServer({ db, config, provider }) {
  const app = createApp({ db, config, provider });
  const server = http.createServer(app.handler);
  server.requestTimeout = 120000;
  server.headersTimeout = 30000;
  return { server, app };
}
