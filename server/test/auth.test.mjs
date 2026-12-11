import test from "node:test";
import assert from "node:assert/strict";
import { startTestServer, bootstrapOwner, OWNER_EMAIL, OWNER_PASSWORD } from "./helpers.mjs";

test("健康检查无需登录且不泄露敏感配置", async () => {
  const server = await startTestServer();
  try {
    const res = await server.request("GET", "/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.service, "english-path-api");
    assert.ok(!JSON.stringify(res.body).includes("apiKey"));
  } finally {
    await server.close();
  }
});

test("未登录访问受保护接口返回 401", async () => {
  const server = await startTestServer();
  try {
    for (const [method, path] of [
      ["GET", "/api/me"],
      ["GET", "/api/progress"],
      ["GET", "/api/courses/drafts"],
      ["POST", "/api/courses/generate"]
    ]) {
      const res = await server.request(method, path, { body: method === "POST" ? {} : undefined });
      assert.equal(res.status, 401, `${method} ${path} 应返回 401`);
      assert.equal(res.body.error, "unauthenticated");
    }
  } finally {
    await server.close();
  }
});

test("首个账号可自举，重复自举被拒绝", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);
    assert.ok(token.length > 20);

    const me = await server.request("GET", "/api/me", { token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, OWNER_EMAIL);
    assert.equal(me.body.user.role, "owner");
    assert.equal(me.body.user.password_hash, undefined);

    const again = await server.request("POST", "/api/auth/bootstrap", {
      body: { email: "second@example.com", password: "AnotherPass123" }
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.error, "already_initialized");
  } finally {
    await server.close();
  }
});

test("弱密码被拒绝", async () => {
  const server = await startTestServer();
  try {
    const res = await server.request("POST", "/api/auth/bootstrap", {
      body: { email: "owner@example.com", password: "short" }
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "weak_password");
  } finally {
    await server.close();
  }
});

test("登录失败与成功，登出后 token 失效", async () => {
  const server = await startTestServer();
  try {
    const token = await bootstrapOwner(server);

    const wrong = await server.request("POST", "/api/auth/login", {
      body: { email: OWNER_EMAIL, password: "WrongPass123" }
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error, "invalid_credentials");

    const ok = await server.request("POST", "/api/auth/login", {
      body: { email: OWNER_EMAIL, password: OWNER_PASSWORD }
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.match(String(ok.headers.get("set-cookie")), /ep_session=/);
    assert.match(String(ok.headers.get("set-cookie")), /HttpOnly/);

    const logout = await server.request("POST", "/api/auth/logout", { token: ok.body.token });
    assert.equal(logout.status, 200);

    const after = await server.request("GET", "/api/me", { token: ok.body.token });
    assert.equal(after.status, 401);

    const stillValid = await server.request("GET", "/api/me", { token });
    assert.equal(stillValid.status, 200);
  } finally {
    await server.close();
  }
});
