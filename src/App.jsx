import { useEffect, useMemo, useRef, useState } from "react";

const DEFAULT_CATEGORIES = [
  "Combustible",
  "Supermercado",
  "Comida y restaurantes",
  "Farmacia y salud",
  "Transporte",
  "Hogar",
  "Ropa",
  "Ocio",
  "Servicios",
  "Otros",
];
const FALLBACK = "Otros";
const MODEL_DEFAULT = "gemini-3.5-flash-lite";
const MAX_TICKETS = 6;
const MAX_AUDIO_SECONDS = 60;
const STORAGE = {
  model: "gastos-tickets-gmodel2",
  categories: "gastos-tickets-cats",
  items: "gastos-tickets-v1",
  budgets: "gastos-tickets-budgets",
  rules: "gastos-tickets-merchant-rules",
  buyerNames: "gastos-tickets-buyer-cuits",
  deletedItemIds: "gastos-tickets-deleted-items",
};

function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function initialCategories() {
  const stored = readStored(STORAGE.categories, null);
  const categories = Array.isArray(stored) && stored.length ? stored : [...DEFAULT_CATEGORIES];
  return categories.includes(FALLBACK) ? categories : [...categories, FALLBACK];
}

function initialBudgets() {
  const stored = readStored(STORAGE.budgets, {});
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

function initialRules() {
  const stored = readStored(STORAGE.rules, []);
  return Array.isArray(stored) ? stored.filter(rule => rule && typeof rule.name === "string" && typeof rule.cat === "string") : [];
}

function initialBuyerNames() {
  const stored = readStored(STORAGE.buyerNames, {});
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.entries(stored).reduce((names, [cuit, name]) => {
    const digits = String(cuit).replace(/\D/g, "");
    if (isValidCuit(digits) && typeof name === "string" && name.trim()) names[digits] = name.trim();
    return names;
  }, {});
}

function initialDeletedItemIds() {
  const stored = readStored(STORAGE.deletedItemIds, []);
  return Array.isArray(stored) ? [...new Set(stored.filter(id => typeof id === "string"))] : [];
}

function mergeSharedSnapshots(local = {}, remote = {}) {
  const deletedItemIds = [...new Set([
    ...(Array.isArray(local.deletedItemIds) ? local.deletedItemIds : []),
    ...(Array.isArray(remote.deletedItemIds) ? remote.deletedItemIds : []),
  ].filter(id => typeof id === "string"))];
  const deleted = new Set(deletedItemIds);
  const itemsById = new Map();
  [...(Array.isArray(local.items) ? local.items : []), ...(Array.isArray(remote.items) ? remote.items : [])]
    .filter(item => item && typeof item.id === "string" && !deleted.has(item.id))
    .forEach(item => {
      const current = itemsById.get(item.id);
      const currentTime = Date.parse(current?.updatedAt || "") || 0;
      const itemTime = Date.parse(item.updatedAt || "") || 0;
      if (!current || itemTime >= currentTime) itemsById.set(item.id, item);
    });

  const rulesByName = new Map();
  [...(Array.isArray(local.merchantRules) ? local.merchantRules : []),
    ...(Array.isArray(remote.merchantRules) ? remote.merchantRules : [])]
    .filter(rule => rule && typeof rule.name === "string" && typeof rule.cat === "string")
    .forEach(rule => rulesByName.set(normalize(rule.name), rule));

  const localBudgets = local.budgets && typeof local.budgets === "object" ? local.budgets : {};
  const remoteBudgets = remote.budgets && typeof remote.budgets === "object" ? remote.budgets : {};
  const localBuyerNames = local.buyerNames && typeof local.buyerNames === "object" ? local.buyerNames : {};
  const remoteBuyerNames = remote.buyerNames && typeof remote.buyerNames === "object" ? remote.buyerNames : {};
  return {
    items: [...itemsById.values()].sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))),
    deletedItemIds,
    categories: [...new Set([
      ...(Array.isArray(local.categories) ? local.categories : []),
      ...(Array.isArray(remote.categories) ? remote.categories : []),
      FALLBACK,
    ])],
    budgets: { ...localBudgets, ...remoteBudgets },
    merchantRules: [...rulesByName.values()],
    buyerNames: { ...localBuyerNames, ...remoteBuyerNames },
  };
}

const money = value => "$" + Number(value).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = value => new Date(`${value}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "short" }).replace(".", "");
const dateTime = value => value
  ? new Date(value).toLocaleString("es-AR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "";
const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const normalize = value => String(value ?? "").trim().toLowerCase();
const cuitDigits = value => String(value ?? "").replace(/\D/g, "");
const formatCuit = value => {
  const digits = cuitDigits(value);
  return digits.length === 11 ? `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}` : String(value ?? "").trim();
};
const findRule = (rules, name) => rules.find(rule => normalize(rule.name) === normalize(name));
const formatInvoiceType = type => ["A", "B", "C", "E", "T"].includes(type) ? `Factura ${type}` : "No identificada";

function isValidCuit(value) {
  const digits = cuitDigits(value);
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + Number(digits[index]) * weight, 0);
  const checkDigit = 11 - (sum % 11);
  const expected = checkDigit === 11 ? 0 : checkDigit === 10 ? 9 : checkDigit;
  return Number(digits[10]) === expected;
}

function readFileAsBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
    reader.readAsDataURL(blob);
  });
}

function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error("No se pudo procesar la imagen."))),
        "image/jpeg",
        0.85,
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo abrir la imagen."));
    };
    image.src = url;
  });
}

function CategorySelect({ id, value, categories, onChange, label }) {
  const options = categories.includes(value) || !value ? categories : [...categories, value];
  return (
    <select id={id} aria-label={label} value={value || FALLBACK} onChange={event => onChange(event.target.value)}>
      {options.map(category => <option key={category} value={category}>{category}</option>)}
    </select>
  );
}

function previousMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1, 1);
  date.setMonth(date.getMonth() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function App() {
  const [items, setItems] = useState(() => {
    const stored = readStored(STORAGE.items, []);
    return Array.isArray(stored) ? stored : [];
  });
  const [categories, setCategories] = useState(initialCategories);
  const [budgets, setBudgets] = useState(initialBudgets);
  const [merchantRules, setMerchantRules] = useState(initialRules);
  const [buyerNames, setBuyerNames] = useState(initialBuyerNames);
  const [deletedItemIds, setDeletedItemIds] = useState(initialDeletedItemIds);
  const [authEmail, setAuthEmail] = useState("");
  const [authName, setAuthName] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(() => new URLSearchParams(location.search).get("loginError") || "");
  const [driveReady, setDriveReady] = useState(false);
  const [driveStatus, setDriveStatus] = useState("loading");
  const [driveError, setDriveError] = useState("");
  const [driveRetryCount, setDriveRetryCount] = useState(0);
  const [model, setModel] = useState(() => {
    try {
      return localStorage.getItem(STORAGE.model) || MODEL_DEFAULT;
    } catch {
      return MODEL_DEFAULT;
    }
  });
  const [modelDraft, setModelDraft] = useState(model);
  const [queue, setQueue] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [message, setMessage] = useState({ text: "", error: false });
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [audioStarting, setAudioStarting] = useState(false);
  const [audioRecording, setAudioRecording] = useState(false);
  const [audioProcessing, setAudioProcessing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [ruleDrafts, setRuleDrafts] = useState({});
  const [month, setMonth] = useState(today().slice(0, 7));
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("*");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [expandedMovementIds, setExpandedMovementIds] = useState([]);
  const [activeTab, setActiveTab] = useState("history");
  const [editing, setEditing] = useState(null);
  const [editValues, setEditValues] = useState(null);
  const cameraInput = useRef(null);
  const directCameraInput = useRef(null);
  const scannerGalleryInput = useRef(null);
  const audioRecorder = useRef(null);
  const audioStream = useRef(null);
  const audioChunks = useRef([]);
  const discardAudio = useRef(false);
  const audioStopPending = useRef(false);
  const recordingInterval = useRef(null);
  const recordingTimeout = useRef(null);
  const galleryInput = useRef(null);
  const backupInput = useRef(null);
  const dialogRef = useRef(null);
  const scannerDialogRef = useRef(null);
  const sharedSnapshot = useMemo(() => ({
    items,
    deletedItemIds,
    categories,
    budgets,
    merchantRules,
    buyerNames,
  }), [items, deletedItemIds, categories, budgets, merchantRules, buyerNames]);
  const sharedSnapshotRef = useRef(sharedSnapshot);
  sharedSnapshotRef.current = sharedSnapshot;

  function applySharedSnapshot(remoteSnapshot) {
    const merged = mergeSharedSnapshots(sharedSnapshotRef.current, remoteSnapshot || {});
    setItems(current => JSON.stringify(current) === JSON.stringify(merged.items) ? current : merged.items);
    setDeletedItemIds(current => JSON.stringify(current) === JSON.stringify(merged.deletedItemIds) ? current : merged.deletedItemIds);
    setCategories(current => JSON.stringify(current) === JSON.stringify(merged.categories) ? current : merged.categories);
    setBudgets(current => JSON.stringify(current) === JSON.stringify(merged.budgets) ? current : merged.budgets);
    setMerchantRules(current => JSON.stringify(current) === JSON.stringify(merged.merchantRules) ? current : merged.merchantRules);
    setBuyerNames(current => JSON.stringify(current) === JSON.stringify(merged.buyerNames) ? current : merged.buyerNames);
  }

  async function callDrive(payload) {
    const response = await fetch("/api/drive", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      setAuthEmail("");
      setAuthName("");
      setDriveReady(false);
      setDriveStatus("authentication-required");
    }
    if (!response.ok) throw new Error(data.error || `Google Drive respondió ${response.status}.`);
    return data;
  }

  useEffect(() => {
    if (!writeStored(STORAGE.items, items)) setMessage({ text: "No se pudieron guardar los gastos en este navegador.", error: true });
  }, [items]);
  useEffect(() => {
    if (!writeStored(STORAGE.categories, categories)) setMessage({ text: "No se pudieron guardar las categorías en este navegador.", error: true });
  }, [categories]);
  useEffect(() => {
    if (!writeStored(STORAGE.budgets, budgets)) setMessage({ text: "No se pudieron guardar los presupuestos en este navegador.", error: true });
  }, [budgets]);
  useEffect(() => {
    if (!writeStored(STORAGE.rules, merchantRules)) setMessage({ text: "No se pudieron guardar las reglas en este navegador.", error: true });
  }, [merchantRules]);
  useEffect(() => {
    if (!writeStored(STORAGE.buyerNames, buyerNames)) setMessage({ text: "No se pudieron guardar los nombres asociados a CUIT en este navegador.", error: true });
  }, [buyerNames]);
  useEffect(() => {
    if (!writeStored(STORAGE.deletedItemIds, deletedItemIds)) setMessage({ text: "No se pudieron guardar los cambios pendientes de sincronización.", error: true });
  }, [deletedItemIds]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE.model, model);
    } catch {
      setMessage({ text: "No se pudo guardar el modelo en este navegador.", error: true });
    }
  }, [model]);
  useEffect(() => {
    if (editing) {
      if (!dialogRef.current.open) dialogRef.current.showModal();
    } else if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [editing]);
  useEffect(() => {
    if (scannerOpen) {
      if (!scannerDialogRef.current.open) scannerDialogRef.current.showModal();
    } else if (scannerDialogRef.current?.open) {
      scannerDialogRef.current.close();
    }
  }, [scannerOpen]);
  useEffect(() => {
    let active = true;
    fetch("/api/auth?mode=session")
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) return "";
        if (!response.ok) throw new Error(data.error || "No se pudo consultar la sesión.");
        return data;
      })
      .then(user => {
        if (active) {
          setAuthEmail(typeof user?.email === "string" ? user.email : "");
          setAuthName(typeof user?.name === "string" ? user.name : "");
        }
      })
      .catch(error => {
        if (active) setAuthError(error.message || "No se pudo conectar con el inicio de sesión.");
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!authEmail) {
      setDriveReady(false);
      setDriveStatus("authentication-required");
      return;
    }
    let active = true;
    setDriveReady(false);
    setDriveStatus("loading");
    setDriveError("");
    callDrive({ operation: "load" })
      .then(({ snapshot }) => {
        if (!active) return;
        if (snapshot) applySharedSnapshot(snapshot);
        setDriveReady(true);
        setDriveStatus("connected");
      })
      .catch(error => {
        if (!active) return;
        setDriveStatus("error");
        setDriveError(error.message || "No se pudo cargar la información compartida.");
      });
    return () => { active = false; };
  }, [authEmail, driveRetryCount]);
  useEffect(() => {
    if (!authEmail || !driveReady) return undefined;
    const timer = setTimeout(async () => {
      setDriveStatus("syncing");
      try {
        const { snapshot } = await callDrive({ operation: "sync", snapshot: sharedSnapshot });
        applySharedSnapshot(snapshot);
        setDriveStatus("connected");
        setDriveError("");
      } catch (error) {
        setDriveStatus("error");
        setDriveError(error.message || "No se pudieron sincronizar los datos.");
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [authEmail, driveReady, sharedSnapshot]);
  useEffect(() => {
    if (!authEmail || !driveReady) return undefined;
    let active = true;
    const poll = async () => {
      try {
        const { snapshot } = await callDrive({ operation: "load" });
        if (active && snapshot) {
          applySharedSnapshot(snapshot);
          setDriveStatus("connected");
          setDriveError("");
        }
      } catch (error) {
        if (active) {
          setDriveStatus("error");
          setDriveError(error.message || "No se pudieron consultar los datos compartidos.");
        }
      }
    };
    const interval = setInterval(poll, 25000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [authEmail, driveReady]);
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
    navigator.serviceWorker.register("/sw.js").catch(error => {
      console.error("No se pudo registrar la aplicación sin conexión.", error);
    });
  }, []);
  useEffect(() => () => {
    discardAudio.current = true;
    clearInterval(recordingInterval.current);
    clearTimeout(recordingTimeout.current);
    if (audioRecorder.current?.state !== "inactive") audioRecorder.current?.stop();
    audioStream.current?.getTracks().forEach(track => track.stop());
  }, []);

  function say(text, error = false) {
    setMessage({ text, error });
  }

  async function signOut() {
    try {
      const response = await fetch("/api/auth?mode=logout", { method: "POST" });
      if (!response.ok) throw new Error("No se pudo cerrar la sesión.");
      setAuthEmail("");
      setAuthName("");
      setDriveReady(false);
      setDriveStatus("authentication-required");
      setSettingsOpen(false);
    } catch (error) {
      setAuthError(error.message || "No se pudo cerrar la sesión.");
    }
  }

  async function processAudio(blob) {
    setAudioProcessing(true);
    say("Enviando el audio a la IA…");
    try {
      const response = await fetch("/api/gemini", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          contents: [{
            parts: [
              { text: `Escuchá este audio en español y registrá el gasto que describe. Devolvé SOLO un objeto JSON con las claves "comercio" (string; si no se entiende, "Sin identificar"), "fecha" (YYYY-MM-DD; si no se menciona, usá hoy: ${today()}), "total" (número en pesos argentinos, sin separadores de miles; si no se entiende, 0) y "categoria" (una de: ${categories.join(", ")}). Interpretá correctamente importes dichos en palabras y fechas relativas con respecto a hoy. No inventes un importe. Si la categoría no está clara, usá "Otros".` },
              { inline_data: { mime_type: blob.type || "audio/webm", data: await readFileAsBase64(blob) } },
            ],
          }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
      });
      const data = await response.json();
      if (response.status === 401) {
        setAuthEmail("");
        setAuthName("");
        setDriveReady(false);
      }
      if (!response.ok) throw new Error((data.error && data.error.message) || String(response.status));
      const responseParts = data.candidates?.[0]?.content?.parts || [];
      const result = JSON.parse(responseParts.map(part => part.text || "").join("").replace(/```json|```/g, "").trim());
      const receipt = Array.isArray(result) ? result[0] || {} : result;
      addReviewCard({
        source: "audio",
        name: receipt.comercio ? String(receipt.comercio) : "",
        date: /^\d{4}-\d{2}-\d{2}$/.test(receipt.fecha || "") ? receipt.fecha : today(),
        total: Number(receipt.total) > 0 ? Number(receipt.total) : "",
        cat: categories.includes(receipt.categoria) ? receipt.categoria : FALLBACK,
      });
      setActiveTab("tickets");
      say("Listo. Revisá los datos del gasto antes de guardarlo.");
    } catch (error) {
      say(`No pude interpretar el audio. ${error.message || "Probá de nuevo o cargá el gasto a mano."}`, true);
    } finally {
      setAudioProcessing(false);
    }
  }

  async function startAudioRecording() {
    if (audioStarting || audioRecording || audioStopPending.current || audioProcessing || reading) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      say("Este navegador no permite grabar audio. Probá desde un navegador compatible con HTTPS.", true);
      return;
    }

    setAudioStarting(true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type))
        : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioStream.current = stream;
      audioRecorder.current = recorder;
      audioChunks.current = [];
      discardAudio.current = false;
      audioStopPending.current = false;
      setRecordingSeconds(0);
      recorder.ondataavailable = event => {
        if (event.data.size) audioChunks.current.push(event.data);
      };
      recorder.onerror = () => {
        discardAudio.current = true;
        audioStopPending.current = true;
        setAudioRecording(false);
        say("Ocurrió un error al grabar el audio.", true);
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.onstop = async () => {
        const chunks = audioChunks.current;
        const audioType = recorder.mimeType || mimeType || "audio/webm";
        const shouldDiscard = discardAudio.current;
        clearInterval(recordingInterval.current);
        clearTimeout(recordingTimeout.current);
        audioRecorder.current = null;
        audioStopPending.current = false;
        audioStream.current?.getTracks().forEach(track => track.stop());
        audioStream.current = null;
        if (shouldDiscard) return;
        setAudioRecording(false);
        const blob = new Blob(chunks, { type: audioType });
        if (!blob.size) {
          say("La grabación quedó vacía. Intentá nuevamente.", true);
          return;
        }
        await processAudio(blob);
      };
      recorder.start(250);
      setAudioStarting(false);
      setAudioRecording(true);
      say("Grabando… Hablá del comercio, el importe y, si querés, la fecha.");
      recordingInterval.current = setInterval(() => setRecordingSeconds(seconds => seconds + 1), 1000);
      recordingTimeout.current = setTimeout(() => {
        if (recorder.state === "recording") {
          audioStopPending.current = true;
          setRecordingSeconds(MAX_AUDIO_SECONDS);
          say("Se alcanzó el máximo de 60 segundos. Analizando el audio…");
          recorder.stop();
        }
      }, MAX_AUDIO_SECONDS * 1000);
    } catch (error) {
      setAudioStarting(false);
      stream?.getTracks().forEach(track => track.stop());
      const message = error.name === "NotAllowedError"
        ? "No se otorgó permiso para usar el micrófono."
        : `No se pudo iniciar la grabación. ${error.message || ""}`.trim();
      say(message, true);
    }
  }

  function stopAudioRecording(discard = false) {
    const recorder = audioRecorder.current;
    if (!recorder || recorder.state === "inactive") return;
    audioStopPending.current = true;
    discardAudio.current = discard;
    if (discard) {
      setAudioRecording(false);
      say("Grabación cancelada.");
    } else {
      say("Analizando el audio…");
    }
    recorder.stop();
  }

  function applyRule(name, category) {
    const cleanName = String(name || "").trim();
    if (!cleanName || !category) return;
    setMerchantRules(current => {
      const match = current.find(rule => normalize(rule.name) === normalize(cleanName));
      return match
        ? current.map(rule => rule === match ? { ...rule, name: cleanName, cat: category } : rule)
        : [...current, { name: cleanName, cat: category }];
    });
  }

  function addReviewCard(receipt) {
    const matchedRule = findRule(merchantRules, receipt.name || "");
    const suggested = categories.includes(receipt.cat) ? receipt.cat : FALLBACK;
    const category = matchedRule?.cat || suggested;
    const buyerCuit = String(receipt.buyerCuit || "").trim();
    const buyerKey = cuitDigits(buyerCuit);
    setReviews(current => [...current, {
      id: makeId(),
      name: receipt.name || "",
      date: receipt.date || today(),
      total: receipt.total ?? "",
      cat: category,
      initialCat: category,
      catTouched: false,
      source: receipt.source || "ticket",
      invoiceType: receipt.invoiceType || "",
      buyerCuit,
      buyerName: buyerNames[buyerKey] || receipt.buyerName || "",
      duplicate: false,
      warning: "",
      url: receipt.url || "",
    }]);
  }

  async function addFiles(fileList, verifyImmediately = false) {
    const files = [...fileList];
    const available = verifyImmediately ? MAX_TICKETS : Math.max(0, MAX_TICKETS - queue.length);
    if (files.length > available) {
      say(`Máximo ${MAX_TICKETS} tickets por tanda. Leé estos y después cargás más.`, true);
    }
    const added = [];
    for (const file of files.slice(0, available)) {
      try {
        const blob = await shrinkImage(file);
        added.push({ blob, url: URL.createObjectURL(blob) });
      } catch (error) {
        say(error.message || "No se pudo procesar la imagen.", true);
      }
    }
    if (verifyImmediately) {
      if (added.length) await processTickets(added);
      return;
    }
    if (added.length) setQueue(current => [...current, ...added]);
    const count = Math.min(files.length, available);
    if (count) say(`${count} foto(s) lista(s). Podés sacar más (máx. ${MAX_TICKETS}) o tocar “Leer”.`);
  }

  function clearQueue() {
    queue.forEach(file => URL.revokeObjectURL(file.url));
    setQueue([]);
    say("");
  }

  async function processTickets(batch) {
    if (!batch.length || reading) return;
    setReading(true);
    say(`Leyendo ${batch.length} ticket(s)…`);
    try {
      const parts = [];
      for (let index = 0; index < batch.length; index += 1) {
        parts.push({ text: `Imagen ${index + 1}:` });
        parts.push({ inline_data: { mime_type: "image/jpeg", data: await readFileAsBase64(batch[index].blob) } });
      }
      parts.push({
        text: `Sos un lector de tickets y facturas de Argentina. Te paso ${batch.length} imagen(es); cada una es un comprobante distinto. Devolvé SOLO un array JSON con exactamente ${batch.length} objetos, uno por imagen y en el mismo orden. Cada objeto tiene las claves: "comercio" (string), "fecha" (string YYYY-MM-DD, o "" si no se ve), "total" (número con punto decimal, ej 15432.50; el total final a pagar), "categoria" (una de: ${categories.join(", ")}), "tipo_factura" (una de "A", "B", "C", "E", "T" o "No identificada"), "cuit_comprador" (string, los 11 dígitos del CUIT del comprador/receptor, o "" si no aparece claramente) y "nombre_comprador" (string, solo si aparece asociado explícitamente al comprador, o ""). REGLA CRÍTICA: el CUIT pedido es únicamente el del comprador/receptor/cliente. Buscalo solo en la sección identificada como comprador, receptor o cliente; nunca uses el CUIT del emisor, vendedor, proveedor o comercio, que suele aparecer en el encabezado. Si solo aparece el CUIT del emisor, devolvé "" para cuit_comprador. No deduzcas ni copies un CUIT de otra sección. Devolvé los 11 dígitos completos tal como se leen, sin inventar dígitos. Identificá el tipo de factura por la letra destacada y/o el código del comprobante (001=A, 006=B, 011=C); E y T también son tipos válidos. Si no es una factura, la letra/código no se ve con claridad o hay duda, respondé "No identificada"; no infieras el tipo por quién emite o recibe. En A suele discriminarse el IVA; en B/C el total suele mostrarse sin discriminarlo. Los números argentinos usan punto para miles y coma para decimales: convertí bien. Si un dato no se lee, usá "" o 0.`,
      });
      const response = await fetch("/api/gemini", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json", temperature: 0 },
        }),
      });
      const data = await response.json();
      if (response.status === 401) {
        setAuthEmail("");
        setAuthName("");
        setDriveReady(false);
      }
      if (!response.ok) throw new Error((data.error && data.error.message) || String(response.status));
      const responseParts = data.candidates?.[0]?.content?.parts || [];
      const parsed = JSON.parse(responseParts.map(part => part.text || "").join("").replace(/```json|```/g, "").trim());
      const receipts = Array.isArray(parsed) ? parsed : [parsed];
      batch.forEach((file, index) => {
        const result = receipts[index] || {};
        addReviewCard({
          url: file.url,
          name: result.comercio ? String(result.comercio) : "",
          date: /^\d{4}-\d{2}-\d{2}$/.test(result.fecha || "") ? result.fecha : today(),
          total: Number(result.total) > 0 ? Number(result.total) : "",
          cat: categories.includes(result.categoria) ? result.categoria : FALLBACK,
          invoiceType: ["A", "B", "C", "E", "T"].includes(String(result.tipo_factura || "").trim().toUpperCase())
            ? String(result.tipo_factura).trim().toUpperCase()
            : "No identificada",
          buyerCuit: typeof result.cuit_comprador === "string" || typeof result.cuit_comprador === "number"
            ? String(result.cuit_comprador)
            : "",
          buyerName: typeof result.nombre_comprador === "string" ? result.nombre_comprador : "",
        });
      });
      setQueue(current => current.filter(file => !batch.includes(file)));
      say(receipts.length !== batch.length
        ? `La IA devolvió ${receipts.length} resultado(s) para ${batch.length} foto(s): revisá todo con cuidado.`
        : "Listo. Revisá los datos antes de guardar: la IA puede equivocarse.",
      receipts.length !== batch.length);
    } catch (error) {
      say(`No pude leer los tickets. ${error.message || "Probá de nuevo o cargalos a mano."}`, true);
    } finally {
      setReading(false);
    }
  }

  function readTickets() {
    processTickets(queue.slice());
  }

  function updateReview(id, changes) {
    setReviews(current => current.map(card => card.id === id ? { ...card, ...changes } : card));
  }

  function removeReview(id) {
    const removed = reviews.find(card => card.id === id);
    if (removed?.url) URL.revokeObjectURL(removed.url);
    setReviews(current => {
      return current.filter(card => card.id !== id);
    });
  }

  async function saveReviewCards(cardsToSave, forceIds = new Set()) {
    if (saving) return { saved: 0, duplicateCount: 0, invalidCount: cardsToSave.length };
    setSaving(true);
    const nextItems = [...items];
    const savedIds = [];
    const learnedRules = [];
    const learnedBuyerNames = {};
    let duplicateCount = 0;
    let invalidCount = 0;
    let latestMonth = "";

    try {
      for (const card of cardsToSave) {
        const total = Number.parseFloat(card.total);
        const name = card.name.trim() || "Sin nombre";
        const buyerKey = cuitDigits(card.buyerCuit);
        const buyerName = learnedBuyerNames[buyerKey] || String(card.buyerName || "").trim() || buyerNames[buyerKey] || "";
        if (!(total > 0) || !card.date) {
          updateReview(card.id, { warning: "Falta la fecha o el total.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (buyerKey && !isValidCuit(buyerKey)) {
          updateReview(card.id, { warning: "El CUIT del comprador no es válido. Corregilo o dejá el campo vacío.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (buyerKey && !buyerName) {
          updateReview(card.id, { warning: "Este CUIT es nuevo. Ingresá el nombre del comprador antes de guardar.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        const duplicate = nextItems.some(item =>
          item.name.trim().toLowerCase() === name.toLowerCase() &&
          item.date === card.date &&
          Math.abs(item.total - total) < 0.005,
        );
        if (duplicate && !forceIds.has(card.id)) {
          updateReview(card.id, {
            warning: "Ya hay un gasto igual (mismo comercio, fecha y total). Tocá “Guardar igual” si es otro.",
            duplicate: true,
          });
          duplicateCount += 1;
          continue;
        }

        const id = makeId();
        let receiptFile = null;
        if (card.url) {
          try {
            const imageResponse = await fetch(card.url);
            if (!imageResponse.ok) throw new Error("No se pudo recuperar la imagen del comprobante.");
            const imageBase64 = await readFileAsBase64(await imageResponse.blob());
            receiptFile = await callDrive({
              operation: "upload",
              expenseId: id,
              base64: imageBase64,
              uploadedByName: authName || authEmail.split("@")[0] || "Usuario",
              uploadedByEmail: authEmail,
            });
          } catch (error) {
            updateReview(card.id, {
              warning: `No se guardó el gasto porque no se pudo subir la foto a Drive. ${error.message || ""}`.trim(),
              duplicate: false,
            });
            invalidCount += 1;
            continue;
          }
        }

        nextItems.push({
          id,
          name,
          date: card.date,
          total,
          cat: card.cat,
          invoiceType: card.invoiceType,
          updatedAt: new Date().toISOString(),
          uploadedByName: authName || authEmail.split("@")[0] || "Usuario",
          uploadedByEmail: authEmail,
          uploadedAt: new Date().toISOString(),
          ...(receiptFile ? {
            receiptFileId: receiptFile.fileId,
            receiptWebViewLink: receiptFile.webViewLink,
          } : {}),
          ...(buyerKey ? { buyerCuit: formatCuit(buyerKey), buyerName } : {}),
          ...(card.source === "audio" || card.source === "manual" ? { source: card.source } : {}),
        });
        if (buyerKey) learnedBuyerNames[buyerKey] = buyerName;
        if (card.catTouched && card.cat !== card.initialCat) learnedRules.push({ name, cat: card.cat });
        savedIds.push(card.id);
        latestMonth = card.date.slice(0, 7);
      }

      if (savedIds.length) {
        setItems(nextItems);
        reviews.filter(card => savedIds.includes(card.id) && card.url).forEach(card => URL.revokeObjectURL(card.url));
        setReviews(current => current.filter(card => !savedIds.includes(card.id)));
        setMonth(latestMonth);
        learnedRules.forEach(rule => applyRule(rule.name, rule.cat));
        if (Object.keys(learnedBuyerNames).length) {
          setBuyerNames(current => ({ ...current, ...learnedBuyerNames }));
        }
      }
      return { saved: savedIds.length, duplicateCount, invalidCount };
    } finally {
      setSaving(false);
    }
  }

  async function saveOneReview(card) {
    await saveReviewCards([card], card.duplicate ? new Set([card.id]) : new Set());
  }

  async function saveAllReviews() {
    const result = await saveReviewCards(reviews);
    say(
      `${result.saved} guardado(s)` +
      (result.duplicateCount ? `, ${result.duplicateCount} posible(s) repetido(s) sin guardar` : "") +
      (result.invalidCount ? `, ${result.invalidCount} incompleto(s)` : "") +
      ".",
      Boolean(result.duplicateCount || result.invalidCount),
    );
  }

  function deleteItem(id) {
    if (!window.confirm("¿Borrar este gasto?")) return;
    setItems(current => current.filter(item => item.id !== id));
    setDeletedItemIds(current => current.includes(id) ? current : [...current, id]);
  }

  function openEdit(item) {
    setEditing(item);
    setEditValues({
      name: item.name,
      date: item.date,
      total: String(item.total),
      cat: item.cat,
      buyerCuit: item.buyerCuit || "",
      buyerName: buyerNames[cuitDigits(item.buyerCuit)] || item.buyerName || "",
    });
  }

  function updateEditBuyerCuit(value) {
    const nextKey = cuitDigits(value);
    setEditValues(current => ({
      ...current,
      buyerCuit: value,
      buyerName: buyerNames[nextKey] || (nextKey === cuitDigits(current.buyerCuit) ? current.buyerName : ""),
    }));
  }

  function saveEdit(event) {
    event.preventDefault();
    const total = Number.parseFloat(editValues.total);
    if (!(total > 0) || !editValues.date) {
      say("Completá una fecha y un total válido.", true);
      return;
    }
    const name = editValues.name.trim() || "Sin nombre";
    const buyerKey = cuitDigits(editValues.buyerCuit);
    const buyerName = String(editValues.buyerName || "").trim() || buyerNames[buyerKey] || "";
    if (buyerKey && !isValidCuit(buyerKey)) {
      say("El CUIT del comprador no es válido. Corregilo o dejá el campo vacío.", true);
      return;
    }
    if (buyerKey && !buyerName) {
      say("Ingresá el nombre asociado a este CUIT antes de guardar.", true);
      return;
    }
    setItems(current => current.map(item => item.id === editing.id
      ? {
          ...item,
          name,
          date: editValues.date,
          total,
          cat: editValues.cat,
          updatedAt: new Date().toISOString(),
          ...(buyerKey ? { buyerCuit: formatCuit(buyerKey), buyerName } : { buyerCuit: "", buyerName: "" }),
        }
      : item));
    if (buyerKey) setBuyerNames(current => ({ ...current, [buyerKey]: buyerName }));
    if (editValues.cat !== editing.cat) applyRule(name, editValues.cat);
    setMonth(editValues.date.slice(0, 7));
    setEditing(null);
  }

  function renameCategory(oldName, newName) {
    const cleanName = newName.trim();
    if (!cleanName || categories.some(category => category !== oldName && normalize(category) === normalize(cleanName))) {
      say("Nombre vacío o repetido.", true);
      return;
    }
    if (cleanName === oldName) return;
    setCategories(current => current.map(category => category === oldName ? cleanName : category));
    setItems(current => current.map(item => item.cat === oldName
      ? { ...item, cat: cleanName, updatedAt: new Date().toISOString() }
      : item));
    setMerchantRules(current => current.map(rule => rule.cat === oldName ? { ...rule, cat: cleanName } : rule));
    setBudgets(current => {
      if (current[oldName] === undefined) return current;
      const next = { ...current, [cleanName]: current[oldName] };
      delete next[oldName];
      return next;
    });
    setReviews(current => current.map(card => ({
      ...card,
      cat: card.cat === oldName ? cleanName : card.cat,
      initialCat: card.initialCat === oldName ? cleanName : card.initialCat,
    })));
    if (filterCategory === oldName) setFilterCategory(cleanName);
    setRuleDrafts({});
  }

  function deleteCategory(category) {
    if (!window.confirm(`¿Borrar “${category}”? Sus gastos pasan a “${FALLBACK}”.`)) return;
    setCategories(current => current.filter(value => value !== category));
    setItems(current => current.map(item => item.cat === category
      ? { ...item, cat: FALLBACK, updatedAt: new Date().toISOString() }
      : item));
    setMerchantRules(current => current.map(rule => rule.cat === category ? { ...rule, cat: FALLBACK } : rule));
    setBudgets(current => {
      const next = { ...current };
      delete next[category];
      return next;
    });
    setReviews(current => current.map(card => ({
      ...card,
      cat: card.cat === category ? FALLBACK : card.cat,
      initialCat: card.initialCat === category ? FALLBACK : card.initialCat,
    })));
    if (filterCategory === category) setFilterCategory("*");
  }

  function addCategory(event) {
    event.preventDefault();
    const value = newCategory.trim();
    if (!value || categories.some(category => normalize(category) === normalize(value))) {
      say("Nombre vacío o repetido.", true);
      return;
    }
    setCategories(current => [...current.filter(category => category !== FALLBACK), value, FALLBACK]);
    setNewCategory("");
  }

  function updateRuleCategory(index, category) {
    setMerchantRules(current => current.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, cat: category } : rule));
  }

  function saveRuleName(index) {
    const draft = (ruleDrafts[index] ?? merchantRules[index].name).trim();
    const repeated = merchantRules.some((rule, ruleIndex) =>
      ruleIndex !== index && normalize(rule.name) === normalize(draft),
    );
    if (!draft || repeated) {
      say("Comercio vacío o repetido.", true);
      setRuleDrafts(current => {
        const next = { ...current };
        delete next[index];
        return next;
      });
      return;
    }
    setMerchantRules(current => current.map((rule, ruleIndex) => ruleIndex === index ? { ...rule, name: draft } : rule));
    setRuleDrafts(current => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportBackup() {
    download(
      `gastos-copia-${today()}.json`,
      JSON.stringify({
        version: 3,
        exportado: new Date().toISOString(),
        categorias: categories,
        gastos: items,
        gastosEliminados: deletedItemIds,
        presupuestos: budgets,
        reglasComercio: merchantRules,
        compradoresCuit: buyerNames,
      }),
      "application/json",
    );
  }

  async function importBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const nextCategories = [...categories];
      (Array.isArray(data.categorias) ? data.categorias : []).forEach(category => {
        if (typeof category === "string" && category.trim() &&
          !nextCategories.some(existing => normalize(existing) === normalize(category))) {
          nextCategories.splice(nextCategories.length - 1, 0, category.trim());
        }
      });
      const incomingItems = (Array.isArray(data.gastos) ? data.gastos : [])
        .filter(item => item && typeof item.date === "string" && Number(item.total) > 0);
      const nextBuyerNames = { ...buyerNames };
      if (data.compradoresCuit && typeof data.compradoresCuit === "object" && !Array.isArray(data.compradoresCuit)) {
        Object.entries(data.compradoresCuit).forEach(([cuit, name]) => {
          const digits = cuitDigits(cuit);
          if (isValidCuit(digits) && typeof name === "string" && name.trim()) nextBuyerNames[digits] = name.trim();
        });
      }
      incomingItems.forEach(item => {
        const digits = cuitDigits(item.buyerCuit);
        if (isValidCuit(digits) && typeof item.buyerName === "string" && item.buyerName.trim()) {
          nextBuyerNames[digits] = item.buyerName.trim();
        }
      });
      incomingItems.forEach(item => {
        if (item.cat && !nextCategories.includes(item.cat)) nextCategories.splice(nextCategories.length - 1, 0, item.cat);
      });
      const existingIds = new Set(items.map(item => item.id));
      const addedItems = [];
      incomingItems.forEach(item => {
        if (item.id && existingIds.has(item.id)) return;
        addedItems.push({
          id: item.id ? String(item.id) : makeId(),
          name: String(item.name || "Sin nombre"),
          date: item.date,
          total: Number(item.total),
          cat: String(item.cat || FALLBACK),
          ...(item.updatedAt ? { updatedAt: String(item.updatedAt) } : {}),
          ...(item.invoiceType ? { invoiceType: String(item.invoiceType) } : {}),
          ...(item.uploadedByName ? { uploadedByName: String(item.uploadedByName) } : {}),
          ...(item.uploadedByEmail ? { uploadedByEmail: String(item.uploadedByEmail) } : {}),
          ...(item.uploadedAt ? { uploadedAt: String(item.uploadedAt) } : {}),
          ...(item.receiptFileId ? {
            receiptFileId: String(item.receiptFileId),
            receiptWebViewLink: String(item.receiptWebViewLink || ""),
          } : {}),
          ...(isValidCuit(item.buyerCuit) ? {
            buyerCuit: formatCuit(item.buyerCuit),
            buyerName: String(item.buyerName || nextBuyerNames[cuitDigits(item.buyerCuit)] || ""),
          } : {}),
          ...(item.source === "audio" || item.source === "manual" ? { source: item.source } : {}),
        });
      });
      const nextBudgets = { ...budgets };
      if (data.presupuestos && typeof data.presupuestos === "object" && !Array.isArray(data.presupuestos)) {
        Object.entries(data.presupuestos).forEach(([category, value]) => {
          if (nextCategories.includes(category) && Number(value) > 0) nextBudgets[category] = Number(value);
        });
      }
      const nextRules = [...merchantRules];
      if (Array.isArray(data.reglasComercio)) {
        data.reglasComercio.forEach(rule => {
          if (!rule || typeof rule.name !== "string" || !rule.name.trim() || !nextCategories.includes(rule.cat)) return;
          const existing = findRule(nextRules, rule.name);
          if (existing) existing.cat = rule.cat;
          else nextRules.push({ name: rule.name.trim(), cat: rule.cat });
        });
      }
      setCategories(nextCategories);
      setItems(current => [...current, ...addedItems]);
      const restoredIds = new Set(addedItems.map(item => item.id));
      const importedDeletedIds = Array.isArray(data.gastosEliminados)
        ? data.gastosEliminados.filter(id => typeof id === "string")
        : [];
      setDeletedItemIds(current => {
        const next = new Set([...current, ...importedDeletedIds]);
        restoredIds.forEach(id => next.delete(id));
        return [...next];
      });
      setBudgets(nextBudgets);
      setMerchantRules(nextRules);
      setBuyerNames(nextBuyerNames);
      say(`Copia importada: ${addedItems.length} gasto(s) nuevo(s).`);
    } catch {
      say("El archivo no es una copia válida.", true);
    }
  }

  const months = useMemo(() => {
    return [...new Set([...items.map(item => item.date.slice(0, 7)), today().slice(0, 7)])].sort().reverse();
  }, [items]);
  const selectedMonth = months.includes(month) ? month : months[0];
  const monthlyItems = useMemo(
    () => items.filter(item => item.date.slice(0, 7) === selectedMonth),
    [items, selectedMonth],
  );
  const monthlyTotal = monthlyItems.reduce((sum, item) => sum + item.total, 0);
  const previousTotal = items
    .filter(item => item.date.slice(0, 7) === previousMonth(selectedMonth))
    .reduce((sum, item) => sum + item.total, 0);
  const difference = monthlyTotal - previousTotal;
  const comparison = difference === 0
    ? "Igual que el mes anterior"
    : `${money(Math.abs(difference))}${difference > 0 ? " más" : " menos"} que el mes anterior` +
      (previousTotal > 0 ? ` (${difference > 0 ? "+" : "−"}${Math.round(Math.abs(difference) / previousTotal * 100)}%)` : "");

  const filteredItems = useMemo(() => {
    const query = normalize(search);
    return items
      .filter(item =>
        (!query || normalize(item.name).includes(query)) &&
        (filterCategory === "*" || item.cat === filterCategory) &&
        (!dateFrom || item.date >= dateFrom) &&
        (!dateTo || item.date <= dateTo),
      )
      .sort((left, right) => right.date.localeCompare(left.date));
  }, [items, search, filterCategory, dateFrom, dateTo]);
  const filteredTotal = filteredItems.reduce((sum, item) => sum + item.total, 0);
  const categoriesByTotal = {};
  monthlyItems.forEach(item => {
    categoriesByTotal[item.cat] = (categoriesByTotal[item.cat] || 0) + item.total;
  });
  Object.keys(budgets).forEach(category => {
    if (Number(budgets[category]) > 0 && !Object.hasOwn(categoriesByTotal, category)) categoriesByTotal[category] = 0;
  });
  const monthlyCategories = Object.entries(categoriesByTotal).sort((left, right) => right[1] - left[1]);
  const chartMonths = Array.from({ length: 6 }, (_, index) => {
    const [year, monthNumber] = selectedMonth.split("-").map(Number);
    const date = new Date(year, monthNumber - 1 - (5 - index), 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const total = items
      .filter(item => item.date.slice(0, 7) === key)
      .reduce((sum, item) => sum + item.total, 0);
    return {
      key,
      label: new Intl.DateTimeFormat("es-AR", { month: "short" }).format(date).replace(".", ""),
      total,
    };
  });
  const chartMax = Math.max(1, ...chartMonths.map(entry => entry.total));
  const palette = ["#7048eb", "#ad91fb", "#44bfaa", "#f4bb61", "#f28a73", "#67a5e8"];
  let donutProgress = 0;
  const donutStops = monthlyCategories
    .filter(([, total]) => total > 0)
    .map(([, total], index) => {
      const start = donutProgress;
      donutProgress += total / (monthlyTotal || 1) * 100;
      return `${palette[index % palette.length]} ${start}% ${donutProgress}%`;
    });

  if (authLoading) {
    return (
      <main className="app-shell auth-shell">
        <section className="card auth-card" aria-live="polite">
          <div className="brand-mark" aria-hidden="true">g.</div>
          <h1>Conectando con tu cuenta</h1>
          <p>Estamos verificando el acceso seguro a Gastos.</p>
        </section>
      </main>
    );
  }

  if (!authEmail) {
    return (
      <main className="app-shell auth-shell">
        <section className="card auth-card">
          <div className="brand-mark" aria-hidden="true">g.</div>
          <p className="eyebrow">ACCESO PRIVADO</p>
          <h1>Ingresá a gasto.</h1>
          <p>Usá una cuenta Google autorizada para consultar y sincronizar los comprobantes.</p>
          {authError && <p className="auth-error" role="alert">{authError}</p>}
          <a className="primary-button auth-button" href="/api/auth?mode=start">Continuar con Google</a>
        </section>
      </main>
    );
  }

  if (!driveReady) {
    return (
      <main className="app-shell auth-shell">
        <section className="card auth-card">
          <div className="brand-mark" aria-hidden="true">g.</div>
          <p className="eyebrow">DRIVE COMPARTIDO</p>
          <h1>Conectando tus comprobantes</h1>
          <p>{driveStatus === "loading" ? "Cargando los datos compartidos…" : "No pudimos conectar con el almacenamiento compartido."}</p>
          {driveError && <p className="auth-error" role="alert">{driveError}</p>}
          {driveStatus === "error" && (
            <button type="button" className="primary-button auth-button" onClick={() => setDriveRetryCount(count => count + 1)}>
              Reintentar conexión
            </button>
          )}
          <button type="button" className="sec" onClick={signOut}>Cerrar sesión</button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <div className="head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M7 3H3v4m14-4h4v4M3 17v4h4m14-4v4h-4M7 8h10M7 12h10m-10 4h6" /></svg>
          </span>
          <h1>gasto<span>.</span></h1>
        </div>
        <div className="account-controls">
          <span className={`drive-status-badge${driveStatus === "error" ? " error" : ""}`} role="status">
            {driveStatus === "syncing" ? "Sincronizando" : driveStatus === "error" ? "Error en Drive" : "Drive conectado"}
          </span>
          {(authName || authEmail) && <span className="account-name" title={authEmail}>{authName || authEmail}</span>}
          <button type="button" className="sign-out-button" onClick={signOut}>Salir</button>
          <button className="gear" aria-label="Ajustes" title="Ajustes" onClick={() => setSettingsOpen(open => !open)}>⚙</button>
        </div>
      </div>

      {settingsOpen && (
        <div className="settings-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) setSettingsOpen(false);
        }}>
        <section className="card settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
          <div className="settings-heading">
            <div>
              <p className="eyebrow">PERSONALIZÁ TU EXPERIENCIA</p>
              <h2 id="settings-title">Ajustes</h2>
            </div>
            <button className="icon-button" aria-label="Cerrar ajustes" onClick={() => setSettingsOpen(false)}>×</button>
          </div>
          <label htmlFor="s-model" style={{ marginTop: 10 }}>Modelo</label>
          <input id="s-model" autoComplete="off" value={modelDraft} onChange={event => setModelDraft(event.target.value)} />
          <p className="empty" style={{ margin: "8px 0" }}>La clave de Gemini se configura en el servidor y no se guarda en este dispositivo.</p>
          <button onClick={() => {
            const value = modelDraft.trim() || MODEL_DEFAULT;
            setModel(value);
            setModelDraft(value);
            say("Modelo guardado.");
          }}>Guardar modelo</button>

          <h3>Categorías</h3>
          {categories.map(category => (
            <div className="catrow" key={category}>
              <input
                aria-label={`Categoría ${category}`}
                defaultValue={category}
                disabled={category === FALLBACK}
                onBlur={event => renameCategory(category, event.target.value)}
              />
              <button
                className="x"
                aria-label={`Borrar categoría ${category}`}
                disabled={category === FALLBACK}
                onClick={() => deleteCategory(category)}
              >✕</button>
            </div>
          ))}
          <form className="catrow" onSubmit={addCategory}>
            <input
              aria-label="Nueva categoría"
              placeholder="Nueva categoría"
              autoComplete="off"
              value={newCategory}
              onChange={event => setNewCategory(event.target.value)}
            />
            <button type="submit">Agregar</button>
          </form>
          <p className="empty" style={{ margin: "4px 0" }}>La IA clasifica usando estas categorías. “Otros” no se puede borrar.</p>

          <h3>Presupuestos mensuales</h3>
          {categories.filter(category => category !== FALLBACK).map(category => (
            <div className="setting-row two" key={category}>
              <label htmlFor={`budget-${category}`}>{category}</label>
              <input
                id={`budget-${category}`}
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="Sin tope"
                value={budgets[category] || ""}
                onChange={event => {
                  const value = Number(event.target.value);
                  setBudgets(current => {
                    const next = { ...current };
                    if (event.target.value.trim() && value > 0) next[category] = value;
                    else delete next[category];
                    return next;
                  });
                }}
              />
            </div>
          ))}
          <p className="empty" style={{ margin: "4px 0" }}>La barra avisa al llegar al 80% del tope y cambia de color al superarlo. Dejá vacío para quitar un tope.</p>

          <h3>Categorías por comercio</h3>
          {merchantRules.map((rule, index) => (
            <div className="setting-row" key={`${index}-${rule.name}`}>
              <input
                aria-label="Comercio de la regla"
                value={ruleDrafts[index] ?? rule.name}
                onChange={event => setRuleDrafts(current => ({ ...current, [index]: event.target.value }))}
                onBlur={() => saveRuleName(index)}
              />
              <CategorySelect
                value={rule.cat}
                categories={categories}
                label={`Categoría para ${rule.name}`}
                onChange={value => updateRuleCategory(index, value)}
              />
              <button className="x" aria-label={`Borrar regla de ${rule.name}`} title="Borrar regla" onClick={() => {
                setMerchantRules(current => current.filter((_, ruleIndex) => ruleIndex !== index));
                setRuleDrafts({});
              }}>✕</button>
            </div>
          ))}
          {!merchantRules.length && <div className="empty">No hay reglas guardadas.</div>}
          <p className="empty" style={{ margin: "4px 0" }}>Al cambiar manualmente la categoría de un gasto, se recuerda para los próximos tickets de ese comercio.</p>

          <h3>Compradores identificados por CUIT</h3>
          {Object.entries(buyerNames).length ? (
            Object.entries(buyerNames).map(([cuit, name]) => (
              <div className="setting-row buyer-name-row" key={cuit}>
                <strong>{formatCuit(cuit)}</strong>
                <input
                  aria-label={`Nombre asociado al CUIT ${formatCuit(cuit)}`}
                  value={name}
                  onChange={event => setBuyerNames(current => ({ ...current, [cuit]: event.target.value }))}
                />
                <button
                  className="x"
                  aria-label={`Quitar nombre del CUIT ${formatCuit(cuit)}`}
                  title="Quitar asociación"
                  onClick={() => setBuyerNames(current => {
                    const next = { ...current };
                    delete next[cuit];
                    return next;
                  })}
                >✕</button>
              </div>
            ))
          ) : (
            <p className="empty">Los CUIT de compradores se guardan acá cuando confirmás un comprobante.</p>
          )}
          <p className="empty" style={{ margin: "4px 0" }}>La asociación se guarda en este dispositivo y también se incluye en las copias de seguridad.</p>

          <h3>Copia de seguridad</h3>
          <div className="row">
            <button className="sec" onClick={exportBackup}>Exportar copia</button>
            <button className="sec" onClick={() => backupInput.current?.click()}>Importar copia</button>
          </div>
          <input
            ref={backupInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={importBackup}
          />
          <div className="row" style={{ marginTop: 14 }}>
            <button className="sec" onClick={() => setSettingsOpen(false)}>Cerrar</button>
          </div>
        </section>
        </div>
      )}

      {activeTab === "tickets" && (
      <>
      <section className="card upload-card">
        <div className="upload-heading">
          <div>
            <p className="eyebrow">REGISTRO CON COMPROBANTE</p>
            <h2>Escaneá tu compra</h2>
            <p className="intro-copy">La IA completa los datos para que los revises antes de guardar.</p>
          </div>
          <span className="upload-art" aria-hidden="true">▤</span>
        </div>
        <div className="row upload-actions">
          <button className="primary-button" disabled={reading} onClick={() => cameraInput.current?.click()}>📷 Sacar foto</button>
          <button className="sec" onClick={() => galleryInput.current?.click()}>▧ Galería</button>
          <button className="sec" onClick={() => { addReviewCard({ source: "manual" }); say(""); }}>＋ Carga manual</button>
        </div>
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={async event => {
          await addFiles(event.target.files);
          event.target.value = "";
        }} />
        <input ref={galleryInput} type="file" accept="image/*" multiple hidden onChange={async event => {
          await addFiles(event.target.files);
          event.target.value = "";
        }} />
        <div className="q">
          {queue.map((file, index) => (
            <div className="th" key={file.url}>
              <img src={file.url} alt={`Ticket ${index + 1}`} />
              <button className="x" aria-label="Quitar foto" onClick={() => {
                URL.revokeObjectURL(file.url);
                setQueue(current => current.filter(item => item !== file));
              }}>✕</button>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={!queue.length || reading} onClick={readTickets}>
            {reading ? "Leyendo…" : queue.length > 1 ? `Leer ${queue.length} tickets` : "Leer ticket"}
          </button>
          {queue.length > 0 && <button className="sec" onClick={clearQueue}>Vaciar</button>}
        </div>
        <div className={`message${message.error ? " err" : ""}`} role="status">{message.text}</div>
      </section>

      {reviews.length > 0 && (
        <section className="card review-section">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>2. Revisá y guardá</h2>
            <button disabled={saving} onClick={saveAllReviews}>{saving ? "Guardando…" : "Guardar todos"}</button>
          </div>
          {reviews.map(card => (
            <div className="rc" key={card.id}>
              {card.url && <img src={card.url} alt="Ticket" />}
              <div className="body">
                <div className="grid">
                  <div className="full">
                    <label htmlFor={`review-name-${card.id}`}>Comercio</label>
                    <input
                      id={`review-name-${card.id}`}
                      value={card.name}
                      placeholder="Comercio"
                      onChange={event => {
                        const name = event.target.value;
                        const rule = findRule(merchantRules, name);
                        updateReview(card.id, {
                          name,
                          ...(rule && !card.catTouched ? { cat: rule.cat, initialCat: rule.cat } : {}),
                          duplicate: false,
                          warning: "",
                        });
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor={`review-date-${card.id}`}>Fecha</label>
                    <input id={`review-date-${card.id}`} type="date" value={card.date} onChange={event => updateReview(card.id, { date: event.target.value, duplicate: false, warning: "" })} />
                  </div>
                  <div>
                    <label htmlFor={`review-total-${card.id}`}>Total</label>
                    <input id={`review-total-${card.id}`} type="number" step="0.01" min="0" inputMode="decimal" value={card.total} onChange={event => updateReview(card.id, { total: event.target.value, duplicate: false, warning: "" })} />
                  </div>
                  <div className="full">
                    <label htmlFor={`review-cat-${card.id}`}>Categoría</label>
                    <CategorySelect
                      id={`review-cat-${card.id}`}
                      value={card.cat}
                      categories={categories}
                      label={`Categoría del gasto ${card.name}`}
                      onChange={value => updateReview(card.id, { cat: value, catTouched: true })}
                    />
                  </div>
                  {card.source !== "audio" && (
                    <div className="full buyer-review">
                      <strong>Datos del comprador</strong>
                      <p>Se registra el CUIT del comprador/receptor, no el del comercio que emitió el comprobante.</p>
                      <label htmlFor={`review-buyer-cuit-${card.id}`}>CUIT del comprador (opcional)</label>
                      <input
                        id={`review-buyer-cuit-${card.id}`}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="20-12345678-9"
                        value={card.buyerCuit}
                        onChange={event => {
                          const buyerCuit = event.target.value;
                          const nextKey = cuitDigits(buyerCuit);
                          const currentKey = cuitDigits(card.buyerCuit);
                          updateReview(card.id, {
                            buyerCuit,
                            buyerName: buyerNames[nextKey] || (nextKey === currentKey ? card.buyerName : ""),
                            warning: "",
                          });
                        }}
                      />
                      {!card.buyerCuit.trim() ? (
                        <p>Dejalo vacío si el comprobante no muestra el CUIT del comprador.</p>
                      ) : !isValidCuit(card.buyerCuit) ? (
                        <p className="warn">Verificá que el CUIT del comprador tenga 11 dígitos y sea válido.</p>
                      ) : (
                        <>
                          <label htmlFor={`review-buyer-name-${card.id}`}>Nombre asociado al CUIT</label>
                          <input
                            id={`review-buyer-name-${card.id}`}
                            autoComplete="organization"
                            placeholder="Nombre del comprador"
                            value={card.buyerName}
                            onChange={event => updateReview(card.id, { buyerName: event.target.value, warning: "" })}
                          />
                          <p>{buyerNames[cuitDigits(card.buyerCuit)] ? "CUIT ya registrado. Podés corregir el nombre si hace falta." : "CUIT nuevo: ingresá el nombre para guardarlo y reconocerlo en próximos comprobantes."}</p>
                        </>
                      )}
                    </div>
                  )}
                  {card.warning && <div className="warn full">{card.warning}</div>}
                  <div className="full invoice-type">
                    {card.source === "audio"
                      ? <>Origen: <strong>Gasto por voz (sin comprobante)</strong></>
                      : card.source === "manual"
                        ? <>Origen: <strong>Carga manual</strong></>
                      : <>Tipo de comprobante: <strong>{formatInvoiceType(card.invoiceType)}</strong></>}
                  </div>
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button disabled={saving} onClick={() => saveOneReview(card)}>{saving ? "Guardando…" : card.duplicate ? "Guardar igual" : "Guardar"}</button>
                  <button className="sec" onClick={() => removeReview(card.id)}>Descartar</button>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}
      </>
      )}

      {activeTab === "audio" && (
      <section className="card audio-card">
        <div className="audio-mark" aria-hidden="true">♫</div>
        <p className="eyebrow">CAPTURA POR VOZ</p>
        <h2>¿No te dieron comprobante?</h2>
        <p className="intro-copy">Contá qué compraste y cuánto pagaste. La IA completará los datos para que los revises. Máximo 60 segundos.</p>
        {audioRecording && (
          <div className="recording-status" aria-hidden="true">
            Grabando {String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:{String(recordingSeconds % 60).padStart(2, "0")}
          </div>
        )}
        <div className="row audio-actions">
          <button className="primary-button" disabled={reading || audioStarting || audioProcessing} onClick={audioRecording ? () => stopAudioRecording() : startAudioRecording}>
            {audioRecording ? "Detener y analizar" : audioStarting ? "Activando micrófono…" : audioProcessing ? "Analizando…" : "🎙 Grabar gasto"}
          </button>
          {audioRecording && <button className="sec" onClick={() => stopAudioRecording(true)}>Cancelar</button>}
        </div>
        <div className={`message${message.error ? " err" : ""}`} role="status">{message.text}</div>
      </section>
      )}

      {activeTab === "history" && (
        <>
          <section className="dashboard-intro">
            <div>
              <p className="eyebrow"><span className="status-dot" /> RESUMEN PERSONAL</p>
              <h2>Tus gastos</h2>
              <p className="intro-copy">Llevá el control de lo que gastás, sin complicarte.</p>
            </div>
            <label className="month-picker">
              <span>Mes</span>
              <select aria-label="Mes del resumen" value={selectedMonth} onChange={event => setMonth(event.target.value)}>
                {months.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
          </section>

          <div className="dashboard-grid">
            <section className="hero-card">
              <div className="hero-decoration" aria-hidden="true">
                <span className="hero-orbit" />
                <span className="hero-receipt">
                  <i /><i /><i /><b />
                </span>
              </div>
              <div className="hero-copy">
                <p className="hero-label">
                  <span className="hero-label-icon" aria-hidden="true">⌑</span>
                  Total del mes
                </p>
                <p className="hero-total">{money(monthlyTotal)} <span>ARS</span></p>
              </div>
              <div className="hero-comparison">
                <span className={`comparison-pill ${difference > 0 ? "increase" : difference < 0 ? "decrease" : "neutral"}`}>
                  {difference > 0 ? "↗" : difference < 0 ? "↘" : "→"} {comparison}
                </span>
                <span>vs. mes anterior</span>
              </div>
            </section>

            <section className="dashboard-card category-card">
              <div className="section-heading">
                <div>
                  <h3>Por categoría</h3>
                  <p>Distribución de este mes</p>
                </div>
                <span className="heading-icon" aria-hidden="true">◉</span>
              </div>
              {monthlyTotal > 0 ? (
                <div className="category-overview">
                  <div
                    className="category-donut"
                    role="img"
                    aria-label={`Gastos por categoría. Total ${money(monthlyTotal)}`}
                    style={{ background: `conic-gradient(${donutStops.join(", ")})` }}
                  >
                    <div className="donut-center">
                      <strong>{monthlyCategories.filter(([, total]) => total > 0).length}</strong>
                      <span>categorías</span>
                    </div>
                  </div>
                  <div className="category-legend">
                    {monthlyCategories.filter(([, total]) => total > 0).map(([category, total], index) => (
                      <div className="legend-row" key={category}>
                        <span className="legend-dot" style={{ background: palette[index % palette.length] }} />
                        <span className="legend-name">{category}</span>
                        <strong>{money(total)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="empty-dashboard">Todavía no hay gastos registrados en este mes.</div>
              )}
            </section>

            <section className="dashboard-card movements-card">
              <div className="section-heading movements-heading">
                <div>
                  <h3>Movimientos</h3>
                  <p>{filteredItems.length} gasto(s) registrado(s)</p>
                </div>
                <button className="control-button" onClick={() => {
                  const quote = value => `"${String(value).replace(/"/g, '""')}"`;
                  const csv = ["fecha,comercio,categoria,total", ...filteredItems.map(item =>
                    [item.date, quote(item.name), quote(item.cat), item.total].join(","),
                  )].join("\n");
                  download("gastos.csv", `\ufeff${csv}`, "text/csv;charset=utf-8");
                }}>
                  <span aria-hidden="true">⇩</span> Exportar CSV
                </button>
              </div>
              <div className="movement-filters">
                <label className="search-field">
                  <span aria-hidden="true">⌕</span>
                  <input id="filter-name" placeholder="Buscar por comercio..." autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} />
                </label>
                <select id="filter-cat" aria-label="Filtrar por categoría" value={filterCategory} onChange={event => setFilterCategory(event.target.value)}>
                  <option value="*">Todas las categorías</option>
                  {categories.map(category => <option key={category} value={category}>{category}</option>)}
                </select>
                <label className="date-filter">
                  <span>Desde</span>
                  <input id="filter-from" aria-label="Desde" type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} />
                </label>
                <label className="date-filter">
                  <span>Hasta</span>
                  <input id="filter-to" aria-label="Hasta" type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} />
                </label>
              </div>
              <div className="movement-total">
                <span>{filteredItems.length} resultado(s)</span>
                <strong>{money(filteredTotal)}</strong>
                {(search || filterCategory !== "*" || dateFrom || dateTo) && (
                  <button className="text-button" onClick={() => {
                    setSearch("");
                    setFilterCategory("*");
                    setDateFrom("");
                    setDateTo("");
                  }}>Limpiar filtros</button>
                )}
              </div>
              {filteredItems.length ? (
                <div className="movement-list">
                  {filteredItems.map(item => {
                    const categoryIndex = Math.max(0, categories.indexOf(item.cat));
                    const color = palette[categoryIndex % palette.length];
                    const expanded = expandedMovementIds.includes(item.id);
                    const uploadedBy = item.uploadedByName || "No registrado";
                    const sourceLabel = item.source === "audio"
                      ? "Audio sin comprobante"
                      : item.source === "manual"
                        ? "Carga manual"
                        : item.invoiceType
                          ? formatInvoiceType(item.invoiceType)
                          : "Comprobante";
                    return (
                      <article
                        className={`movement-row${expanded ? " expanded" : ""}`}
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        aria-expanded={expanded}
                        onClick={() => setExpandedMovementIds(current =>
                          current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id]
                        )}
                        onKeyDown={event => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setExpandedMovementIds(current =>
                              current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id]
                            );
                          }
                        }}
                      >
                        <div className="movement-summary">
                          <span className="movement-category" style={{ color, background: `${color}1c` }}>
                            {item.cat.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="movement-description">
                            <strong>{item.name}</strong>
                            <span>{item.cat} · {shortDate(item.date)}</span>
                          </div>
                          <strong className="movement-amount">{money(item.total)}</strong>
                          <span className="movement-chevron" aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
                        </div>
                        <div className="movement-actions">
                          <button className="icon-button small" title="Editar gasto" aria-label={`Editar ${item.name}`} onClick={event => { event.stopPropagation(); openEdit(item); }}>✎</button>
                          <button className="icon-button small danger" title="Borrar gasto" aria-label={`Borrar ${item.name}`} onClick={event => { event.stopPropagation(); deleteItem(item.id); }}>×</button>
                        </div>
                        {expanded && (
                          <div className="movement-details" onClick={event => event.stopPropagation()}>
                            <div><span>Comercio / servicio</span><strong>{item.name || "Sin nombre"}</strong></div>
                            <div><span>Fecha del gasto</span><strong>{shortDate(item.date)}</strong></div>
                            <div><span>Categoría</span><strong>{item.cat}</strong></div>
                            <div><span>Total</span><strong>{money(item.total)}</strong></div>
                            <div><span>Origen</span><strong>{sourceLabel}</strong></div>
                            <div><span>Subido por</span><strong>{uploadedBy}{item.uploadedByEmail ? ` · ${item.uploadedByEmail}` : ""}</strong></div>
                            {item.uploadedAt && <div><span>Fecha de subida</span><strong>{dateTime(item.uploadedAt)}</strong></div>}
                            {item.buyerCuit && (
                              <div><span>Comprador</span><strong>{buyerNames[cuitDigits(item.buyerCuit)] || item.buyerName || "Sin nombre"} · {formatCuit(item.buyerCuit)}</strong></div>
                            )}
                            {item.receiptWebViewLink && (
                              <div className="movement-detail-link">
                                <span>Comprobante</span>
                                <a className="receipt-drive-link" href={item.receiptWebViewLink} target="_blank" rel="noreferrer">Abrir foto en Drive</a>
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-dashboard">No encontramos movimientos. Probá cambiar la búsqueda o los filtros.</div>
              )}
            </section>

            <aside className="dashboard-aside">
              <section className="dashboard-card budget-card">
                <div className="section-heading">
                  <div>
                    <h3>Presupuestos</h3>
                    <p>Límites del mes</p>
                  </div>
                  <button className="text-button" onClick={() => setSettingsOpen(true)}>Gestionar</button>
                </div>
                {categories.filter(category => category !== FALLBACK && Number(budgets[category]) > 0).length ? (
                  <div className="budget-list">
                    {categories.filter(category => category !== FALLBACK && Number(budgets[category]) > 0).map((category, index) => {
                      const spent = categoriesByTotal[category] || 0;
                      const limit = Number(budgets[category]);
                      const progress = spent / limit;
                      const tone = progress >= 1 ? "over" : progress >= 0.8 ? "near" : "";
                      return (
                        <div className="budget-item" key={category}>
                          <div className="budget-label">
                            <strong>{category}</strong>
                            {tone && <span className={`budget-status ${tone}`}>{progress >= 1 ? "Superado" : "Cerca del límite"}</span>}
                            <span className="budget-value">{money(spent)} <small>/ {money(limit)}</small></span>
                          </div>
                          <div className="budget-track">
                            <span className={tone} style={{ width: `${Math.min(progress * 100, 100)}%`, background: tone ? undefined : palette[index % palette.length] }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty-dashboard compact">
                    Todavía no definiste presupuestos.
                    <button className="text-button" onClick={() => setSettingsOpen(true)}>Crear un límite</button>
                  </div>
                )}
              </section>

              <section className="dashboard-card trend-card">
                <div className="section-heading">
                  <div>
                    <h3>Evolución mensual</h3>
                    <p>Últimos seis meses</p>
                  </div>
                  <span className="heading-icon" aria-hidden="true">↗</span>
                </div>
                <div className="trend-chart" aria-label="Gráfico de gasto de los últimos seis meses">
                  {chartMonths.map(entry => (
                    <button
                      type="button"
                      className={`trend-column${entry.key === selectedMonth ? " selected" : ""}`}
                      key={entry.key}
                      title={`${entry.key}: ${money(entry.total)}`}
                      aria-label={`${entry.key}: ${money(entry.total)}`}
                      aria-pressed={entry.key === selectedMonth}
                      onClick={() => setMonth(entry.key)}
                    >
                      <span className="trend-bar-track">
                        <span style={{ height: `${entry.total ? Math.max(6, entry.total / chartMax * 100) : 3}%` }} />
                      </span>
                      <span className="trend-month">{entry.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            </aside>
          </div>
        </>
      )}

      <dialog
        ref={scannerDialogRef}
        className="scanner-dialog"
        aria-labelledby="scanner-title"
        onCancel={event => {
          event.preventDefault();
          setScannerOpen(false);
        }}
        onMouseDown={event => {
          if (event.target === event.currentTarget) setScannerOpen(false);
        }}
      >
        <div className="scanner-content">
          <div className="scanner-heading">
            <h2 id="scanner-title">Escanear comprobante</h2>
            <button type="button" className="icon-button scanner-close" aria-label="Cerrar escáner" onClick={() => setScannerOpen(false)}>×</button>
          </div>
          <div className="scanner-camera-stage">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M5 10h5l2-3h8l2 3h5v15H5z" />
              <circle cx="16" cy="17" r="5" />
            </svg>
            <p>La cámara se abrirá al tocar “Tomar foto”. Si no inicia, podés elegir una imagen de la galería.</p>
          </div>
          <p className="scanner-hint">Encuadrá el comprobante completo o elegí hasta {MAX_TICKETS} fotos.</p>
          <div className="scanner-actions">
            <button type="button" className="primary-button" disabled={reading} onClick={() => directCameraInput.current?.click()}>
              <span aria-hidden="true">▣</span> Tomar foto
            </button>
            <button type="button" className="sec" onClick={() => scannerGalleryInput.current?.click()}>
              <span aria-hidden="true">▧</span> Galería
            </button>
            <button type="button" className="sec" onClick={() => {
              setActiveTab("tickets");
              setScannerOpen(false);
              addReviewCard({ source: "manual" });
              say("");
            }}>
              <span aria-hidden="true">✎</span> Carga manual
            </button>
            <button
              type="button"
              className="sec"
              disabled={!queue.length || reading}
              onClick={() => {
                setActiveTab("tickets");
                setScannerOpen(false);
                readTickets();
              }}
            >
              <span aria-hidden="true">↗</span> {queue.length ? `Leer ${queue.length} foto(s) listas` : "Leer fotos listas"}
            </button>
          </div>
        </div>
      </dialog>

      <nav className="bottom-nav" aria-label="Navegacion principal">
        <button
          type="button"
          className={activeTab === "history" ? "nav-button active" : "nav-button"}
          aria-label="Gastos"
          aria-current={activeTab === "history" ? "page" : undefined}
          onClick={() => setActiveTab("history")}
        >
          <span className="nav-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 4h6M9 12h6m-6 4h4" /></svg>
          </span>
          <span>Gastos</span>
        </button>
        <button
          type="button"
          className="nav-button"
          aria-label="Escanear ticket"
          disabled={reading || audioStarting || audioRecording || audioProcessing}
          onClick={() => setScannerOpen(true)}
        >
          <span className="nav-icon nav-icon-main" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 7h3l1.5-2h7L17 7h3v12H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /></svg>
          </span>
          <span>Escanear</span>
        </button>
        <button
          type="button"
          className={activeTab === "audio" ? "nav-button active" : "nav-button"}
          aria-label="Grabar gasto por voz"
          aria-current={activeTab === "audio" ? "page" : undefined}
          disabled={reading || audioStarting || audioProcessing}
          onClick={() => {
            setActiveTab("audio");
            if (audioRecording) stopAudioRecording();
            else startAudioRecording();
          }}
        >
          <span className="nav-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" /></svg>
          </span>
          <span>Audio</span>
        </button>
      </nav>

      <input ref={directCameraInput} type="file" accept="image/*" capture="environment" hidden onChange={async event => {
        if (event.target.files?.length) {
          setScannerOpen(false);
          setActiveTab("tickets");
          await addFiles(event.target.files, true);
        }
        event.target.value = "";
      }} />
      <input ref={scannerGalleryInput} type="file" accept="image/*" multiple hidden onChange={async event => {
        if (event.target.files?.length) {
          setScannerOpen(false);
          setActiveTab("tickets");
          await addFiles(event.target.files, true);
        }
        event.target.value = "";
      }} />

      <dialog ref={dialogRef} onCancel={event => { event.preventDefault(); setEditing(null); }}>
        <form onSubmit={saveEdit}>
          <h2>Editar gasto</h2>
          {editValues && (
            <div className="grid">
              <div className="full">
                <label htmlFor="e-name">Comercio</label>
                <input id="e-name" value={editValues.name} onChange={event => setEditValues(current => ({ ...current, name: event.target.value }))} />
              </div>
              <div>
                <label htmlFor="e-date">Fecha</label>
                <input id="e-date" type="date" value={editValues.date} onChange={event => setEditValues(current => ({ ...current, date: event.target.value }))} />
              </div>
              <div>
                <label htmlFor="e-total">Total</label>
                <input id="e-total" type="number" step="0.01" min="0" inputMode="decimal" value={editValues.total} onChange={event => setEditValues(current => ({ ...current, total: event.target.value }))} />
              </div>
              <div className="full">
                <label htmlFor="e-cat">Categoría</label>
                <CategorySelect
                  id="e-cat"
                  value={editValues.cat}
                  categories={categories}
                  label="Categoría"
                  onChange={value => setEditValues(current => ({ ...current, cat: value }))}
                />
              </div>
              <div className="full">
                <label htmlFor="e-buyer-cuit">CUIT del comprador</label>
                <input
                  id="e-buyer-cuit"
                  inputMode="numeric"
                  placeholder="Opcional · 20-12345678-9"
                  value={editValues.buyerCuit}
                  onChange={event => updateEditBuyerCuit(event.target.value)}
                />
              </div>
              {isValidCuit(editValues.buyerCuit) && (
                <div className="full">
                  <label htmlFor="e-buyer-name">Nombre asociado al CUIT</label>
                  <input
                    id="e-buyer-name"
                    autoComplete="organization"
                    value={editValues.buyerName}
                    onChange={event => setEditValues(current => ({ ...current, buyerName: event.target.value }))}
                  />
                </div>
              )}
            </div>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit">Guardar cambios</button>
            <button type="button" className="sec" onClick={() => setEditing(null)}>Cancelar</button>
          </div>
        </form>
      </dialog>
    </main>
  );
}

export default App;
