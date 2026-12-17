const crypto = require("node:crypto");
const {
  SESSION_COOKIE,
  clearCookie,
  getAppBaseUrl,
  getSessionEmail,
  getSessionUser,
  requiredAuthConfig,
  setCookie,
} = require("../server/google");

function getMode(req) {
  return typeof req.query.mode === "string" ? req.query.mode : "";
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const mode = getMode(req);

  if (mode === "session" && req.method === "GET") {
    const user = getSessionUser(req);
    if (!user) return res.status(401).json({ error: "No hay una sesión activa." });
    return res.status(200).json(user);
  }

  if (mode === "logout" && req.method === "POST") {
    clearCookie(res, SESSION_COOKIE);
    return res.status(200).json({ ok: true });
  }

  if (mode === "start" && req.method === "GET") {
    try {
      const { clientId } = requiredAuthConfig();
      const redirectUri = `${getAppBaseUrl()}/api/auth/callback`;
      const state = crypto.randomBytes(32).toString("base64url");
      const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorizationUrl.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
      }).toString();
      setCookie(res, "gastos2_oauth_state", state, 600, "/api/auth");
      res.statusCode = 302;
      res.setHeader("Location", authorizationUrl.toString());
      return res.end();
    } catch (error) {
      return res.status(500).json({ error: error.message || "No se pudo iniciar Google OAuth." });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: "Método o acción no permitidos." });
};
