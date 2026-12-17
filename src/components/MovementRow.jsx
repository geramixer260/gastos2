import { useEffect, useRef, useState } from "react";
import {
  cuitDigits,
  dateTime,
  formatCuit,
  formatInvoiceType,
  money,
  normalize,
  shortDate,
} from "../lib/format";
import Icon from "./Icon";

function iconForCategory(category) {
  const name = normalize(category);
  if (/supermercado|mercado|compras|grocer/.test(name)) return "groceries";
  if (/comida|gastronom|restaurante|cafe|caf[eé]/.test(name)) return "food";
  if (/transporte|combustible|nafta|auto|veh[ií]culo/.test(name)) return /combustible|nafta/.test(name) ? "utility" : "car";
  if (/farmacia|salud|m[eé]dic/.test(name)) return "medical";
  if (/hogar|casa|alquiler/.test(name)) return "home";
  if (/ropa|indumentaria/.test(name)) return "bag";
  if (/servicio|luz|gas|internet/.test(name)) return "utility";
  if (/ocio|entretenimiento|cine/.test(name)) return "ticket";
  return "receipt";
}

export default function MovementRow({
  item,
  categories,
  palette,
  buyerNames,
  onEdit,
  onDelete,
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const dialogRef = useRef(null);
  const categoryIndex = Math.max(0, categories.indexOf(item.cat));
  const color = palette[categoryIndex % palette.length];
  const sourceLabel = item.source === "audio"
    ? "Audio sin comprobante"
    : item.source === "manual"
      ? "Carga manual"
      : item.invoiceType
        ? formatInvoiceType(item.invoiceType)
        : "Comprobante";
  const buyerName = buyerNames[cuitDigits(item.buyerCuit)] || item.buyerName || "Sin nombre";

  useEffect(() => {
    if (detailsOpen && !dialogRef.current?.open) dialogRef.current?.showModal();
    if (!detailsOpen && dialogRef.current?.open) dialogRef.current.close();
  }, [detailsOpen]);

  return (
    <>
      <article className="movement-row">
        <button
          type="button"
          className="movement-summary"
          aria-label={`Ver detalles de ${item.name}`}
          aria-haspopup="dialog"
          onClick={() => setDetailsOpen(true)}
        >
          <span className="movement-category" style={{ color, background: `${color}1c` }}>
            <Icon name={iconForCategory(item.cat)} size={19} />
          </span>
          <span className="movement-description">
            <strong>{item.name}</strong>
            <span>{item.cat} · {shortDate(item.date)}</span>
          </span>
          <span className="movement-amount">{money(item.total)}</span>
          <span className="movement-chevron" aria-hidden="true">⌕</span>
        </button>
        <div className="movement-actions">
          <button
            type="button"
            className="icon-button small"
            title="Editar gasto"
            aria-label={`Editar ${item.name}`}
            onClick={() => onEdit(item)}
          >✎</button>
          <button
            type="button"
            className="icon-button small danger"
            title="Borrar gasto"
            aria-label={`Borrar ${item.name}`}
            onClick={() => onDelete(item.id)}
          >×</button>
        </div>
      </article>

      <dialog
        ref={dialogRef}
        className="movement-dialog"
        aria-labelledby={`movement-dialog-title-${item.id}`}
        onClose={() => setDetailsOpen(false)}
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="movement-dialog-heading">
          <div className="movement-dialog-title">
            <span className="movement-category" style={{ color, background: `${color}1c` }}>
              <Icon name={iconForCategory(item.cat)} size={19} />
            </span>
            <div>
              <h2 id={`movement-dialog-title-${item.id}`}>{item.name || "Sin nombre"}</h2>
              <p>{item.cat} · {money(item.total)}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button movement-dialog-close"
            aria-label="Cerrar detalles"
            onClick={() => dialogRef.current?.close()}
          >×</button>
        </div>
        <div className="movement-dialog-grid">
          <Detail label="Comercio" value={item.name || "Sin nombre"} />
          <Detail label="Categoría" value={item.cat} />
          <Detail label="Total" value={money(item.total)} />
          <Detail label="Origen" value={sourceLabel} />
          <Detail label="Fecha del gasto" value={shortDate(item.date)} />
          <Detail label="Comprador" value={buyerName} />
          <Detail label="CUIT" value={item.buyerCuit ? formatCuit(item.buyerCuit) : "No registrado"} />
          <Detail label="Fecha de subida" value={item.uploadedAt ? dateTime(item.uploadedAt) : "No registrada"} />
          <Detail label="Subido por" value={item.uploadedByName || "No registrado"} />
          <div className="movement-detail-card movement-detail-receipt">
            <span>Comprobante</span>
            {item.receiptWebViewLink ? (
              <a
                className="receipt-drive-link"
                href={item.receiptWebViewLink}
                target="_blank"
                rel="noreferrer"
              >
                Abrir foto en Drive
              </a>
            ) : (
              <strong>No disponible</strong>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}

function Detail({ label, value }) {
  return (
    <div className="movement-detail-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
