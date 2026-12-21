import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import CategorySelect from "./components/CategorySelect";
import CashFlowPage from "./components/CashFlowPage";
import ClientPage from "./components/ClientPage";
import Icon from "./components/Icon";
import MovementRow from "./components/MovementRow";
import SuppliersPage from "./components/SuppliersPage";
import { readFileAsBase64, shrinkImage } from "./lib/files";
import {
  CASH_ACCOUNTS,
  INCOME_ACCOUNTS,
  INCOME_CATEGORIES,
  reconcileExpenseMovements,
  upsertExpenseMovement,
} from "./lib/cash";
import {
  cuitDigits,
  FALLBACK,
  findRule,
  formatCuit,
  isValidCuit,
  makeId,
  money,
  normalize,
  shortDate,
  today,
} from "./lib/format";
import {
  initialBuyerNames,
  initialBudgets,
  initialCashMovements,
  initialCategories,
  initialClients,
  initialDeletedCashMovementIds,
  initialDeletedItemIds,
  initialRules,
  initialSuppliers,
  MAX_AUDIO_SECONDS,
  MAX_TICKETS,
  mergeSharedSnapshots,
  MODEL_DEFAULT,
  readStored,
  EXTRACTION_CATEGORIES,
  STORAGE,
  writeStored,
} from "./lib/storage";

const ExecutiveDashboard = lazy(() => import("./components/ExecutiveDashboard"));
const PAYMENT_ACCOUNTS = CASH_ACCOUNTS;
const PAYMENT_STATUSES = ["Pagado", "Pendiente"];
const DELIVERY_STATUSES = ["Entregado", "Pendiente"];
const NEW_SUPPLIER = "__new__";
const EXPENSE_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    proveedor: { type: "STRING", nullable: true },
    cuit_proveedor: { type: "STRING", nullable: true },
    fecha: { type: "STRING", nullable: true },
    concepto: { type: "STRING" },
    categoria: { type: "STRING", enum: EXTRACTION_CATEGORIES },
    monto_total: { type: "NUMBER", nullable: true },
    es_facturado: { type: "BOOLEAN" },
    nro_factura_cae: { type: "STRING", nullable: true },
    iva_monto: { type: "NUMBER", nullable: true },
    estado_pago: { type: "STRING", enum: PAYMENT_STATUSES, nullable: true },
    cuenta_pago: { type: "STRING", enum: PAYMENT_ACCOUNTS, nullable: true },
    estado_entrega: { type: "STRING", enum: DELIVERY_STATUSES },
  },
  required: [
    "proveedor",
    "cuit_proveedor",
    "fecha",
    "concepto",
    "categoria",
    "monto_total",
    "es_facturado",
    "nro_factura_cae",
    "iva_monto",
    "estado_pago",
    "cuenta_pago",
    "estado_entrega",
  ],
};

function supplierNameKey(value) {
  return normalize(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?)\b/gi, "")
    .replace(/[^a-z0-9]/g, "");
}

function findSupplierMatch(suppliers, name, cuit) {
  const digits = cuitDigits(cuit);
  return suppliers.find(supplier => {
    const savedCuit = cuitDigits(supplier.cuit);
    if (digits && savedCuit === digits) return true;
    if (digits && savedCuit && savedCuit !== digits) return false;
    return normalize(supplier.name) === normalize(name) ||
      (supplierNameKey(name) && supplierNameKey(supplier.name) === supplierNameKey(name));
  });
}

function extractedReview(receipt, suppliers, source, url = "") {
  const supplierName = typeof receipt.proveedor === "string" ? receipt.proveedor.trim() : "";
  const supplierCuit = typeof receipt.cuit_proveedor === "string" || typeof receipt.cuit_proveedor === "number"
    ? String(receipt.cuit_proveedor).trim()
    : "";
  const supplier = findSupplierMatch(suppliers, supplierName, supplierCuit);
  const total = typeof receipt.monto_total === "number" && Number.isFinite(receipt.monto_total)
    ? String(receipt.monto_total)
    : "";
  const taxAmount = typeof receipt.iva_monto === "number" && Number.isFinite(receipt.iva_monto)
    ? String(receipt.iva_monto)
    : "";
  return {
    source,
    url,
    name: supplier?.name || supplierName,
    supplierId: supplier?.id || (supplierName ? NEW_SUPPLIER : ""),
    supplierName: supplier?.name || supplierName,
    supplierCuit: supplier?.cuit || supplierCuit,
    date: typeof receipt.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(receipt.fecha)
      ? receipt.fecha
      : "",
    concept: typeof receipt.concepto === "string" ? receipt.concepto : "",
    total,
    cat: EXTRACTION_CATEGORIES.includes(receipt.categoria) ? receipt.categoria : FALLBACK,
    isInvoiced: typeof receipt.es_facturado === "boolean" ? receipt.es_facturado : false,
    invoiceNumber: typeof receipt.nro_factura_cae === "string" ? receipt.nro_factura_cae : "",
    taxAmount,
    paymentStatus: PAYMENT_STATUSES.includes(receipt.estado_pago) ? receipt.estado_pago : "",
    paymentAccount: PAYMENT_ACCOUNTS.includes(receipt.cuenta_pago) ? receipt.cuenta_pago : "",
    deliveryStatus: DELIVERY_STATUSES.includes(receipt.estado_entrega) ? receipt.estado_entrega : "Entregado",
    buyerCuit: "",
    buyerName: "",
  };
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
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [clients, setClients] = useState(initialClients);
  const [cashMovements, setCashMovements] = useState(initialCashMovements);
  const [deletedCashMovementIds, setDeletedCashMovementIds] = useState(initialDeletedCashMovementIds);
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
  const [audioNotice, setAudioNotice] = useState("");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("budgets");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerPrompt, setScannerPrompt] = useState(false);
  const [scannerProcessing, setScannerProcessing] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [ruleDrafts, setRuleDrafts] = useState({});
  const [month, setMonth] = useState(today().slice(0, 7));
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("*");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [activeTab, setActiveTab] = useState("dashboard");
  const [editing, setEditing] = useState(null);
  const [editValues, setEditValues] = useState(null);
  const [payingExpense, setPayingExpense] = useState(null);
  const [payingAccount, setPayingAccount] = useState("");
  const paymentDialogRef = useRef(null);
  const directCameraInput = useRef(null);
  const scannerGalleryInput = useRef(null);
  const audioRecorder = useRef(null);
  const audioStream = useRef(null);
  const audioChunks = useRef([]);
  const discardAudio = useRef(false);
  const audioStopPending = useRef(false);
  const audioHoldActive = useRef(false);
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
    suppliers,
    clients,
    cashMovements,
    deletedCashMovementIds,
  }), [
    items,
    deletedItemIds,
    categories,
    budgets,
    merchantRules,
    buyerNames,
    suppliers,
    clients,
    cashMovements,
    deletedCashMovementIds,
  ]);
  const sharedSnapshotRef = useRef(sharedSnapshot);
  sharedSnapshotRef.current = sharedSnapshot;

  function applySharedSnapshot(remoteSnapshot) {
    const merged = mergeSharedSnapshots(sharedSnapshotRef.current, remoteSnapshot || {});
    const expensesById = new Map(merged.items.map(item => [item.id, item]));
    const staleExpenseMovements = merged.cashMovements.filter(movement =>
      movement.expenseId &&
      expensesById.has(movement.expenseId) &&
      expensesById.get(movement.expenseId).paymentStatus !== "Pagado",
    );
    const deletedMovementIds = [...new Set([
      ...merged.deletedCashMovementIds,
      ...staleExpenseMovements.map(movement => movement.id),
    ])];
    const deletedMovements = new Set(deletedMovementIds);
    const movementsToReconcile = merged.cashMovements.filter(movement =>
      !deletedMovements.has(movement.id),
    );
    const reconciledCashMovements = reconcileExpenseMovements(
      merged.items,
      movementsToReconcile,
      deletedMovementIds,
    );
    setItems(current => JSON.stringify(current) === JSON.stringify(merged.items) ? current : merged.items);
    setDeletedItemIds(current => JSON.stringify(current) === JSON.stringify(merged.deletedItemIds) ? current : merged.deletedItemIds);
    setCategories(current => JSON.stringify(current) === JSON.stringify(merged.categories) ? current : merged.categories);
    setBudgets(current => JSON.stringify(current) === JSON.stringify(merged.budgets) ? current : merged.budgets);
    setMerchantRules(current => JSON.stringify(current) === JSON.stringify(merged.merchantRules) ? current : merged.merchantRules);
    setBuyerNames(current => JSON.stringify(current) === JSON.stringify(merged.buyerNames) ? current : merged.buyerNames);
    setSuppliers(current => JSON.stringify(current) === JSON.stringify(merged.suppliers) ? current : merged.suppliers);
    setClients(current => JSON.stringify(current) === JSON.stringify(merged.clients) ? current : merged.clients);
    setCashMovements(current => JSON.stringify(current) === JSON.stringify(reconciledCashMovements) ? current : reconciledCashMovements);
    setDeletedCashMovementIds(current => JSON.stringify(current) === JSON.stringify(deletedMovementIds)
      ? current
      : deletedMovementIds,
    );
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
    if (!writeStored(STORAGE.suppliers, suppliers)) setMessage({ text: "No se pudieron guardar los proveedores en este navegador.", error: true });
  }, [suppliers]);
  useEffect(() => {
    if (!writeStored(STORAGE.clients, clients)) setMessage({ text: "No se pudieron guardar los clientes en este navegador.", error: true });
  }, [clients]);
  useEffect(() => {
    if (!writeStored(STORAGE.cashMovements, cashMovements)) setMessage({ text: "No se pudieron guardar los movimientos de caja en este navegador.", error: true });
  }, [cashMovements]);
  useEffect(() => {
    if (!writeStored(STORAGE.deletedCashMovementIds, deletedCashMovementIds)) setMessage({ text: "No se pudieron guardar las eliminaciones del libro de caja.", error: true });
  }, [deletedCashMovementIds]);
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
    if (payingExpense) {
      if (!paymentDialogRef.current.open) paymentDialogRef.current.showModal();
    } else if (paymentDialogRef.current?.open) {
      paymentDialogRef.current.close();
    }
  }, [payingExpense]);
  useEffect(() => {
    if (scannerOpen) {
      if (!scannerDialogRef.current.open) scannerDialogRef.current.showModal();
    } else if (scannerDialogRef.current?.open) {
      scannerDialogRef.current.close();
    }
  }, [scannerOpen]);
  useEffect(() => {
    const input = directCameraInput.current;
    if (!input) return undefined;
    const handleCancel = () => {
      setScannerPrompt(false);
      setScannerOpen(true);
    };
    input.addEventListener("cancel", handleCancel);
    return () => input.removeEventListener("cancel", handleCancel);
  }, []);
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

  function navigateToTab(tab) {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: "smooth" });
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
      const supplierDirectory = suppliers.map(supplier => ({
        id: supplier.id,
        nombre: supplier.name,
        cuit: supplier.cuit || null,
      }));
      const response = await fetch("/api/gemini", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          contents: [{
            parts: [
              { text: `Escuchá este audio en español y registrá el gasto que describe. Respondé SOLO un objeto JSON válido con exactamente estas claves y tipos: {"proveedor": string|null, "cuit_proveedor": string|null, "fecha": "YYYY-MM-DD"|null, "concepto": string, "categoria": "Insumos"|"Mecanizado"|"Herramientas"|"Servicios"|"Combustible"|"Ferretería"|"Otros", "monto_total": number|null, "es_facturado": boolean, "nro_factura_cae": string|null, "iva_monto": number|null, "estado_pago": "Pagado"|"Pendiente"|null, "cuenta_pago": "Efectivo"|"Banco"|"Mercado Pago"|"Tarjeta"|"Cheque"|null, "estado_entrega": "Entregado"|"Pendiente"}. No agregues claves, comentarios ni Markdown. Importes en pesos argentinos como número decimal puro, sin signo ni separadores de miles. Para todo dato incierto devolvé null; concepto debe ser "" si no se entiende, categoria "Otros" si no está clara, es_facturado false si el audio no dice que es factura A/B/C o tiene CAE, y estado_entrega "Entregado" si no se menciona. Si se menciona deuda, cuenta corriente o que se pagará después, estado_pago es "Pendiente"; si se indica que ya se pagó, "Pagado"; de lo contrario null. cuenta_pago solo si se menciona explícitamente y estado_pago es Pagado. Interpretá importes dichos en palabras y fechas relativas respecto de hoy (${today()}), pero si la fecha no se menciona y no puede determinarse, fecha null. Proveedores guardados (si el audio coincide con alguno, devolvé exactamente el nombre y CUIT de la lista para evitar duplicados): ${JSON.stringify(supplierDirectory)}.` },
              { inline_data: { mime_type: blob.type || "audio/webm", data: await readFileAsBase64(blob) } },
            ],
          }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: EXPENSE_RESPONSE_SCHEMA,
            temperature: 0,
          },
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
      addReviewCard(extractedReview(receipt, suppliers, "audio"));
      setActiveTab("tickets");
      say("Listo. Revisá los datos del gasto antes de guardarlo.");
      setAudioNotice("");
    } catch (error) {
      const errorMessage = `No pude interpretar el audio. ${error.message || "Probá de nuevo o cargá el gasto a mano."}`;
      say(errorMessage, true);
      setAudioNotice(errorMessage);
    } finally {
      setAudioProcessing(false);
    }
  }

  async function startAudioRecording() {
    if (audioStarting || audioRecording || audioStopPending.current || audioProcessing || reading) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      const errorMessage = "Este navegador no permite grabar audio. Probá desde un navegador compatible con HTTPS.";
      say(errorMessage, true);
      setAudioNotice(errorMessage);
      return;
    }

    setAudioNotice("");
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
        setAudioNotice("Ocurrió un error al grabar el audio.");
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
          setAudioNotice("La grabación quedó vacía. Intentá nuevamente.");
          return;
        }
        await processAudio(blob);
      };
      recorder.start(250);
      setAudioStarting(false);
      setAudioRecording(true);
      if (!audioHoldActive.current) {
        audioStopPending.current = true;
        recorder.stop();
        return;
      }
      say("Grabando… Soltá para enviar.");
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
      setAudioNotice(message);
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

  function startAudioHold(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    audioHoldActive.current = true;
    if (event.pointerId !== undefined) event.currentTarget.setPointerCapture(event.pointerId);
    startAudioRecording();
  }

  function endAudioHold(event) {
    event.preventDefault();
    audioHoldActive.current = false;
    stopAudioRecording();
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
    const name = receipt.name || receipt.supplierName || "";
    const matchedRule = findRule(merchantRules, name);
    const suggested = categories.includes(receipt.cat) || EXTRACTION_CATEGORIES.includes(receipt.cat)
      ? receipt.cat
      : FALLBACK;
    const category = matchedRule?.cat || suggested;
    const buyerCuit = String(receipt.buyerCuit || "").trim();
    const buyerKey = cuitDigits(buyerCuit);
    setReviews(current => [...current, {
      id: makeId(),
      name,
      date: receipt.date ?? (receipt.source === "manual" ? today() : ""),
      concept: receipt.concept || "",
      total: receipt.total ?? "",
      cat: category,
      initialCat: category,
      catTouched: false,
      source: receipt.source || "ticket",
      supplierId: receipt.supplierId || "",
      supplierName: receipt.supplierName || name,
      supplierCuit: receipt.supplierCuit || "",
      isInvoiced: receipt.isInvoiced ?? false,
      invoiceNumber: receipt.invoiceNumber || "",
      taxAmount: receipt.taxAmount ?? "",
      paymentStatus: receipt.paymentStatus || "",
      paymentAccount: receipt.paymentAccount || "",
      deliveryStatus: receipt.deliveryStatus || "Entregado",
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
      const supplierDirectory = suppliers.map(supplier => ({
        id: supplier.id,
        nombre: supplier.name,
        cuit: supplier.cuit || null,
      }));
      const parts = [];
      for (let index = 0; index < batch.length; index += 1) {
        parts.push({ text: `Imagen ${index + 1}:` });
        parts.push({ inline_data: { mime_type: "image/jpeg", data: await readFileAsBase64(batch[index].blob) } });
      }
      parts.push({
        text: `Sos un lector de comprobantes de gastos de Argentina. Te paso ${batch.length} imagen(es), cada una corresponde a un comprobante distinto. Devolvé SOLO un array JSON válido de exactamente ${batch.length} objetos, uno por imagen y en el mismo orden. Cada objeto debe contener exactamente estas claves y tipos: {"proveedor": string|null, "cuit_proveedor": string|null, "fecha": "YYYY-MM-DD"|null, "concepto": string, "categoria": "Insumos"|"Mecanizado"|"Herramientas"|"Servicios"|"Combustible"|"Ferretería"|"Otros", "monto_total": number|null, "es_facturado": boolean, "nro_factura_cae": string|null, "iva_monto": number|null, "estado_pago": "Pagado"|"Pendiente"|null, "cuenta_pago": "Efectivo"|"Banco"|"Mercado Pago"|"Tarjeta"|"Cheque"|null, "estado_entrega": "Entregado"|"Pendiente"}. No agregues claves, comentarios ni Markdown. Interpretá números argentinos (punto para miles, coma para decimales) y devolvé montos como número decimal puro, sin signo ni separadores de miles. No inventes: dato incierto -> null; concepto -> "" si no se entiende; categoria -> "Otros" si no está clara; es_facturado -> true solo si se ve que es factura A/B/C o hay CAE, false si es remito/ticket interno o no se confirma; estado_entrega -> "Entregado" si no se especifica. Si menciona deuda, cuenta corriente o pago futuro, estado_pago "Pendiente"; si muestra o dice que ya pagó, "Pagado"; si no es claro, null. cuenta_pago solo si figura explícitamente y estado_pago es Pagado. El total debe ser el total final del comprobante; iva_monto solo si se discrimina explícitamente, nro_factura_cae solo si se lee claramente. El CUIT solicitado es el del proveedor/emisor, nunca el del comprador. Proveedores ya guardados (si coincide, copiá exactamente el nombre y CUIT de esta lista para evitar duplicados): ${JSON.stringify(supplierDirectory)}.`,
      });
      const response = await fetch("/api/gemini", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "ARRAY",
              items: EXPENSE_RESPONSE_SCHEMA,
            },
            temperature: 0,
          },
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
        addReviewCard(extractedReview(result, suppliers, "ticket", file.url));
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
    const nextSuppliers = [...suppliers];
    let nextCashMovements = [...cashMovements];
    const savedIds = [];
    const learnedRules = [];
    const learnedBuyerNames = {};
    let duplicateCount = 0;
    let invalidCount = 0;
    let latestMonth = "";

    try {
      for (const card of cardsToSave) {
        const total = Number.parseFloat(card.total);
        const supplierName = String(card.supplierName || card.name || "").trim();
        const supplierCuit = cuitDigits(card.supplierCuit);
        const selectedSupplier = nextSuppliers.find(supplier => supplier.id === card.supplierId);
        const matchedSupplier = selectedSupplier || findSupplierMatch(nextSuppliers, supplierName, supplierCuit);
        const supplier = matchedSupplier || {
          id: makeId(),
          name: supplierName,
          cuit: supplierCuit ? formatCuit(supplierCuit) : "",
          updatedAt: new Date().toISOString(),
        };
        const name = supplier.name;
        const buyerKey = cuitDigits(card.buyerCuit);
        const buyerName = learnedBuyerNames[buyerKey] || String(card.buyerName || "").trim() || buyerNames[buyerKey] || "";
        if (!(total > 0) || !card.date) {
          updateReview(card.id, { warning: "Completá una fecha y un monto total válido.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (!supplierName || (!matchedSupplier && !supplier.name)) {
          updateReview(card.id, { warning: "Seleccioná un proveedor o creá uno nuevo.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (supplierCuit && !isValidCuit(supplierCuit)) {
          updateReview(card.id, { warning: "El CUIT del proveedor no es válido. Corregilo o dejalo vacío.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (matchedSupplier && supplierCuit && cuitDigits(matchedSupplier.cuit) &&
            supplierCuit !== cuitDigits(matchedSupplier.cuit)) {
          updateReview(card.id, { warning: "El CUIT no coincide con el proveedor seleccionado. Revisá el proveedor o el CUIT.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (!PAYMENT_STATUSES.includes(card.paymentStatus)) {
          updateReview(card.id, { warning: "Indicá si el gasto está pagado o pendiente.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        if (card.paymentStatus === "Pagado" && !PAYMENT_ACCOUNTS.includes(card.paymentAccount)) {
          updateReview(card.id, { warning: "Seleccioná la cuenta de pago utilizada.", duplicate: false });
          invalidCount += 1;
          continue;
        }
        const taxAmount = card.taxAmount === "" ? null : Number.parseFloat(card.taxAmount);
        if (taxAmount !== null && (!Number.isFinite(taxAmount) || taxAmount < 0)) {
          updateReview(card.id, { warning: "El monto de IVA debe ser un número igual o mayor que cero.", duplicate: false });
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
          normalize(item.name) === normalize(name) &&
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

        if (!matchedSupplier) nextSuppliers.push(supplier);
        else if (!supplier.cuit && supplierCuit) {
          supplier.cuit = formatCuit(supplierCuit);
          supplier.updatedAt = new Date().toISOString();
        }
        const expense = {
          id,
          name,
          date: card.date,
          total,
          cat: card.cat,
          concept: String(card.concept || "").trim(),
          supplierId: supplier.id,
          isInvoiced: Boolean(card.isInvoiced),
          invoiceNumber: String(card.invoiceNumber || "").trim(),
          taxAmount,
          paymentStatus: card.paymentStatus,
          paymentAccount: card.paymentStatus === "Pagado" ? card.paymentAccount : "",
          paidAt: card.paymentStatus === "Pagado" ? today() : "",
          deliveryStatus: DELIVERY_STATUSES.includes(card.deliveryStatus) ? card.deliveryStatus : "Entregado",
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
        };
        nextItems.push(expense);
        if (expense.paymentStatus === "Pagado") {
          nextCashMovements = upsertExpenseMovement(
            nextCashMovements,
            expense,
            expense.updatedAt,
            deletedCashMovementIds,
          );
        }
        if (buyerKey) learnedBuyerNames[buyerKey] = buyerName;
        if (card.catTouched && card.cat !== card.initialCat) learnedRules.push({ name, cat: card.cat });
        savedIds.push(card.id);
        latestMonth = card.date.slice(0, 7);
      }

      if (savedIds.length) {
        setItems(nextItems);
        setSuppliers(nextSuppliers);
        setCashMovements(nextCashMovements);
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
    const relatedMovements = cashMovements.filter(movement => movement.expenseId === id);
    if (!window.confirm(relatedMovements.length
      ? "¿Borrar este gasto y su egreso asociado del flujo de caja?"
      : "¿Borrar este gasto?",
    )) return;
    setItems(current => current.filter(item => item.id !== id));
    setDeletedItemIds(current => current.includes(id) ? current : [...current, id]);
    if (relatedMovements.length) {
      const movementIds = new Set(relatedMovements.map(movement => movement.id));
      setCashMovements(current => current.filter(movement => !movementIds.has(movement.id)));
      setDeletedCashMovementIds(current => [...new Set([...current, ...movementIds])]);
    }
  }

  function requestExpensePayment(expense) {
    setPayingExpense(expense);
    setPayingAccount("");
  }

  function markExpenseAsPaid(event) {
    event.preventDefault();
    if (!payingExpense || !PAYMENT_ACCOUNTS.includes(payingAccount)) {
      say("Seleccioná la cuenta desde la que se realizó el pago.", true);
      return;
    }
    const updatedAt = new Date().toISOString();
    const matchedSupplier = suppliers.find(supplier =>
      payingExpense.supplierId
        ? supplier.id === payingExpense.supplierId
        : normalize(supplier.name) === normalize(payingExpense.name),
    );
    const paidExpense = {
      ...payingExpense,
      supplierId: payingExpense.supplierId || matchedSupplier?.id || null,
      paymentStatus: "Pagado",
      paymentAccount: payingAccount,
      paidAt: today(),
      updatedAt,
    };
    setItems(current => current.map(item => item.id === paidExpense.id ? paidExpense : item));
    setCashMovements(current => upsertExpenseMovement(current, paidExpense, updatedAt, deletedCashMovementIds));
    setPayingExpense(null);
    setPayingAccount("");
    say(`Gasto pagado. Se registró el egreso en ${payingAccount}.`);
  }

  function saveClientRecord(client) {
    const updatedClient = { ...client, updatedAt: new Date().toISOString() };
    setClients(current => {
      const exists = current.some(entry => entry.id === updatedClient.id);
      return exists
        ? current.map(entry => entry.id === updatedClient.id ? updatedClient : entry)
        : [...current, updatedClient];
    });
    say(`Cliente ${client.name} guardado.`);
  }

  function saveCashIncome(movement) {
    setCashMovements(current => [...current, movement]);
    say(`Ingreso de ${money(movement.amount)} registrado en ${movement.account}.`);
  }

  function openEdit(item) {
    setEditing(item);
    setEditValues({
      name: item.name,
      date: item.date,
      total: String(item.total),
      cat: item.cat,
      concept: item.concept || "",
      isInvoiced: Boolean(item.isInvoiced || (item.invoiceType && item.invoiceType !== "No identificada")),
      invoiceNumber: item.invoiceNumber || "",
      taxAmount: item.taxAmount == null ? "" : String(item.taxAmount),
      paymentStatus: item.paymentStatus || "",
      paymentAccount: item.paymentAccount || "",
      deliveryStatus: item.deliveryStatus || "Entregado",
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
    if (!PAYMENT_STATUSES.includes(editValues.paymentStatus)) {
      say("Indicá si el gasto está pagado o pendiente.", true);
      return;
    }
    if (editValues.paymentStatus === "Pagado" && !PAYMENT_ACCOUNTS.includes(editValues.paymentAccount)) {
      say("Seleccioná la cuenta de pago utilizada.", true);
      return;
    }
    const taxAmount = editValues.taxAmount === "" ? null : Number.parseFloat(editValues.taxAmount);
    if (taxAmount !== null && (!Number.isFinite(taxAmount) || taxAmount < 0)) {
      say("El monto de IVA debe ser un número igual o mayor que cero.", true);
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
    const updatedAt = new Date().toISOString();
    const updatedExpense = {
      ...editing,
      name,
      date: editValues.date,
      total,
      cat: editValues.cat,
      concept: String(editValues.concept || "").trim(),
      isInvoiced: Boolean(editValues.isInvoiced),
      invoiceNumber: String(editValues.invoiceNumber || "").trim(),
      taxAmount,
      paymentStatus: editValues.paymentStatus,
      paymentAccount: editValues.paymentStatus === "Pagado" ? editValues.paymentAccount : "",
      paidAt: editValues.paymentStatus === "Pagado"
        ? editing.paymentStatus === "Pagado" ? editing.paidAt || editing.date : today()
        : "",
      deliveryStatus: DELIVERY_STATUSES.includes(editValues.deliveryStatus) ? editValues.deliveryStatus : "Entregado",
      updatedAt,
      ...(buyerKey ? { buyerCuit: formatCuit(buyerKey), buyerName } : { buyerCuit: "", buyerName: "" }),
    };
    setItems(current => current.map(item => item.id === editing.id ? updatedExpense : item));
    setCashMovements(current => upsertExpenseMovement(current, updatedExpense, updatedAt, deletedCashMovementIds));
    const existingMovement = cashMovements.find(movement => movement.expenseId === editing.id);
    if (editValues.paymentStatus !== "Pagado" && existingMovement) {
      setDeletedCashMovementIds(current => current.includes(existingMovement.id)
        ? current
        : [...current, existingMovement.id],
      );
    }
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
        version: 5,
        exportado: new Date().toISOString(),
        categorias: categories,
        gastos: items,
        gastosEliminados: deletedItemIds,
        presupuestos: budgets,
        reglasComercio: merchantRules,
        compradoresCuit: buyerNames,
        proveedores: suppliers,
        clientes: clients,
        movimientosCaja: cashMovements,
        movimientosCajaEliminados: deletedCashMovementIds,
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
      const nextSuppliers = [...suppliers];
      const supplierIdMap = new Map();
      (Array.isArray(data.proveedores) ? data.proveedores : []).forEach(supplier => {
        if (!supplier || typeof supplier.name !== "string" || !supplier.name.trim()) return;
        const cuit = cuitDigits(supplier.cuit);
        if (cuit && !isValidCuit(cuit)) return;
        const existing = findSupplierMatch(nextSuppliers, supplier.name, cuit);
        if (existing) {
          if (supplier.id) supplierIdMap.set(String(supplier.id), existing.id);
          if (!existing.cuit && cuit) existing.cuit = formatCuit(cuit);
          return;
        }
        const id = typeof supplier.id === "string" && supplier.id ? supplier.id : makeId();
        const imported = {
          id,
          name: supplier.name.trim(),
          cuit: cuit ? formatCuit(cuit) : "",
          updatedAt: typeof supplier.updatedAt === "string" ? supplier.updatedAt : new Date().toISOString(),
        };
        nextSuppliers.push(imported);
        if (supplier.id) supplierIdMap.set(String(supplier.id), id);
      });
      const nextClients = [...clients];
      const clientIdMap = new Map();
      (Array.isArray(data.clientes) ? data.clientes : []).forEach(client => {
        if (!client || typeof client.name !== "string" || !client.name.trim()) return;
        const cuit = cuitDigits(client.cuit);
        if (cuit && !isValidCuit(cuit)) return;
        const existing = nextClients.find(entry =>
          (cuit && cuitDigits(entry.cuit) === cuit) ||
          normalize(entry.name) === normalize(client.name),
        );
        if (existing) {
          if (client.id) clientIdMap.set(String(client.id), existing.id);
          return;
        }
        const id = typeof client.id === "string" && client.id ? client.id : makeId();
        nextClients.push({
          ...client,
          id,
          name: client.name.trim(),
          cuit: cuit ? formatCuit(cuit) : "",
          updatedAt: typeof client.updatedAt === "string" ? client.updatedAt : new Date().toISOString(),
        });
        if (client.id) clientIdMap.set(String(client.id), id);
      });
      const knownMovementIds = new Set(cashMovements.map(movement => movement.id));
      const importedCashMovements = (Array.isArray(data.movimientosCaja) ? data.movimientosCaja : [])
        .filter(movement =>
          movement &&
          typeof movement.date === "string" &&
          ["Ingreso", "Egreso"].includes(movement.type) &&
          Number(movement.amount) > 0 &&
          PAYMENT_ACCOUNTS.includes(movement.account),
        )
        .filter(movement => !movement.id || !knownMovementIds.has(String(movement.id)))
        .map(movement => ({
          ...movement,
          id: typeof movement.id === "string" && movement.id ? movement.id : makeId(),
          amount: Number(movement.amount),
          clientId: movement.clientId
            ? clientIdMap.get(String(movement.clientId)) || String(movement.clientId)
            : null,
          supplierId: movement.supplierId
            ? supplierIdMap.get(String(movement.supplierId)) || String(movement.supplierId)
            : null,
          expenseId: movement.expenseId ? String(movement.expenseId) : null,
        }));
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
          ...(item.concept !== undefined ? { concept: String(item.concept || "") } : {}),
          ...(item.supplierId ? { supplierId: supplierIdMap.get(String(item.supplierId)) || String(item.supplierId) } : {}),
          ...(typeof item.isInvoiced === "boolean" ? { isInvoiced: item.isInvoiced } : {}),
          ...(item.invoiceNumber ? { invoiceNumber: String(item.invoiceNumber) } : {}),
          ...(item.taxAmount !== undefined && item.taxAmount !== null && Number.isFinite(Number(item.taxAmount))
            ? { taxAmount: Number(item.taxAmount) }
            : {}),
          ...(PAYMENT_STATUSES.includes(item.paymentStatus) ? { paymentStatus: item.paymentStatus } : {}),
          ...(PAYMENT_ACCOUNTS.includes(item.paymentAccount) ? { paymentAccount: item.paymentAccount } : {}),
          ...(item.paidAt ? { paidAt: String(item.paidAt) } : {}),
          ...(DELIVERY_STATUSES.includes(item.deliveryStatus) ? { deliveryStatus: item.deliveryStatus } : {}),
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
      setSuppliers(nextSuppliers);
      setClients(nextClients);
      if (importedCashMovements.length) {
        setCashMovements(current => [...current, ...importedCashMovements]);
      }
      const importedDeletedCashIds = Array.isArray(data.movimientosCajaEliminados)
        ? data.movimientosCajaEliminados.filter(id => typeof id === "string")
        : [];
      const restoredCashIds = new Set(importedCashMovements.map(movement => movement.id));
      setDeletedCashMovementIds(current => [...new Set([...current, ...importedDeletedCashIds])]
        .filter(id => !restoredCashIds.has(id)),
      );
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
  const paidByAccount = PAYMENT_ACCOUNTS.map(account => ({
    account,
    total: cashMovements
      .filter(movement =>
        movement.type === "Egreso" &&
        movement.account === account &&
        movement.date.slice(0, 7) === selectedMonth,
      )
      .reduce((sum, movement) => sum + movement.amount, 0),
  }));
  const supplierDebtById = new Map();
  items.filter(item => item.paymentStatus === "Pendiente").forEach(item => {
    const key = item.supplierId || item.name;
    const existing = supplierDebtById.get(key) || {
      id: key,
      name: suppliers.find(supplier => supplier.id === item.supplierId)?.name || item.name || "Proveedor sin identificar",
      total: 0,
      count: 0,
    };
    existing.total += item.total;
    existing.count += 1;
    supplierDebtById.set(key, existing);
  });
  const supplierDebts = [...supplierDebtById.values()].sort((left, right) => right.total - left.total);
  const totalSupplierDebt = supplierDebts.reduce((sum, supplier) => sum + supplier.total, 0);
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
        (filterCategory === "*" || (item.cat || FALLBACK) === filterCategory) &&
        (!dateFrom || item.date >= dateFrom) &&
        (!dateTo || item.date <= dateTo),
      )
      .sort((left, right) => right.date.localeCompare(left.date));
  }, [items, search, filterCategory, dateFrom, dateTo]);
  const filterCategories = [...new Set([
    ...categories,
    ...items
      .map(item => item.cat)
      .filter(category => typeof category === "string" && category.trim()),
  ])];
  const filteredTotal = filteredItems.reduce((sum, item) => sum + item.total, 0);
  const categoriesByTotal = {};
  monthlyItems.forEach(item => {
    const category = item.cat || FALLBACK;
    categoriesByTotal[category] = (categoriesByTotal[category] || 0) + item.total;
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
          <p>Estamos verificando el acceso seguro a Pumpster.</p>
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
          <h1>Ingresá a Pumpster.</h1>
          <p>Usá una cuenta Google autorizada para consultar y sincronizar los comprobantes.</p>
          {authError && <p className="auth-error" role="alert">{authError}</p>}
          <a className="primary-button auth-button" href="/api/auth?mode=start">Continuar con Google</a>
          <nav className="auth-legal-links" aria-label="Información legal">
            <a href="/privacy">Privacidad</a>
            <a href="/conditions">Condiciones de uso</a>
          </nav>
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
          <h1>Pumpster</h1>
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

      <nav className="section-nav" aria-label="Módulos">
        {[
          ["dashboard", "Balance"],
          ["history", "Gastos"],
          ["suppliers", "Proveedores"],
          ["clients", "Clientes"],
          ["cashflow", "Flujo de Caja"],
        ].map(([tab, label]) => {
          const selected = activeTab === tab || (tab === "history" && activeTab === "tickets");
          return (
            <button
              type="button"
              key={tab}
              className={selected ? "section-nav-button active" : "section-nav-button"}
              aria-current={selected ? "page" : undefined}
              onClick={() => navigateToTab(tab)}
            >{label}</button>
          );
        })}
      </nav>

      {settingsOpen && (
        <div className="settings-backdrop" onMouseDown={event => {
          if (event.target === event.currentTarget) setSettingsOpen(false);
        }}>
          <section className="card settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="settings-heading">
              <h2 id="settings-title">Ajustes</h2>
              <button
                type="button"
                className="icon-button settings-close"
                aria-label="Cerrar ajustes"
                onClick={() => setSettingsOpen(false)}
              >×</button>
            </div>
            <div className="settings-tabs" role="tablist" aria-label="Secciones de ajustes">
              {[
                ["budgets", "Presupuestos"],
                ["categories", "Categorías"],
                ["rules", "Reglas"],
                ["model", "Modelo de IA"],
                ["backups", "Copias"],
              ].map(([tab, label]) => (
                <button
                  type="button"
                  key={tab}
                  id={`settings-tab-${tab}`}
                  className={`settings-tab${settingsTab === tab ? " active" : ""}`}
                  role="tab"
                  aria-selected={settingsTab === tab}
                  aria-controls={`settings-panel-${tab}`}
                  onClick={() => setSettingsTab(tab)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              className="settings-panel"
              id={`settings-panel-${settingsTab}`}
              role="tabpanel"
              aria-labelledby={`settings-tab-${settingsTab}`}
              key={settingsTab}
            >
              {settingsTab === "budgets" && (
                <>
                  <p className="settings-description">
                    Definí un límite mensual por categoría. Dejalo vacío o en cero para quitarlo.
                  </p>
                  <div className="settings-budget-list">
                    {categories.map(category => (
                      <div className="settings-budget-row" key={category}>
                        <label htmlFor={`budget-${category}`}>{category}</label>
                        <input
                          id={`budget-${category}`}
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          placeholder="Sin límite"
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
                  </div>
                  <button type="button" className="settings-save" onClick={() => say("Presupuestos guardados.")}>
                    Guardar presupuestos
                  </button>
                </>
              )}

              {settingsTab === "categories" && (
                <div className="settings-content-section">
                  <p className="settings-description">
                    Personalizá las categorías que usás para organizar tus gastos.
                  </p>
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
                  <form className="catrow settings-add-row" onSubmit={addCategory}>
                    <input
                      aria-label="Nueva categoría"
                      placeholder="Nueva categoría"
                      autoComplete="off"
                      value={newCategory}
                      onChange={event => setNewCategory(event.target.value)}
                    />
                    <button type="submit">Agregar categoría</button>
                  </form>
                  <p className="empty">La IA clasifica usando estas categorías. “Otros” no se puede borrar.</p>
                </div>
              )}

              {settingsTab === "rules" && (
                <div className="settings-content-section">
                  <p className="settings-description">
                    Definí categorías automáticas para comercios y revisá los compradores reconocidos.
                  </p>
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
                      <button
                        className="x"
                        aria-label={`Borrar regla de ${rule.name}`}
                        title="Borrar regla"
                        onClick={() => {
                          setMerchantRules(current => current.filter((_, ruleIndex) => ruleIndex !== index));
                          setRuleDrafts({});
                        }}
                      >✕</button>
                    </div>
                  ))}
                  {!merchantRules.length && <div className="empty">No hay reglas guardadas.</div>}
                  <p className="empty">Al cambiar manualmente la categoría de un gasto, se recuerda para próximos tickets.</p>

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
                    <p className="empty">Los CUIT de compradores se guardan acá al confirmar un comprobante.</p>
                  )}
                  <p className="empty">Estas asociaciones también se incluyen en las copias de seguridad.</p>
                </div>
              )}

              {settingsTab === "model" && (
                <div className="settings-content-section">
                  <p className="settings-description">
                    Configurá el modelo de IA que procesa tickets y gastos por voz.
                  </p>
                  <label htmlFor="s-model">Modelo de Gemini</label>
                  <input
                    id="s-model"
                    autoComplete="off"
                    value={modelDraft}
                    onChange={event => setModelDraft(event.target.value)}
                  />
                  <p className="empty">
                    La clave de Gemini se configura en el servidor y no se guarda en este dispositivo.
                  </p>
                  <button
                    type="button"
                    className="settings-save"
                    onClick={() => {
                      const value = modelDraft.trim() || MODEL_DEFAULT;
                      setModel(value);
                      setModelDraft(value);
                      say("Modelo guardado.");
                    }}
                  >
                    Guardar modelo
                  </button>
                </div>
              )}

              {settingsTab === "backups" && (
                <div className="settings-content-section">
                  <p className="settings-description">
                    Exportá tus datos para guardarlos o importá una copia anterior.
                  </p>
                  <div className="settings-backup-actions">
                    <button type="button" className="sec" onClick={exportBackup}>Exportar copia</button>
                    <button type="button" className="sec" onClick={() => backupInput.current?.click()}>
                      Importar copia
                    </button>
                  </div>
                  <input
                    ref={backupInput}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={importBackup}
                  />
                </div>
              )}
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
          <button className="primary-button" disabled={reading} onClick={() => directCameraInput.current?.click()}>📷 Sacar foto</button>
          <button className="sec" onClick={() => galleryInput.current?.click()}>▧ Galería</button>
          <button className="sec" onClick={() => { addReviewCard({ source: "manual" }); say(""); }}>＋ Carga manual</button>
        </div>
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
                    <label htmlFor={`review-supplier-${card.id}`}>Proveedor</label>
                    <select
                      id={`review-supplier-${card.id}`}
                      value={card.supplierId}
                      onChange={event => {
                        const supplierId = event.target.value;
                        const supplier = suppliers.find(entry => entry.id === supplierId);
                        const supplierName = supplier?.name ||
                          (supplierId === NEW_SUPPLIER && card.supplierId === NEW_SUPPLIER ? card.supplierName : "");
                        const supplierCuit = supplier?.cuit ||
                          (supplierId === NEW_SUPPLIER && card.supplierId === NEW_SUPPLIER ? card.supplierCuit : "");
                        const rule = findRule(merchantRules, supplierName);
                        updateReview(card.id, {
                          supplierId,
                          supplierName,
                          supplierCuit,
                          name: supplierName,
                          ...(rule && !card.catTouched ? { cat: rule.cat, initialCat: rule.cat } : {}),
                          duplicate: false,
                          warning: "",
                        });
                      }}
                    >
                      <option value="">Seleccionar proveedor…</option>
                      <option value={NEW_SUPPLIER}>＋ Crear proveedor nuevo</option>
                      {suppliers.map(supplier => (
                        <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                      ))}
                    </select>
                    {card.supplierId === NEW_SUPPLIER && (
                      <div className="grid review-supplier-fields">
                        <div>
                          <label htmlFor={`review-supplier-name-${card.id}`}>Nombre</label>
                          <input
                            id={`review-supplier-name-${card.id}`}
                            value={card.supplierName}
                            placeholder="Nombre del proveedor"
                            onChange={event => {
                              const supplierName = event.target.value;
                              const rule = findRule(merchantRules, supplierName);
                              updateReview(card.id, {
                                supplierName,
                                name: supplierName,
                                ...(rule && !card.catTouched ? { cat: rule.cat, initialCat: rule.cat } : {}),
                                warning: "",
                              });
                            }}
                          />
                        </div>
                        <div>
                          <label htmlFor={`review-supplier-cuit-${card.id}`}>CUIT (opcional)</label>
                          <input
                            id={`review-supplier-cuit-${card.id}`}
                            inputMode="numeric"
                            value={card.supplierCuit}
                            placeholder="30-12345678-9"
                            onChange={event => updateReview(card.id, {
                              supplierCuit: event.target.value,
                              warning: "",
                            })}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  <div>
                    <label htmlFor={`review-date-${card.id}`}>Fecha</label>
                    <input id={`review-date-${card.id}`} type="date" value={card.date} onChange={event => updateReview(card.id, { date: event.target.value, duplicate: false, warning: "" })} />
                  </div>
                  <div>
                    <label htmlFor={`review-total-${card.id}`}>Monto total</label>
                    <input id={`review-total-${card.id}`} type="number" step="0.01" min="0" inputMode="decimal" value={card.total} onChange={event => updateReview(card.id, { total: event.target.value, duplicate: false, warning: "" })} />
                  </div>
                  <div className="full">
                    <label htmlFor={`review-concept-${card.id}`}>Concepto</label>
                    <input
                      id={`review-concept-${card.id}`}
                      value={card.concept}
                      placeholder="Descripción del gasto"
                      onChange={event => updateReview(card.id, { concept: event.target.value })}
                    />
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
                  <div className="full review-financial-fields">
                    <fieldset className="review-fieldset">
                      <legend>Estado de pago</legend>
                      <div className="payment-choice-group">
                        {PAYMENT_STATUSES.map(status => (
                          <button
                            type="button"
                            key={status}
                            aria-pressed={card.paymentStatus === status}
                            className={card.paymentStatus === status ? "payment-choice selected" : "payment-choice"}
                            onClick={() => updateReview(card.id, {
                              paymentStatus: status,
                              paymentAccount: status === "Pagado" ? card.paymentAccount : "",
                              warning: "",
                            })}
                          >{status}</button>
                        ))}
                      </div>
                    </fieldset>
                    {card.paymentStatus === "Pagado" && (
                      <div>
                        <label htmlFor={`review-account-${card.id}`}>Cuenta de pago</label>
                        <select
                          id={`review-account-${card.id}`}
                          value={card.paymentAccount}
                          onChange={event => updateReview(card.id, { paymentAccount: event.target.value, warning: "" })}
                        >
                          <option value="">Seleccionar cuenta…</option>
                          {PAYMENT_ACCOUNTS.map(account => <option key={account} value={account}>{account}</option>)}
                        </select>
                      </div>
                    )}
                    <fieldset className="review-fieldset">
                      <legend>Facturado</legend>
                      <div className="payment-choice-group">
                        {[true, false].map(value => (
                          <button
                            type="button"
                            key={String(value)}
                            aria-pressed={card.isInvoiced === value}
                            className={card.isInvoiced === value ? "payment-choice selected" : "payment-choice"}
                            onClick={() => updateReview(card.id, { isInvoiced: value })}
                          >{value ? "Sí" : "No"}</button>
                        ))}
                      </div>
                    </fieldset>
                    <div>
                      <label htmlFor={`review-invoice-${card.id}`}>N° Factura / CAE</label>
                      <input
                        id={`review-invoice-${card.id}`}
                        value={card.invoiceNumber}
                        onChange={event => updateReview(card.id, { invoiceNumber: event.target.value })}
                      />
                    </div>
                    <div>
                      <label htmlFor={`review-iva-${card.id}`}>IVA</label>
                      <input
                        id={`review-iva-${card.id}`}
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        value={card.taxAmount}
                        onChange={event => updateReview(card.id, { taxAmount: event.target.value, warning: "" })}
                      />
                    </div>
                    <div>
                      <label htmlFor={`review-delivery-${card.id}`}>Estado de entrega</label>
                      <select
                        id={`review-delivery-${card.id}`}
                        value={card.deliveryStatus}
                        onChange={event => updateReview(card.id, { deliveryStatus: event.target.value })}
                      >
                        {DELIVERY_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
                      </select>
                    </div>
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
                      : <>Comprobante facturado: <strong>{card.isInvoiced ? "Sí" : "No"}</strong></>}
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

      {activeTab === "suppliers" && (
        <SuppliersPage
          suppliers={suppliers}
          items={items}
          onMarkPaid={requestExpensePayment}
        />
      )}

      {activeTab === "dashboard" && (
        <Suspense fallback={<section className="executive-dashboard"><div className="executive-chart-empty">Cargando balance…</div></section>}>
          <ExecutiveDashboard
            movements={cashMovements}
            expenses={items}
            clients={clients}
            suppliers={suppliers}
          />
        </Suspense>
      )}

      {activeTab === "clients" && (
        <ClientPage clients={clients} onSave={saveClientRecord} />
      )}

      {activeTab === "cashflow" && (
        <CashFlowPage
          movements={cashMovements}
          clients={clients}
          suppliers={suppliers}
          onSaveIncome={saveCashIncome}
        />
      )}

      {activeTab === "history" && (
        <div className="expense-home">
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

          <section className="finance-overview" aria-label="Caja y deudas con proveedores">
            <article className="finance-card">
              <div className="finance-heading">
                <div>
                  <h3>Egresos pagados por cuenta</h3>
                  <p>Movimientos de caja de {selectedMonth}</p>
                </div>
                <strong>{money(paidByAccount.reduce((sum, entry) => sum + entry.total, 0))}</strong>
              </div>
              <div className="finance-list">
                {paidByAccount.map(entry => (
                  <div className="finance-row" key={entry.account}>
                    <span>{entry.account}</span>
                    <strong>{money(entry.total)}</strong>
                  </div>
                ))}
              </div>
            </article>
            <article className="finance-card">
              <div className="finance-heading">
                <div>
                  <h3>Deuda con proveedores</h3>
                  <p>Gastos registrados como pendientes</p>
                </div>
                <strong>{money(totalSupplierDebt)}</strong>
              </div>
              {supplierDebts.length ? (
                <div className="finance-list">
                  {supplierDebts.map(supplier => (
                    <div className="finance-row" key={supplier.id}>
                      <span>{supplier.name} · {supplier.count} pendiente(s)</span>
                      <strong>{money(supplier.total)}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="finance-empty">No hay deudas pendientes registradas.</p>
              )}
            </article>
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
                <div className="section-heading-title">
                  <span className="heading-icon"><Icon name="pie" size={20} /></span>
                  <div>
                    <h3>Por categoría</h3>
                    <p>Distribución de este mes</p>
                  </div>
                </div>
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
                <div className="section-heading-title">
                  <span className="heading-icon"><Icon name="receipt" size={20} /></span>
                  <div>
                  <h3>Movimientos</h3>
                  <p>{filteredItems.length} gasto(s) registrado(s)</p>
                  </div>
                </div>
                <button className="control-button" onClick={() => {
                  const quote = value => `"${String(value).replace(/"/g, '""')}"`;
                  const headers = [
                    "fecha",
                    "proveedor",
                    "cuit_proveedor",
                    "concepto",
                    "categoria",
                    "monto_total",
                    "es_facturado",
                    "nro_factura_cae",
                    "iva_monto",
                    "estado_pago",
                    "cuenta_pago",
                    "fecha_pago",
                    "estado_entrega",
                    "drive_link",
                  ];
                  const rows = filteredItems.map(item => {
                    const supplier = suppliers.find(entry => entry.id === item.supplierId);
                    return [
                      item.date,
                      supplier?.name || item.name,
                      supplier?.cuit || "",
                      item.concept || "",
                      item.cat,
                      item.total,
                      item.isInvoiced ? "Sí" : "No",
                      item.invoiceNumber || "",
                      item.taxAmount ?? "",
                      item.paymentStatus || "",
                      item.paymentAccount || "",
                      item.paidAt || "",
                      item.deliveryStatus || "",
                      item.receiptWebViewLink || "",
                    ].map(quote).join(",");
                  });
                  const csv = [headers.join(","), ...rows].join("\n");
                  download("gastos.csv", `\ufeff${csv}`, "text/csv;charset=utf-8");
                }}>
                  <Icon name="download" size={17} /> Exportar CSV
                </button>
              </div>
              <div className="movement-filters">
                <label className="search-field">
                  <Icon name="search" size={18} />
                  <input id="filter-name" placeholder="Buscar por proveedor..." autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} />
                </label>
                <label className="category-filter">
                  <Icon name="filter" size={17} />
                  <select id="filter-cat" aria-label="Filtrar por categoría" value={filterCategory} onChange={event => setFilterCategory(event.target.value)}>
                    <option value="*">Todas las categorías</option>
                    {filterCategories.map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>
                <label className="date-filter date-from">
                  <span><Icon name="calendar" size={13} /> Desde</span>
                  <input id="filter-from" aria-label="Desde" type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} />
                </label>
                <label className="date-filter date-to">
                  <span><Icon name="calendar" size={13} /> Hasta</span>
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
                  {filteredItems.map(item => (
                    <MovementRow
                      key={item.id}
                      item={item}
                      categories={categories}
                      palette={palette}
                      buyerNames={buyerNames}
                      suppliers={suppliers}
                      onEdit={openEdit}
                      onDelete={deleteItem}
                    />
                  ))}
                </div>
              ) : (
                <div className="empty-dashboard">No encontramos movimientos. Probá cambiar la búsqueda o los filtros.</div>
              )}
            </section>

            <aside className="dashboard-aside">
              <section className="dashboard-card budget-card">
                <div className="section-heading">
                  <div className="section-heading-title">
                    <span className="heading-icon"><Icon name="target" size={20} /></span>
                    <div>
                    <h3>Presupuestos</h3>
                    <p>Límites del mes</p>
                    </div>
                  </div>
                  <button className="text-button" onClick={() => setSettingsOpen(true)}>Gestionar</button>
                </div>
                {categories.filter(category => Number(budgets[category]) > 0).length ? (
                  <div className="budget-list">
                    {categories.filter(category => Number(budgets[category]) > 0).map((category, index) => {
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
                  <div className="section-heading-title">
                    <span className="heading-icon"><Icon name="chart" size={20} /></span>
                    <div>
                    <h3>Evolución mensual</h3>
                    <p>Últimos seis meses</p>
                    </div>
                  </div>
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
        </div>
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
            <h2 id="scanner-title">{scannerPrompt ? "Ticket listo" : "Escanear comprobante"}</h2>
            <button type="button" className="icon-button scanner-close" aria-label="Cerrar escáner" onClick={() => setScannerOpen(false)}>×</button>
          </div>
        {scannerPrompt ? (
          <>
            <p className="scanner-hint">
              {scannerProcessing
                ? "Enviando el ticket para analizar…"
                : message.error
                  ? "No se pudo analizar el ticket. Cerrá este aviso para ver el error y volver a intentarlo."
                  : "El ticket ya se envió para analizar. ¿Querés escanear otro?"}
            </p>
            <div className="scanner-actions">
              <button type="button" className="primary-button" disabled={scannerProcessing} onClick={() => {
                setScannerOpen(false);
                setScannerPrompt(false);
                directCameraInput.current?.click();
              }}>
                <span aria-hidden="true">▣</span> Sacar otro ticket
              </button>
              <button type="button" className="sec" disabled={scannerProcessing} onClick={() => {
                setScannerOpen(false);
                setScannerPrompt(false);
              }}>
                Listo
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="scanner-camera-stage">
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <path d="M5 10h5l2-3h8l2 3h5v15H5z" />
                <circle cx="16" cy="17" r="5" />
              </svg>
              <p>No se tomó ninguna foto. Podés elegir una imagen de la galería o cargar los datos a mano.</p>
            </div>
            <p className="scanner-hint">Elegí cómo querés registrar este ticket.</p>
            <div className="scanner-actions">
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
            </div>
          </>
        )}
        </div>
      </dialog>

      <nav className="bottom-nav" aria-label="Navegacion principal">
        <button
          type="button"
          className={activeTab === "history" ? "nav-button active" : "nav-button"}
          aria-label="Gastos"
          aria-current={activeTab === "history" ? "page" : undefined}
          onClick={() => navigateToTab("history")}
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
          onClick={() => directCameraInput.current?.click()}
        >
          <span className="nav-icon nav-icon-main" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 7h3l1.5-2h7L17 7h3v12H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /></svg>
          </span>
          <span>Escanear</span>
        </button>
        <button
          type="button"
          className="nav-button hold-to-talk"
          aria-label={audioRecording
            ? `Grabando ${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}. Soltá para enviar`
            : "Mantené presionado para hablar"}
          title="Mantené presionado para hablar; soltá para enviar"
          disabled={reading || audioProcessing}
          onPointerDown={startAudioHold}
          onPointerUp={endAudioHold}
          onPointerCancel={endAudioHold}
          onKeyDown={event => {
            if ((event.key === " " || event.key === "Enter") && !event.repeat) startAudioHold(event);
          }}
          onKeyUp={event => {
            if (event.key === " " || event.key === "Enter") endAudioHold(event);
          }}
        >
          <span className="nav-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" /></svg>
          </span>
          <span>{audioRecording
            ? `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`
            : audioStarting ? "Conectando" : audioProcessing ? "Enviando" : "Mantener"}</span>
        </button>
      </nav>

      <input ref={directCameraInput} type="file" accept="image/*" capture="environment" hidden onChange={async event => {
        if (event.target.files?.length) {
          setScannerPrompt(true);
          setScannerProcessing(true);
          setScannerOpen(true);
          setActiveTab("tickets");
          try {
            await addFiles(event.target.files, true);
          } finally {
            setScannerProcessing(false);
          }
        }
        event.target.value = "";
      }} />
      <input ref={scannerGalleryInput} type="file" accept="image/*" hidden onChange={async event => {
        if (event.target.files?.length) {
          setScannerPrompt(true);
          setScannerProcessing(true);
          setScannerOpen(true);
          setActiveTab("tickets");
          try {
            await addFiles(event.target.files, true);
          } finally {
            setScannerProcessing(false);
          }
        }
        event.target.value = "";
      }} />

      {audioNotice && (
        <div className="audio-notice" role="alert">
          <span>{audioNotice}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setAudioNotice("")}>×</button>
        </div>
      )}
      <dialog
        ref={paymentDialogRef}
        className="cash-payment-dialog"
        aria-labelledby="payment-dialog-title"
        onCancel={event => {
          event.preventDefault();
          setPayingExpense(null);
          setPayingAccount("");
        }}
      >
        <form onSubmit={markExpenseAsPaid}>
          <h2 id="payment-dialog-title">Registrar pago al proveedor</h2>
          <p>{payingExpense?.name || "Gasto pendiente"} · {payingExpense ? money(payingExpense.total) : ""}</p>
          <label htmlFor="paying-account">Cuenta de pago</label>
          <select
            id="paying-account"
            required
            value={payingAccount}
            onChange={event => setPayingAccount(event.target.value)}
          >
            <option value="">Elegir cuenta…</option>
            {PAYMENT_ACCOUNTS.map(account => <option key={account} value={account}>{account}</option>)}
          </select>
          <div className="row module-form-actions">
            <button type="submit" className="primary-button">Confirmar pago</button>
            <button type="button" className="sec" onClick={() => {
              setPayingExpense(null);
              setPayingAccount("");
            }}>Cancelar</button>
          </div>
        </form>
      </dialog>
      <dialog ref={dialogRef} onCancel={event => { event.preventDefault(); setEditing(null); }}>
        <form onSubmit={saveEdit}>
          <h2>Editar gasto</h2>
          {editValues && (
            <div className="grid">
              <div className="full">
                <label htmlFor="e-name">Proveedor</label>
                <input
                  id="e-name"
                  value={editValues.name}
                  readOnly={Boolean(editing?.supplierId)}
                  onChange={event => setEditValues(current => ({ ...current, name: event.target.value }))}
                />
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
                <label htmlFor="e-concept">Concepto</label>
                <input id="e-concept" value={editValues.concept} onChange={event => setEditValues(current => ({ ...current, concept: event.target.value }))} />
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
              <div>
                <label htmlFor="e-payment-status">Estado de pago</label>
                <select
                  id="e-payment-status"
                  value={editValues.paymentStatus}
                  onChange={event => setEditValues(current => ({
                    ...current,
                    paymentStatus: event.target.value,
                    paymentAccount: event.target.value === "Pagado" ? current.paymentAccount : "",
                  }))}
                >
                  <option value="">Seleccionar…</option>
                  {PAYMENT_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
                </select>
              </div>
              {editValues.paymentStatus === "Pagado" && (
                <div>
                  <label htmlFor="e-payment-account">Cuenta de pago</label>
                  <select
                    id="e-payment-account"
                    value={editValues.paymentAccount}
                    onChange={event => setEditValues(current => ({ ...current, paymentAccount: event.target.value }))}
                  >
                    <option value="">Seleccionar cuenta…</option>
                    {PAYMENT_ACCOUNTS.map(account => <option key={account} value={account}>{account}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="e-invoiced">Facturado</label>
                <select
                  id="e-invoiced"
                  value={String(editValues.isInvoiced)}
                  onChange={event => setEditValues(current => ({ ...current, isInvoiced: event.target.value === "true" }))}
                >
                  <option value="true">Sí</option>
                  <option value="false">No</option>
                </select>
              </div>
              <div>
                <label htmlFor="e-invoice-number">N° Factura / CAE</label>
                <input id="e-invoice-number" value={editValues.invoiceNumber} onChange={event => setEditValues(current => ({ ...current, invoiceNumber: event.target.value }))} />
              </div>
              <div>
                <label htmlFor="e-iva">IVA</label>
                <input id="e-iva" type="number" step="0.01" min="0" value={editValues.taxAmount} onChange={event => setEditValues(current => ({ ...current, taxAmount: event.target.value }))} />
              </div>
              <div>
                <label htmlFor="e-delivery">Estado de entrega</label>
                <select
                  id="e-delivery"
                  value={editValues.deliveryStatus}
                  onChange={event => setEditValues(current => ({ ...current, deliveryStatus: event.target.value }))}
                >
                  {DELIVERY_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
                </select>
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
