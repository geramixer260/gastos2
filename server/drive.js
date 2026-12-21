const {
  getDriveAccessToken,
  getDriveFolderId,
} = require("./google");

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const DATA_FILE_NAME = "gastos2-data.json";
const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_BASE64_LENGTH = 3 * 1024 * 1024;

function safeErrorMessage(data, fallback) {
  return data?.error?.message || fallback;
}

async function driveRequest(url, options = {}) {
  const accessToken = await getDriveAccessToken();
  const response = await fetch(url, {
    ...options,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    const error = new Error(safeErrorMessage(data, `Google Drive respondió ${response.status}.`));
    error.status = response.status;
    throw error;
  }
  return response;
}

function cleanList(value) {
  return Array.isArray(value) ? value.filter(item => item && typeof item === "object" && !Array.isArray(item)) : [];
}

function uniqueStrings(...values) {
  return [...new Set(values.flat().filter(value => typeof value === "string" && value.trim()).map(value => value.trim()))];
}

function mergeItems(remoteItems, incomingItems, deletedIds) {
  const byId = new Map();
  [...cleanList(remoteItems), ...cleanList(incomingItems)].forEach(item => {
    if (typeof item.id !== "string" || !item.id) return;
    const current = byId.get(item.id);
    const currentTime = Date.parse(current?.updatedAt || "") || 0;
    const incomingTime = Date.parse(item.updatedAt || "") || 0;
    if (!current || incomingTime >= currentTime) byId.set(item.id, item);
  });
  return [...byId.values()]
    .filter(item => !deletedIds.has(item.id))
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
}

function mergeNamedEntries(remoteEntries, incomingEntries, keyFor) {
  const entries = new Map();
  [...cleanList(remoteEntries), ...cleanList(incomingEntries)].forEach(entry => {
    const key = keyFor(entry);
    if (key) entries.set(key, entry);
  });
  return [...entries.values()];
}

function mergeSuppliers(remoteSuppliers, incomingSuppliers) {
  const suppliers = new Map();
  [...cleanList(remoteSuppliers), ...cleanList(incomingSuppliers)].forEach(supplier => {
    if (typeof supplier.id !== "string" || !supplier.id ||
        typeof supplier.name !== "string" || !supplier.name.trim()) return;
    suppliers.set(supplier.id, {
      ...supplier,
      name: supplier.name.trim(),
      cuit: typeof supplier.cuit === "string" ? supplier.cuit : "",
    });
  });
  return [...suppliers.values()];
}

function mergeSnapshots(remote = {}, incoming = {}) {
  const deletedItemIds = new Set(uniqueStrings(remote.deletedItemIds, incoming.deletedItemIds));
  const deletedCashMovementIds = new Set(uniqueStrings(
    remote.deletedCashMovementIds,
    incoming.deletedCashMovementIds,
  ));
  const rules = mergeNamedEntries(remote.merchantRules, incoming.merchantRules, entry =>
    typeof entry.name === "string" ? entry.name.trim().toLowerCase() : "",
  );
  return {
    version: 3,
    updatedAt: new Date().toISOString(),
    items: mergeItems(remote.items, incoming.items, deletedItemIds),
    deletedItemIds: [...deletedItemIds],
    deletedCashMovementIds: [...deletedCashMovementIds],
    cashMovements: mergeItems(
      remote.cashMovements,
      incoming.cashMovements,
      deletedCashMovementIds,
    ),
    clients: mergeItems(remote.clients, incoming.clients, new Set()),
    categories: Array.isArray(incoming.categories)
      ? uniqueStrings(incoming.categories)
      : uniqueStrings(remote.categories),
    budgets: incoming.budgets && typeof incoming.budgets === "object" && !Array.isArray(incoming.budgets)
      ? incoming.budgets
      : remote.budgets && typeof remote.budgets === "object" && !Array.isArray(remote.budgets)
        ? remote.budgets
        : {},
    merchantRules: rules,
    buyerNames: { ...(remote.buyerNames || {}), ...(incoming.buyerNames || {}) },
    suppliers: mergeSuppliers(remote.suppliers, incoming.suppliers),
  };
}

function encodeQuery(value) {
  return encodeURIComponent(value).replace(/'/g, "%27");
}

async function findFiles(query, fields = "files(id,name,mimeType,modifiedTime,webViewLink)") {
  const url = new URL(`${DRIVE_API}/files`);
  url.searchParams.set("q", query);
  url.searchParams.set("pageSize", "100");
  url.searchParams.set("fields", fields);
  url.searchParams.set("supportsAllDrives", "true");
  url.searchParams.set("includeItemsFromAllDrives", "true");
  const response = await driveRequest(url);
  const data = await response.json();
  return Array.isArray(data.files) ? data.files : [];
}

async function findDataFile() {
  const folderId = getDriveFolderId();
  const query = `'${folderId}' in parents and name='${DATA_FILE_NAME}' and trashed=false`;
  const files = await findFiles(query);
  return files[0] || null;
}

async function readDataFile(file) {
  const response = await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`);
  const text = await response.text();
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new Error("El archivo de datos de Drive no contiene JSON válido. No se modificó.");
  }
}

async function uploadMultipart(metadata, media, mimeType) {
  const boundary = `gastos2_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    media,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const url = `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,webViewLink`;
  const response = await driveRequest(url, {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return response.json();
}

async function saveDataFile(currentFile, snapshot) {
  const media = Buffer.from(JSON.stringify(snapshot), "utf8");
  if (media.length > MAX_SNAPSHOT_BYTES) {
    const error = new Error("La copia compartida superó el tamaño permitido.");
    error.status = 413;
    throw error;
  }
  if (!currentFile) {
    return uploadMultipart({
      name: DATA_FILE_NAME,
      mimeType: "application/json",
      parents: [getDriveFolderId()],
    }, media, "application/json");
  }

  const accessToken = await getDriveAccessToken();
  const response = await fetch(
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(currentFile.id)}?uploadType=media&fields=id,name,mimeType,webViewLink`,
    {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: media,
    },
  );
  if (!response.ok) {
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    throw new Error(safeErrorMessage(data, `No se pudo actualizar la copia en Drive (${response.status}).`));
  }
  return response.json();
}

async function saveReceiptImage(body) {
  const base64 = body.base64;
  const expenseId = body.expenseId;
  const uploadedByName = typeof body.uploadedByName === "string" ? body.uploadedByName.trim().slice(0, 200) : "";
  const uploadedByEmail = typeof body.uploadedByEmail === "string" ? body.uploadedByEmail.trim().toLowerCase().slice(0, 320) : "";
  const uploadedAt = new Date().toISOString();
  if (typeof expenseId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(expenseId) ||
      typeof base64 !== "string" || !base64 || base64.length > MAX_IMAGE_BASE64_LENGTH ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    const error = new Error("La imagen del comprobante no es válida o supera el tamaño permitido.");
    error.status = 400;
    throw error;
  }

  const folderId = getDriveFolderId();
  const existing = await findFiles(
    `'${folderId}' in parents and appProperties has { key='expenseId' and value='${encodeQuery(expenseId)}' } and trashed=false`,
  );
  if (existing.length) return existing[0];

  const file = await uploadMultipart({
    name: `comprobante-${expenseId}.jpg`,
    mimeType: "image/jpeg",
    parents: [folderId],
    description: uploadedByName
      ? `Foto del comprobante ${expenseId}. Subida por ${uploadedByName}${uploadedByEmail ? ` (${uploadedByEmail})` : ""}.`
      : `Foto del comprobante ${expenseId}.`,
    appProperties: {
      expenseId,
      ...(uploadedByName ? { uploadedByName } : {}),
      ...(uploadedByEmail ? { uploadedByEmail } : {}),
      uploadedAt,
    },
  }, Buffer.from(base64, "base64"), "image/jpeg");
  return file;
}

module.exports = {
  findDataFile,
  mergeSnapshots,
  readDataFile,
  saveDataFile,
  saveReceiptImage,
};
