# Gastos con tickets

App React construida con Vite y una función serverless de Vercel para consultar Gemini.

## Desarrollo
1. Instalá las dependencias con `npm install`.
2. Iniciá la interfaz con `npm run dev`.
3. Generá la versión de producción con `npm run build` (Vite crea `dist/`).

La ruta `/api/gemini` es una función serverless de Vercel. Para probarla localmente, usá `vercel dev` con la variable `GEMINI_API_KEY` configurada.

## Subir a Vercel
1. Importá el repositorio en Vercel; detecta Vite y publica la salida de producción.
2. En **Settings → Environment Variables**, agregá `GEMINI_API_KEY` con una clave nueva de Google AI Studio.
3. Volvé a desplegar el proyecto.

La función `api/gemini.js` usa esa variable en el servidor; la clave no se incluye en `index.html` ni se envía al navegador. Este proyecto necesita Vercel (u otro hosting que ejecute una función Node equivalente); un hosting puramente estático no puede ejecutar el endpoint.

## Usar
1. Abrí la página. El modelo inicial es `gemini-3.5-flash-lite`; podés cambiarlo en ⚙.
2. Sacá fotos (📷) o elegí varias de la galería (🖼). Hasta 6 por tanda, se leen en 1 sola solicitud.
3. Revisá cada ticket y guardá.
4. En el resumen podés fijar topes mensuales por categoría; el historial permite buscar comercios, filtrar categorías y fechas, y ver el gasto mes a mes.
5. Si corregís la categoría de un gasto, la app recuerda esa categoría para los próximos tickets del mismo comercio. Podés editar o borrar esas reglas desde ⚙.

## Instalar en el teléfono
- Android (Chrome): menú ⋮ → "Instalar app" / "Agregar a pantalla principal".
- iPhone (Safari): botón Compartir → "Agregar a pantalla de inicio".
(Solo funciona con la página publicada, no abriendo el archivo local.)

## Notas
- Los gastos, presupuestos, reglas de comercio y preferencias del modelo se guardan en cada dispositivo. Usá ⚙ → Exportar copia para respaldar o pasar a otro teléfono.
- Si el modelo por defecto da error, cambiá el nombre en ⚙ Ajustes.

## Importante sobre la clave
No agregues la clave al código ni a archivos versionados. Configurá `GEMINI_API_KEY` como variable de entorno en Vercel. Como el endpoint usa esa clave para las solicitudes, protegé también el acceso al sitio (por ejemplo, con **Vercel Deployment Protection**) para evitar que terceros consuman tu cuota. Si una clave ya estuvo en el código o se compartió, revocala y generá otra en Google AI Studio.
