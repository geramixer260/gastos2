const { requireAppUser } = require("../server/google");
const {
  findDataFile,
  mergeSnapshots,
  readDataFile,
  saveDataFile,
  saveReceiptImage,
} = require("../server/drive");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método no permitido." });
  }

  if (!requireAppUser(req, res)) return;
  const body = req.body || {};
  try {
    if (body.operation === "load") {
      const file = await findDataFile();
      const snapshot = file ? await readDataFile(file) : null;
      return res.status(200).json({ snapshot });
    }

    if (body.operation === "sync") {
      if (!body.snapshot || typeof body.snapshot !== "object" || Array.isArray(body.snapshot)) {
        return res.status(400).json({ error: "Los datos para sincronizar no son válidos." });
      }
      const file = await findDataFile();
      const remote = file ? await readDataFile(file) : {};
      const snapshot = mergeSnapshots(remote, body.snapshot);
      const savedFile = await saveDataFile(file, snapshot);
      return res.status(200).json({
        snapshot,
        file: { id: savedFile.id, webViewLink: savedFile.webViewLink || "" },
      });
    }

    if (body.operation === "upload") {
      const file = await saveReceiptImage(body);
      return res.status(200).json({ fileId: file.id, webViewLink: file.webViewLink || "" });
    }

    return res.status(400).json({ error: "La operación de Drive no es válida." });
  } catch (error) {
    console.error("Error en Google Drive:", error.message);
    const status = Number(error.status) >= 400 && Number(error.status) < 600 ? Number(error.status) : 502;
    return res.status(status).json({ error: error.message || "No se pudo completar la operación de Drive." });
  }
};
