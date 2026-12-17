const crypto = require("node:crypto");

const SESSION_COOKIE = "gastos2_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7;
const DEFAULT_DRIVE_FOLDER_ID = "1eEzvST8xUiJTccrMndnsmRSRnFuvSgs2";
let cachedDriveToken = "";
let cachedDriveTokenExpiresAt = 0;

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

function getCookie(req, name) {
  const cookies = String(req.headers.cookie || "").split(";");
  const entry = cookies.find(cookie => cookie.trim().startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.trim().slice(name.length + 1)) : "";
}

function setCookie(res, name, value, maxAge, path = "/") {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function clearCookie(res, name, path = "/") {
  setCookie(res, name, "", 0, path);
}

function getAppBaseUrl() {
  const value = process.env.APP_BASE_URL;
  if (!value) throw new Error("Falta configurar APP_BASE_URL en Vercel.");
  return value.replace(/\/+$/, "");
}

function requiredAuthConfig() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const sessionSecret = process.env.APP_SESSION_SECRET;
  if (!clientId || !clientSecret || !sessionSecret || sessionSecret.length < 32) {
    throw new Error("Falta configurar OAuth de Google o APP_SESSION_SECRET (mínimo 32 caracteres) en Vercel.");
  }
  return { clientId, clientSecret, sessionSecret };
}

function allowedEmails() {
  return String(process.env.GOOGLE_ALLOWED_EMAILS || "")
    .split(",")
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

async function verifyGoogleIdToken(idToken) {
  const { clientId } = requiredAuthConfig();
  if (typeof idToken !== "string" || idToken.length < 20 || idToken.length > 10000) {
    throw new Error("La sesión de Google no es válida.");
  }
  const url = new URL("https://oauth2.googleapis.com/tokeninfo");
  url.searchParams.set("id_token", idToken);
  const response = await fetch(url);
  const claims = await response.json();
  if (!response.ok || claims.aud !== clientId ||
      !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
      Number(claims.exp) <= Math.floor(Date.now() / 1000) ||
      (claims.email_verified !== true && claims.email_verified !== "true")) {
    throw new Error("Google no pudo validar la cuenta. Volvé a iniciar sesión.");
  }
  const email = String(claims.email || "").toLowerCase();
  if (!allowedEmails().includes(email)) {
    throw new Error("Esta cuenta no está autorizada para usar Gastos.");
  }
  const name = String(claims.name || "").trim();
  return { email, name };
}

function createSession(email, name = "") {
  const { sessionSecret } = requiredAuthConfig();
  const payload = base64Url(JSON.stringify({
    email,
    name: String(name || "").trim(),
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE,
  }));
  const signature = crypto.createHmac("sha256", sessionSecret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function getSessionUser(req) {
  let token = "";
  try {
    token = getCookie(req, SESSION_COOKIE);
  } catch {
    return "";
  }
  if (!token || token.length > 2048) return "";
  const parts = token.split(".");
  if (parts.length !== 2) return "";
  const [payload, signature] = parts;
  let session;
  try {
    const { sessionSecret } = requiredAuthConfig();
    const expected = crypto.createHmac("sha256", sessionSecret).update(payload).digest("base64url");
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (actualBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return "";
    session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return "";
  }
  const email = String(session.email || "").toLowerCase();
  if (Number(session.exp) <= Math.floor(Date.now() / 1000) || !allowedEmails().includes(email)) return null;
  const name = String(session.name || "").trim();
  return { email, name: name || email.split("@")[0] };
}

function getSessionEmail(req) {
  return getSessionUser(req)?.email || "";
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    if (origin === new URL(getAppBaseUrl()).origin) return true;
  } catch {
    return false;
  }
  return process.env.NODE_ENV !== "production" &&
    ["http://localhost:5173", "http://localhost:3000"].includes(origin);
}

function requireAppUser(req, res) {
  if (!isAllowedOrigin(req)) {
    res.status(403).json({ error: "Origen no autorizado." });
    return "";
  }
  const email = getSessionEmail(req);
  if (!email) {
    res.status(401).json({ error: "Iniciá sesión con una cuenta autorizada." });
    return "";
  }
  return email;
}

async function getDriveAccessToken() {
  if (cachedDriveToken && cachedDriveTokenExpiresAt > Date.now() + 60000) return cachedDriveToken;

  const { clientId, clientSecret } = requiredAuthConfig();
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
  if (!refreshToken) throw new Error("Falta configurar GOOGLE_DRIVE_REFRESH_TOKEN en Vercel.");

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    cachedDriveToken = "";
    cachedDriveTokenExpiresAt = 0;
    throw new Error(data.error_description || "Google Drive rechazó la autorización. Revisá el token de Drive.");
  }
  cachedDriveToken = data.access_token;
  cachedDriveTokenExpiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
  return cachedDriveToken;
}

function getDriveFolderId() {
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID || DEFAULT_DRIVE_FOLDER_ID;
  if (!/^[A-Za-z0-9_-]+$/.test(folderId)) throw new Error("GOOGLE_DRIVE_FOLDER_ID no es válido.");
  return folderId;
}

module.exports = {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  allowedEmails,
  clearCookie,
  createSession,
  getAppBaseUrl,
  getCookie,
  getDriveAccessToken,
  getDriveFolderId,
  getSessionEmail,
  getSessionUser,
  requireAppUser,
  requiredAuthConfig,
  setCookie,
  verifyGoogleIdToken,
};
