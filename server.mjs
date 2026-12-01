import { createServer } from "node:http";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { extname, resolve, join } from "node:path";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fetchLiveOffers } from "./scripts/fetch-offers.mjs";

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = resolve(".");
const DATA_DIR = join(ROOT_DIR, "data");
const DB_PATH = join(DATA_DIR, "perks.db");

mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    college TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS otp_codes (
    email TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function isStudentEmail(email) {
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split("@")[1] || "";
  return /(\.edu(\.[a-z]{2})?|\.ac\.[a-z]{2}|\.in)$/i.test(domain);
}

async function sendOtpEmail(toEmail, code) {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.OTP_FROM_EMAIL || "Student Perks Radar <onboarding@resend.dev>";

  if (!apiKey) {
    console.log(`[DEV OTP] Code for ${toEmail}: ${code}`);
    return { delivered: false, devCode: code };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject: "Your Student Perks Radar Login OTP",
      html: `<p>Your 6-digit login code is: <strong style="font-size:20px">${code}</strong></p><p>This code expires in 10 minutes.</p>`,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.warn(`Resend rejected delivery (${response.status}): ${errText}`);
    return {
      delivered: false,
      devCode: code,
      reason: "Resend sandbox only delivers to your verified Resend email.",
    };
  }

  return { delivered: true };
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  const [salt, originalHash] = storedHash.split(":");
  if (!salt || !originalHash) return false;
  const derived = scryptSync(password, salt, 64);
  const original = Buffer.from(originalHash, "hex");
  return derived.length === original.length && timingSafeEqual(derived, original);
}

function loadOffers() {
  const raw = readFileSync(join(ROOT_DIR, "offers.json"), "utf-8");
  return JSON.parse(raw);
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) cookies[key] = decodeURIComponent(rest.join("="));
  }
  return cookies;
}

function getAuthenticatedUser(req) {
  const { session } = parseCookies(req);
  if (!session) return null;

  const row = db
    .prepare(
      `SELECT users.id, users.name, users.email, users.college
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       WHERE sessions.token = ?`
    )
    .get(session);

  return row || null;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 100_000) {
        rejectBody(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      try {
        resolveBody(body ? JSON.parse(body) : {});
      } catch {
        rejectBody(new Error("Invalid JSON"));
      }
    });
    req.on("error", rejectBody);
  });
}

function createSessionCookie(token) {
  return `session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=604800`;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const { pathname } = url;

  try {
    if (req.method === "POST" && pathname === "/api/signup") {
      const { name, email, college, password } = await readJsonBody(req);

      if (!name?.trim() || !email?.trim() || !college?.trim() || !password) {
        return sendJson(res, 400, { error: "All fields are required." });
      }
      if (!isStudentEmail(email)) {
        return sendJson(res, 400, {
          error: "Please use a valid student email (e.g. .edu, .ac.in, .edu.in, .in).",
        });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { error: "Password must be at least 6 characters." });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existing = db
        .prepare("SELECT id FROM users WHERE email = ?")
        .get(normalizedEmail);
      if (existing) {
        return sendJson(res, 409, { error: "An account with this student email already exists." });
      }

      const now = new Date().toISOString();
      const insertResult = db
        .prepare(
          "INSERT INTO users (name, email, college, password_hash, created_at) VALUES (?, ?, ?, ?, ?)"
        )
        .run(name.trim(), normalizedEmail, college.trim(), hashPassword(password), now);

      const userId = Number(insertResult.lastInsertRowid);
      const token = randomBytes(32).toString("hex");
      db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
        token,
        userId,
        now
      );

      return sendJson(
        res,
        201,
        {
          user: { id: userId, name: name.trim(), email: normalizedEmail, college: college.trim() },
        },
        { "Set-Cookie": createSessionCookie(token) }
      );
    }

    if (req.method === "POST" && pathname === "/api/send-otp") {
      const { email } = await readJsonBody(req);
      if (!email?.trim()) {
        return sendJson(res, 400, { error: "Email is required." });
      }

      const normalizedEmail = email.trim().toLowerCase();
      if (!isStudentEmail(normalizedEmail)) {
        return sendJson(res, 400, {
          error: "Please use a valid student email (e.g. .edu, .ac.in, .edu.in, .in).",
        });
      }

      const user = db
        .prepare("SELECT id FROM users WHERE email = ?")
        .get(normalizedEmail);
      if (!user) {
        return sendJson(res, 404, {
          error: "No account found with this email. Please create a student account first.",
        });
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = Date.now() + 10 * 60 * 1000;

      db.prepare(
        "INSERT OR REPLACE INTO otp_codes (email, code, expires_at) VALUES (?, ?, ?)"
      ).run(normalizedEmail, code, expiresAt);

      const emailResult = await sendOtpEmail(normalizedEmail, code);
      return sendJson(res, 200, {
        ok: true,
        delivered: emailResult.delivered,
        message: emailResult.delivered
          ? "OTP sent to your email."
          : emailResult.reason
            ? `${emailResult.reason} Use Dev OTP below.`
            : "Email service not configured yet — use the dev OTP shown below.",
        ...(emailResult.devCode ? { devOtp: emailResult.devCode } : {}),
      });
    }

    if (req.method === "POST" && pathname === "/api/verify-otp") {
      const { email, code } = await readJsonBody(req);
      if (!email?.trim() || !code?.trim()) {
        return sendJson(res, 400, { error: "Email and OTP code are required." });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const otpRow = db
        .prepare("SELECT code, expires_at FROM otp_codes WHERE email = ?")
        .get(normalizedEmail);

      if (!otpRow || otpRow.code !== code.trim()) {
        return sendJson(res, 401, { error: "Invalid OTP code." });
      }
      if (Date.now() > otpRow.expires_at) {
        db.prepare("DELETE FROM otp_codes WHERE email = ?").run(normalizedEmail);
        return sendJson(res, 401, { error: "OTP expired. Please request a new code." });
      }

      const user = db
        .prepare("SELECT id, name, email, college FROM users WHERE email = ?")
        .get(normalizedEmail);
      if (!user) {
        return sendJson(res, 404, { error: "User not found." });
      }

      db.prepare("DELETE FROM otp_codes WHERE email = ?").run(normalizedEmail);

      const token = randomBytes(32).toString("hex");
      db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
        token,
        user.id,
        new Date().toISOString()
      );

      return sendJson(
        res,
        200,
        { user },
        { "Set-Cookie": createSessionCookie(token) }
      );
    }

    if (req.method === "POST" && pathname === "/api/login") {
      const { email, password } = await readJsonBody(req);
      if (!email?.trim() || !password) {
        return sendJson(res, 400, { error: "Email and password are required." });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const user = db
        .prepare("SELECT id, name, email, college, password_hash FROM users WHERE email = ?")
        .get(normalizedEmail);

      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: "Invalid email or password." });
      }

      const token = randomBytes(32).toString("hex");
      db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(
        token,
        user.id,
        new Date().toISOString()
      );

      return sendJson(
        res,
        200,
        {
          user: { id: user.id, name: user.name, email: user.email, college: user.college },
        },
        { "Set-Cookie": createSessionCookie(token) }
      );
    }

    if (req.method === "POST" && pathname === "/api/logout") {
      const { session } = parseCookies(req);
      if (session) {
        db.prepare("DELETE FROM sessions WHERE token = ?").run(session);
      }
      return sendJson(
        res,
        200,
        { ok: true },
        { "Set-Cookie": "session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0" }
      );
    }

    if (req.method === "GET" && pathname === "/api/me") {
      const user = getAuthenticatedUser(req);
      if (!user) {
        return sendJson(res, 401, { error: "Not logged in." });
      }
      return sendJson(res, 200, { user });
    }

    if (req.method === "GET" && pathname === "/api/offers") {
      const user = getAuthenticatedUser(req);
      if (!user) {
        return sendJson(res, 401, { error: "Please log in with a student email to view offers." });
      }
      return sendJson(res, 200, loadOffers());
    }

    if (req.method === "POST" && pathname === "/api/fetch-live") {
      const user = getAuthenticatedUser(req);
      if (!user) {
        return sendJson(res, 401, { error: "Please log in first." });
      }
      const result = await fetchLiveOffers({ offersPath: join(ROOT_DIR, "offers.json") });
      return sendJson(res, 200, {
        ...result,
        offers: loadOffers(),
      });
    }

    // Serve only public frontend files (keep offers.json & data/ behind API auth)
    const publicFiles = new Set(["/", "/index.html", "/style.css", "/app.js"]);
    if (req.method === "GET" && publicFiles.has(pathname)) {
      const target = pathname === "/" ? "index.html" : pathname.slice(1);
      const filePath = join(ROOT_DIR, target);
      if (existsSync(filePath)) {
        const ext = extname(filePath);
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(readFileSync(filePath));
        return;
      }
    }

    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: "Internal server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Student Perks Radar running at http://localhost:${PORT}`);
});
