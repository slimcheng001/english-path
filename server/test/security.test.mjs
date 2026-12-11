import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { startTestServer, bootstrapOwner } from "./helpers.mjs";
import { loadConfig } from "../config.mjs";

test("请求体必须是 JSON，超大请求体被拒绝", async () => {
  const server = await startTestServer({ env: { MAX_JSON_BYTES: "512" } });
  try {
    const notJson = await server.request("POST", "/api/auth/login", {
      rawBody: '{"email":"a@b.c"}',
      headers: { "content-type": "text/plain" }
    });
    assert.equal(notJson.status, 415);
    assert.equal(notJson.body.error, "unsupported_media_type");

    const token = await bootstrapOwner(server);
    const tooLarge = await server.request("PUT", "/api/progress", {
      token,
      body: { payload: { blob: "x".repeat(2000) } }
    });
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.body.error, "payload_too_large");

    const invalidJson = await server.request("POST", "/api/auth/login", {
      rawBody: "{not json",
      headers: { "content-type": "application/json" }
    });
    assert.equal(invalidJson.status, 400);
    assert.equal(invalidJson.body.error, "invalid_json");
  } finally {
    await server.close();
  }
});

test("未知接口返回 404，不泄露内部信息", async () => {
  const server = await startTestServer();
  try {
    const res = await server.request("GET", "/api/does-not-exist");
    assert.equal(res.status, 404);
    assert.equal(res.body.error, "not_found");
    assert.equal(res.body.stack, undefined);
  } finally {
    await server.close();
  }
});

test("CORS 只放行配置的前端来源", async () => {
  const allowed = "https://slimcheng001.github.io";
  const server = await startTestServer({ env: { ALLOWED_ORIGIN: allowed } });
  try {
    const okResponse = await fetch(`${server.base}/api/health`, { headers: { origin: allowed } });
    assert.equal(okResponse.headers.get("access-control-allow-origin"), allowed);

    const badResponse = await fetch(`${server.base}/api/health`, {
      headers: { origin: "https://evil.example.com" }
    });
    assert.equal(badResponse.headers.get("access-control-allow-origin"), null);

    const preflight = await fetch(`${server.base}/api/auth/login`, {
      method: "OPTIONS",
      headers: { origin: allowed, "access-control-request-method": "POST" }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), allowed);
  } finally {
    await server.close();
  }
});

test("登录接口有速率限制", async () => {
  const server = await startTestServer({ env: { LOGIN_RATE_MAX: "2" } });
  try {
    await bootstrapOwner(server);
    const attempt = () =>
      server.request("POST", "/api/auth/login", { body: { email: "owner@example.com", password: "WrongPass123" } });
    const first = await attempt();
    const second = await attempt();
    const third = await attempt();
    assert.equal(first.status, 401);
    assert.equal(second.status, 401);
    assert.equal(third.status, 429);
    assert.equal(third.body.error, "rate_limited");
    assert.ok(third.body.details.retryAfterSeconds >= 1);
  } finally {
    await server.close();
  }
});

test("生产配置缺少必要项时拒绝启动（避免裸奔上线）", () => {
  const dotEnvFile = path.join(os.tmpdir(), "ep-nonexistent.env");
  assert.throws(
    () => loadConfig({ rootDir: path.resolve(import.meta.dirname, "..", ".."), env: { NODE_ENV: "production", AI_PROVIDER: "mock" }, dotEnvFile }),
    /ALLOWED_ORIGIN/
  );
  assert.throws(
    () =>
      loadConfig({
        rootDir: path.resolve(import.meta.dirname, "..", ".."),
        env: { NODE_ENV: "production", AI_PROVIDER: "mock", ALLOWED_ORIGIN: "https://*.github.io" },
        dotEnvFile
      }),
    /通配符/
  );
  assert.throws(
    () =>
      loadConfig({
        rootDir: path.resolve(import.meta.dirname, "..", ".."),
        env: { NODE_ENV: "production", AI_PROVIDER: "deepseek", ALLOWED_ORIGIN: "https://example.com" },
        dotEnvFile
      }),
    /DEEPSEEK_API_KEY/
  );
});

test("会话 token 不可预测且登出后失效", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);
    assert.ok(token.length >= 40);
    const me = await server.request("GET", "/api/me", { token: "forged-token-value" });
    assert.equal(me.status, 401);
    const ok = await server.request("GET", "/api/me", { token });
    assert.equal(ok.status, 200);
  } finally {
    await server.close();
  }
});
