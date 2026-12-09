const crypto = require("crypto");
const { promisify } = require("util");
const { query, withTransaction } = require("../config/db");
const { writeAuditLog } = require("./auditService");

const scryptAsync = promisify(crypto.scrypt);

const SESSION_COOKIE_NAME = "tv_session";
const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Used during login when an email does not exist to reduce timing side channels
const DUMMY_PASSWORD_HASH =
  "scrypt$000102030405060708090a0b0c0d0e0f$" + "00".repeat(SCRYPT_KEYLEN);

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const [, salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (expectedBuf.length !== SCRYPT_KEYLEN) return false;

  const derivedBuf = await scryptAsync(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS);
  return crypto.timingSafeEqual(expectedBuf, derivedBuf);
}

function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateSessionToken() {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return { rawToken, tokenHash: hashSessionToken(rawToken) };
}

function getSessionTtlMs() {
  const hours = Number(process.env.SESSION_TTL_HOURS) || 24;
  return hours * 60 * 60 * 1000;
}

function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: getSessionTtlMs(),
  };
}

async function signupUser({ name, email, password, ip, userAgent }) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (cleanName.length < 2 || cleanName.length > 100) {
    throw createHttpError(400, "Name must be between 2 and 100 characters");
  }
  if (!EMAIL_REGEX.test(cleanEmail)) {
    throw createHttpError(400, "A valid email address is required");
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw createHttpError(400, "Password must be between 8 and 128 characters");
  }

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  const { rawToken, tokenHash } = generateSessionToken();
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  try {
    const user = await withTransaction(async (client) => {
      const userRes = await client.query(
        `INSERT INTO users (id, email, name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'user')
         RETURNING id, email, name, role, created_at`,
        [userId, cleanEmail, cleanName, passwordHash]
      );
      const createdUser = userRes.rows[0];

      await client.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at)
         VALUES ($1, $2, $3)`,
        [tokenHash, createdUser.id, expiresAt]
      );

      await writeAuditLog(client, {
        actorId: createdUser.id,
        actorEmail: createdUser.email,
        action: "SIGNUP",
        metadata: { ip: ip || null, userAgent: userAgent || null },
      });

      return createdUser;
    });

    return { user, rawToken };
  } catch (err) {
    if (err.code === "23505") {
      throw createHttpError(409, "An account with that email already exists");
    }
    throw err;
  }
}

async function loginUser({ email, password, ip, userAgent }) {
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanEmail || typeof password !== "string" || !password) {
    throw createHttpError(400, "Email and password are required");
  }

  const res = await query(
    "SELECT id, email, name, password_hash, role, created_at FROM users WHERE email = $1",
    [cleanEmail]
  );
  const row = res.rows[0];

  const validPassword = await verifyPassword(
    password,
    row ? row.password_hash : DUMMY_PASSWORD_HASH
  );

  if (!row || !validPassword) {
    throw createHttpError(401, "Invalid email or password");
  }

  const { rawToken, tokenHash } = generateSessionToken();
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, $3)`,
      [tokenHash, row.id, expiresAt]
    );

    await writeAuditLog(client, {
      actorId: row.id,
      actorEmail: row.email,
      action: "LOGIN",
      metadata: { ip: ip || null, userAgent: userAgent || null },
    });
  });

  const user = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    created_at: row.created_at,
  };

  return { user, rawToken };
}

async function logoutSession({ tokenHash, user, ip, userAgent }) {
  await withTransaction(async (client) => {
    await client.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
    await writeAuditLog(client, {
      actorId: user.id,
      actorEmail: user.email,
      action: "LOGOUT",
      metadata: { ip: ip || null, userAgent: userAgent || null },
    });
  });
}

module.exports = {
  SESSION_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  hashSessionToken,
  getSessionCookieOptions,
  signupUser,
  loginUser,
  logoutSession,
};