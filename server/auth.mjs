import crypto from "node:crypto";
import { HttpError } from "./http.mjs";

export const SESSION_COOKIE = "ep_session";

export function sha256(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function assertPasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new HttpError(400, "weak_password", "密码至少 8 位");
  }
  if (password.length > 200) {
    throw new HttpError(400, "weak_password", "密码过长");
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new HttpError(400, "weak_password", "密码必须同时包含字母和数字");
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

export function verifyPassword(password, hash, salt) {
  const candidate = crypto.scryptSync(String(password), String(salt), 64);
  const stored = Buffer.from(String(hash), "hex");
  if (stored.length !== candidate.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

export function createSession(db, userId, ttlHours) {
  const token = crypto.randomBytes(32).toString("base64url");
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + ttlHours * 3600 * 1000);
  db.prepare("INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES(?, ?, ?, ?)").run(
    sha256(token),
    userId,
    createdAt.toISOString(),
    expiresAt.toISOString()
  );
  return { token, expiresAt: expiresAt.toISOString() };
}

export function deleteSession(db, token) {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
}

export function bearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function cookieToken(req) {
  const header = req.headers.cookie;
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function requestToken(req) {
  return bearerToken(req) || cookieToken(req);
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const row = db
    .prepare("SELECT token_hash, user_id, expires_at FROM sessions WHERE token_hash = ?")
    .get(sha256(token));
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(row.token_hash);
    return null;
  }
  const user = db.prepare("SELECT id, email, role, created_at FROM users WHERE id = ?").get(row.user_id);
  return user || null;
}

export function requireUser(db, req) {
  const user = getSessionUser(db, requestToken(req));
  if (!user) {
    throw new HttpError(401, "unauthenticated", "需要先登录");
  }
  return user;
}

export function sessionCookie(token, { secure = false, maxAgeSeconds = 0 } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/"
  ];
  if (secure) parts.push("Secure");
  if (maxAgeSeconds > 0) parts.push(`Max-Age=${maxAgeSeconds}`);
  return parts.join("; ");
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
}
