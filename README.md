# Gastos con tickets (versión final)

Carpeta lista para subir a Vercel (o Netlify, GitHub Pages). No necesita servidor ni variables de entorno.

## Subir a Vercel
1. Subí ESTA carpeta (con todos los archivos) a GitHub, o arrastrala a vercel.com/new.
2. Deploy. Listo.

## Usar
1. Abrí la página: ya trae la clave y el modelo (gemini-3.5-flash-lite) integrados. En ⚙ podés usar otra clave u otro modelo.
2. Sacá fotos (📷) o elegí varias de la galería (🖼). Hasta 6 por tanda, se leen en 1 sola solicitud.
3. Revisá cada ticket y guardá.

## Instalar en el teléfono
- Android (Chrome): menú ⋮ → "Instalar app" / "Agregar a pantalla principal".
- iPhone (Safari): botón Compartir → "Agregar a pantalla de inicio".
(Solo funciona con la página publicada, no abriendo el archivo local.)

## Notas
- Clave y gastos se guardan en cada dispositivo. Usá ⚙ → Exportar copia para respaldar o pasar a otro teléfono.
- Si el modelo por defecto da error, cambiá el nombre en ⚙ Ajustes.

## Importante sobre la clave
La clave está escrita dentro de `index.html`. Cualquiera que abra la página publicada puede verla. Usala solo si el link es privado (Vercel: Settings → Deployment Protection) o no lo compartís. Si se filtra, borrala y creá otra en aistudio.google.com/apikey.
