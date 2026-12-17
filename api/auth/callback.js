const {
  SESSION_COOKIE,
  allowedEmails,
  clearCookie,
  createSession,
  getAppBaseUrl,
  getCookie,
  requiredAuthConfig,
  verifyGoogleIdToken,
} = require("../../server/google");

function serializeCookie(name, value, maxAge, path) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function redirectToLoginError(res, error) {
  let baseUrl = "/";
  try {
    baseUrl = `${getAppBaseUrl()}/`;
  } catch {
    baseUrl = "/";
  }
  res.statusCode = 302;
  res.setHeader("Location", `${baseUrl}?loginError=${encodeURIComponent(error)}`);
  res.end();
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const queryState = typeof req.query.state === "string" ? req.query.state : "";
  let cookieState = "";
  try {
    cookieState = getCookie(req, "gastos2_oauth_state");
  } catch {
    cookieState = "";
  }
  if (!queryState || !cookieState || queryState !== cookieState) {
    clearCookie(res, "gastos2_oauth_state", "/api/auth");
    return redirectToLoginError(res, "No se pudo validar el inicio de sesión. Intentá nuevamente.");
  }

  try {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code) throw new Error("Google no devolvió un código de autorización.");
    const { clientId, clientSecret } = requiredAuthConfig();
    const redirectUri = `${getAppBaseUrl()}/api/auth/callback`;
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.id_token) {
      throw new Error("Google no pudo completar el inicio de sesión.");
    }

    const googleUser = await verifyGoogleIdToken(tokenData.id_token);
    const email = googleUser.email;
    const name = googleUser.name;
    if (!allowedEmails().includes(email)) throw new Error("Esta cuenta no está autorizada para usar Gastos.");

    const sessionCookie = serializeCookie(SESSION_COOKIE, createSession(email, name), 60 * 60 * 24 * 7, "/");
    const stateCookie = serializeCookie("gastos2_oauth_state", "", 0, "/api/auth");
    res.setHeader("Set-Cookie", [sessionCookie, stateCookie]);
    res.statusCode = 302;
    res.setHeader("Location", `${getAppBaseUrl()}/app`);
    return res.end();
  } catch (error) {
    clearCookie(res, "gastos2_oauth_state", "/api/auth");
    return redirectToLoginError(res, error.message || "No se pudo iniciar sesión con Google.");
  }
};
