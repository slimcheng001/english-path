import fs from "node:fs";
import path from "node:path";

const DEFAULTS = {
  HOST: "127.0.0.1",
  PORT: "3000",
  NODE_ENV: "development",
  DB_PATH: "server/data/english-path.sqlite",
  ALLOWED_ORIGIN: "",
  SESSION_TTL_HOURS: "168",
  AI_PROVIDER: "mock",
  DEEPSEEK_API_KEY: "",
  DEEPSEEK_BASE_URL: "https://api.deepseek.com",
  AI_MODEL: "deepseek-flash",
  AI_TIMEOUT_MS: "90000",
  AI_MAX_RETRIES: "2",
  AI_MAX_OUTPUT_TOKENS: "8000",
  AI_DAILY_CALL_LIMIT: "40",
  CURRICULUM_DIR: "curriculum",
  MAX_JSON_BYTES: "65536",
  LOGIN_RATE_MAX: "8",
  LOGIN_RATE_WINDOW_MS: "300000"
};

function parseDotEnv(contents) {
  const out = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Z][A-Z0-9_]*$/i.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function readDotEnv(file) {
  try {
    return parseDotEnv(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

export function loadConfig({ env = process.env, rootDir = process.cwd(), dotEnvFile } = {}) {
  const fileEnv = dotEnvFile ? readDotEnv(dotEnvFile) : readDotEnv(path.join(rootDir, ".env"));
  const merged = { ...DEFAULTS, ...fileEnv, ...env };
  const number = (key) => {
    const value = Number(merged[key]);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`配置项 ${key} 必须是合法数字，当前为 ${JSON.stringify(merged[key])}`);
    }
    return value;
  };

  const config = {
    nodeEnv: String(merged.NODE_ENV || "development"),
    host: String(merged.HOST),
    port: number("PORT"),
    dbPath: path.resolve(rootDir, String(merged.DB_PATH)),
    allowedOrigin: String(merged.ALLOWED_ORIGIN || "").trim(),
    sessionTtlHours: number("SESSION_TTL_HOURS"),
    ai: {
      provider: String(merged.AI_PROVIDER || "mock").toLowerCase(),
      apiKey: String(merged.DEEPSEEK_API_KEY || ""),
      baseUrl: String(merged.DEEPSEEK_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
      model: String(merged.AI_MODEL || "deepseek-flash"),
      timeoutMs: number("AI_TIMEOUT_MS"),
      maxRetries: number("AI_MAX_RETRIES"),
      maxOutputTokens: number("AI_MAX_OUTPUT_TOKENS"),
      dailyCallLimit: number("AI_DAILY_CALL_LIMIT")
    },
    curriculumDir: path.resolve(rootDir, String(merged.CURRICULUM_DIR)),
    maxJsonBytes: number("MAX_JSON_BYTES"),
    loginRate: {
      max: number("LOGIN_RATE_MAX"),
      windowMs: number("LOGIN_RATE_WINDOW_MS")
    }
  };

  if (config.nodeEnv === "production") {
    if (config.ai.provider === "deepseek" && !config.ai.apiKey) {
      throw new Error("生产环境使用 deepseek Provider 时必须配置 DEEPSEEK_API_KEY（只放在服务器环境变量）");
    }
    if (!config.allowedOrigin) {
      throw new Error("生产环境必须配置 ALLOWED_ORIGIN（前端正式域名）");
    }
    if (config.allowedOrigin.includes("*")) {
      throw new Error("ALLOWED_ORIGIN 不允许使用通配符");
    }
  }
  return config;
}

/** 启动前自检，返回人类可读的问题清单（不包含任何密钥明文）。 */
export function inspectConfig(config) {
  const problems = [];
  const notes = [];
  if (config.ai.provider === "deepseek") {
    if (!config.ai.apiKey) problems.push("AI_PROVIDER=deepseek 但缺少 DEEPSEEK_API_KEY");
    if (config.ai.apiKey && config.ai.apiKey.length < 20) notes.push("DEEPSEEK_API_KEY 长度异常，请确认是否为完整密钥");
  } else {
    notes.push("当前使用 mock Provider：只生成占位课程，不会调用真实模型");
  }
  if (config.nodeEnv !== "production" && !config.allowedOrigin) {
    notes.push("开发环境未设置 ALLOWED_ORIGIN：将允许任意来源的浏览器请求（仅限本地调试）");
  }
  if (!config.dbPath.includes("data")) notes.push(`数据库路径为 ${config.dbPath}，请确认不会被提交到 Git`);
  return { problems, notes, aiProvider: config.ai.provider, aiModel: config.ai.model };
}
