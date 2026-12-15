# Gastos con tickets

Página + una función serverless que lee tickets con la API de Gemini (Google AI Studio).

## Estructura
- `index.html`  → la app (HTML puro)
- `api/leer-ticket.js` → función que llama a Gemini (la clave queda en el servidor)

## Subir a Vercel
1. Subí esta carpeta a un repositorio de GitHub.
2. En vercel.com: Add New → Project → elegí el repositorio → Deploy.
3. En Settings → Environment Variables agregá:
   - `GEMINI_API_KEY` → tu clave de https://aistudio.google.com/apikey
   - `APP_PASSWORD` → una clave inventada por vos, para que nadie más gaste tu cuota
   - (opcional) `GEMINI_MODEL` → si el modelo por defecto da error, poné acá otro nombre de modelo que veas en AI Studio
4. Redeploy (Deployments → ⋯ → Redeploy) para que tome las variables.

## Notas
- Los gastos se guardan en el navegador de cada persona (localStorage).
- Para cambiar categorías: editá `CATS` en `index.html` y en `api/leer-ticket.js`.
