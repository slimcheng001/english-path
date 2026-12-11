import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { loadConfig } from "../config.mjs";
import { openDatabase } from "../db.mjs";
import { createProvider } from "../provider.mjs";
import { createServer } from "../app.mjs";

export const repoRoot = path.resolve(import.meta.dirname, "..", "..");
export const OWNER_EMAIL = "owner@example.com";
export const OWNER_PASSWORD = "TestPass123";

export async function startTestServer({ env = {}, provider } = {}) {
  const dbPath = path.join(os.tmpdir(), `ep-test-${crypto.randomUUID()}.sqlite`);
  const config = loadConfig({
    rootDir: repoRoot,
    env: {
      NODE_ENV: "test",
      DB_PATH: dbPath,
      AI_PROVIDER: "mock",
      ALLOWED_ORIGIN: "",
      LOGIN_RATE_MAX: "50",
      ...env
    },
    dotEnvFile: path.join(os.tmpdir(), "ep-nonexistent.env")
  });
  const db = openDatabase(dbPath);
  const activeProvider = provider || createProvider(config);
  const { server } = createServer({ db, config, provider: activeProvider });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const request = async (method, apiPath, { body, token, headers = {}, rawBody } = {}) => {
    const init = { method, headers: { ...headers } };
    if (body !== undefined) {
      init.headers["content-type"] = init.headers["content-type"] || "application/json";
      init.body = JSON.stringify(body);
    } else if (rawBody !== undefined) {
      init.body = rawBody;
    }
    if (token) init.headers.authorization = `Bearer ${token}`;
    const response = await fetch(base + apiPath, init);
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    return { status: response.status, body: parsed, headers: response.headers };
  };

  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    try {
      db.close();
    } catch {
      /* ignore */
    }
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.rmSync(dbPath + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
  };

  return { base, config, db, provider: activeProvider, request, close };
}

export async function bootstrapOwner(server) {
  const result = await server.request("POST", "/api/auth/bootstrap", {
    body: { email: OWNER_EMAIL, password: OWNER_PASSWORD }
  });
  if (result.status !== 201) {
    throw new Error(`bootstrap 失败：${result.status} ${JSON.stringify(result.body)}`);
  }
  return result.body.token;
}

export async function generateMockCourseText(week = 3, bannedWords = new Set()) {
  const config = loadConfig({
    rootDir: repoRoot,
    env: { NODE_ENV: "test", DB_PATH: ":memory:", AI_PROVIDER: "mock", ALLOWED_ORIGIN: "" },
    dotEnvFile: path.join(os.tmpdir(), "ep-nonexistent.env")
  });
  const provider = createProvider(config);
  const result = await provider.generateCourse({
    week,
    courseId: `EP-S1-W${String(week).padStart(2, "0")}`,
    bannedWords
  });
  return JSON.parse(result.text);
}
