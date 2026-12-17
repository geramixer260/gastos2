const { requireAppUser } = require("../server/google");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: { message: "Método no permitido." } });
  }
  if (!requireAppUser(req, res)) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: "Falta configurar GEMINI_API_KEY en el servidor." } });
  }

  const { model, contents, generationConfig } = req.body || {};
  if (
    typeof model !== "string" ||
    !/^[a-zA-Z0-9._-]{1,100}$/.test(model) ||
    !Array.isArray(contents) ||
    contents.length !== 1 ||
    !Array.isArray(contents[0].parts)
  ) {
    return res.status(400).json({ error: { message: "La solicitud a Gemini no es válida." } });
  }

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent",
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents, generationConfig })
      }
    );
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch {
    return res.status(502).json({ error: { message: "No se pudo conectar con Google Gemini." } });
  }
};
