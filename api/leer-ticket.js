// Función serverless de Vercel: recibe la foto y se la pide a Gemini (Google AI Studio).
// La clave de la API vive solo acá, en el servidor (variable de entorno).
const CATS = ["Combustible","Supermercado","Comida y restaurantes","Farmacia y salud","Transporte","Hogar","Ropa","Ocio","Servicios","Otros"];

const PROMPT =
  "Sos un lector de tickets y facturas de Argentina. Mirá la imagen y devolvé SOLO un objeto JSON con estas claves: " +
  '"comercio" (string), "fecha" (string YYYY-MM-DD, o "" si no se ve), "total" (número con punto decimal, ej 15432.50; el total final a pagar), "categoria" (una de: ' +
  CATS.join(", ") + "). " +
  'Los números argentinos usan punto para miles y coma para decimales: convertí bien. Si un dato no se lee, usá "" o 0.';

// Si Google cambia el nombre del modelo, podés cambiarlo con la variable GEMINI_MODEL sin tocar el código.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });

  const pass = process.env.APP_PASSWORD;
  if (pass && req.headers["x-app-password"] !== pass) {
    return res.status(401).json({ error: "Clave incorrecta" });
  }

  const image = req.body && req.body.image;
  if (typeof image !== "string" || !image || image.length > 4000000) {
    return res.status(400).json({ error: "Imagen inválida o demasiado grande" });
  }

  try {
    const r = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{
            parts: [
              { inline_data: { mime_type: "image/jpeg", data: image } },
              { text: PROMPT },
            ],
          }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
      }
    );
    const data = await r.json();
    if (!r.ok) {
      const msg = (data && data.error && data.error.message) || "Error de la API";
      return res.status(502).json({ error: msg });
    }

    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const text = parts.map(p => p.text || "").join("");
    const clean = text.replace(/```json|```/g, "").trim();
    return res.status(200).json(JSON.parse(clean));
  } catch (e) {
    return res.status(500).json({ error: "No se pudo leer el ticket" });
  }
}
