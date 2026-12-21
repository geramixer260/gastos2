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
4. En **Settings → Domains**, agregá `www.pumpster.com.ar` al proyecto y configurá en el proveedor del dominio los registros DNS que indique Vercel. Si también usás `pumpster.com.ar`, configurá ese dominio para redirigir a `www.pumpster.com.ar`.

La función `api/gemini.js` usa esa variable en el servidor; la clave no se incluye en `index.html` ni se envía al navegador. Este proyecto necesita Vercel (u otro hosting que ejecute una función Node equivalente); un hosting puramente estático no puede ejecutar el endpoint.

## Sincronización privada con Google Drive
La app usa la carpeta compartida `1eEzvST8xUiJTccrMndnsmRSRnFuvSgs2` como almacenamiento central. Guarda un archivo `gastos2-data.json` con gastos, proveedores, clientes, movimientos de caja, categorías, presupuestos y asociaciones de CUIT. Google Drive conserva los datos compartidos y los archivos de respaldo de comprobantes; el navegador mantiene además una copia local. Los cambios se sincronizan automáticamente y se consultan cada 25 segundos. Las fotos y los datos compartidos solo se entregan a usuarios que hayan iniciado sesión con una cuenta autorizada. No hay una base de datos SQL configurada en esta versión.

Cada gasto conserva proveedor (`supplierId`), concepto, estado de facturación, factura/CAE, IVA, entrega y estado de pago. Los gastos pendientes se suman por proveedor; al pagarlos, se registran como egresos en el libro de caja con la cuenta elegida. Los cobros manuales se guardan como ingresos. Clientes, proveedores y movimientos se sincronizan en la misma copia compartida; los ingresos pueden asociarse a un cliente y los egresos derivados de gastos mantienen el vínculo a su comprobante en Drive.

### Preparar Google
1. En Google Cloud Console, creá un proyecto y habilitá **Google Drive API**.
2. Configurá la pantalla de consentimiento OAuth. Agregá como usuarios de prueba la cuenta dedicada que es dueña de Drive y los dueños que van a entrar a la app. Para probar, incluí `galalorenzo860@gmail.com`.
3. Creá una credencial **OAuth Client ID → Web application**. Agregá este origen autorizado: `https://www.pumpster.com.ar`. Agregá estos redirect URIs:
   - `https://www.pumpster.com.ar/api/auth/callback`
   - `https://developers.google.com/oauthplayground` (solo para obtener el token de Drive).
4. En OAuth 2.0 Playground, abrí la configuración (⚙), activá **Use your own OAuth credentials** y cargá el Client ID y Client Secret. Seleccioná el scope `https://www.googleapis.com/auth/drive`, autorizá con la cuenta dedicada dueña de la carpeta, intercambiá el código por tokens y copiá el **Refresh token** directamente a Vercel. No lo compartas por chat ni lo subas al repositorio.
5. Si la pantalla OAuth queda en **Testing**, Google puede hacer vencer el refresh token a los 7 días; para uso continuo, publicá la app y completá cualquier verificación que Google requiera para el scope de Drive.
6. Compartí la carpeta con la cuenta dedicada de Drive, al menos como editora, para que pueda crear y actualizar archivos. Si los dueños también quieren abrir los archivos directamente en Drive, compartila con sus cuentas.

### Variables privadas de Vercel
Configurá estas variables en **Settings → Environment Variables** y volvé a desplegar:

| Variable | Valor |
| --- | --- |
| `APP_BASE_URL` | `https://www.pumpster.com.ar` |
| `APP_SESSION_SECRET` | Secreto aleatorio de al menos 32 caracteres |
| `GOOGLE_OAUTH_CLIENT_ID` | `762379911335-ao2c8956n7f9q7nv4mvh08435s5d3t2c.apps.googleusercontent.com` |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Client Secret OAuth |
| `GOOGLE_ALLOWED_EMAILS` | `galalorenzo860@gmail.com` y, separado por coma, el segundo dueño cuando lo tengas |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | Refresh token obtenido con OAuth Playground |
| `GOOGLE_DRIVE_FOLDER_ID` | `1eEzvST8xUiJTccrMndnsmRSRnFuvSgs2` |
| `GEMINI_API_KEY` | Clave de Google AI Studio |

`GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_DRIVE_REFRESH_TOKEN` y `APP_SESSION_SECRET` son secretos: guardalos solo en Vercel. La app y los endpoints de Gemini/Drive rechazan las cuentas que no estén en `GOOGLE_ALLOWED_EMAILS`.

## Usar
1. Ingresá con una cuenta Google autorizada. El modelo inicial es `gemini-3.5-flash-lite`; podés cambiarlo en ⚙.
2. Tocá **Escanear** en el centro de la barra inferior para abrir la cámara y analizar el comprobante automáticamente. También podés sacar fotos (📷) o elegir varias de la galería (🖼): hasta 6 por tanda.
3. Si no te dieron comprobante, tocá **Audio** para grabar hasta 60 segundos describiendo el gasto. Al detener, la IA propone el comercio, la fecha, el importe y la categoría.
4. Revisá proveedor, fecha, monto, concepto, estado de pago y demás datos antes de guardar. Si está pagado, elegí la cuenta de pago; si está pendiente, se agrega a la deuda del proveedor. La foto y el registro se suben a Drive al confirmar; si no se puede subir una foto, ese gasto no se confirma.
5. El resumen mensual está dentro de **Gastos**: incluye egresos pagados por cuenta y deuda pendiente por proveedor, además de búsqueda, filtros y gasto mes a mes.
6. En **Proveedores**, cada gasto pendiente tiene la acción **Marcar como pagado**. Elegí la cuenta para registrar su egreso y reducir la deuda pendiente.
7. En **Clientes**, creá o editá el directorio comercial. En **Flujo de Caja**, registrá cobros, filtrá el libro por fecha/cuenta/tipo y verificá **Total Ingresos**, **Total Egresos** y **Haber (Saldo Neto)**.
8. Para probar el balance, registrá un gasto pagado, marcá otro pendiente como pagado desde Proveedores y cargá un ingreso desde Flujo de Caja. En el libro deben aparecer los tres movimientos; el Haber es ingresos menos egresos, respetando los filtros seleccionados.
9. Si corregís la categoría de un gasto, la app recuerda esa categoría para los próximos tickets del mismo comercio. Podés editar o borrar esas reglas desde ⚙.
10. **Balance** es el dashboard inicial: elegí Este mes, Mes anterior, Últimos 3 meses, Este año o un rango personalizado para actualizar ingresos, egresos y gráficos. La caja actual y las cuentas por pagar muestran los saldos consolidados.
11. Usá **Exportar Reporte** en Balance para descargar un CSV UTF-8 con BOM, separado por punto y coma y compatible con Excel en español. Incluye los movimientos del período, datos de proveedor/cliente, factura, IVA y enlaces a comprobantes disponibles.

## Instalar en el teléfono
- Android (Chrome): menú ⋮ → "Instalar app" / "Agregar a pantalla principal".
- iPhone (Safari): botón Compartir → "Agregar a pantalla de inicio".
(Solo funciona con la página publicada, no abriendo el archivo local.)

## Notas
- Los datos confirmados se sincronizan en Drive y también se conservan localmente para mejorar la respuesta. El modelo y las fotos temporales de revisión son locales. Usá ⚙ → Exportar copia para descargar un respaldo JSON.
- Si el modelo por defecto da error, cambiá el nombre en ⚙ Ajustes.

## Importante sobre la clave
No agregues claves ni tokens al código ni a archivos versionados. Configuralos como variables privadas en Vercel. Si una clave se compartió, revocala y generá otra.
