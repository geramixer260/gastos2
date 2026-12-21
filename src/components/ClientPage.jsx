import { useMemo, useState } from "react";
import { formatCuit, isValidCuit, makeId, money, normalize } from "../lib/format";

const EMPTY_CLIENT = {
  name: "",
  cuit: "",
  contact: "",
  phone: "",
  email: "",
  locality: "",
  province: "",
  responsible: "",
  category: "",
  paymentForm: "",
  observations: "",
};

export default function ClientPage({ clients, onSave }) {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_CLIENT);
  const [error, setError] = useState("");
  const visibleClients = useMemo(() => {
    const query = normalize(search);
    return clients
      .filter(client => !query || [
        client.name,
        client.cuit,
        client.contact,
        client.phone,
        client.locality,
      ].some(value => normalize(value).includes(query)))
      .sort((left, right) => left.name.localeCompare(right.name, "es"));
  }, [clients, search]);

  function startCreate() {
    setEditingId("");
    setForm({ ...EMPTY_CLIENT });
    setError("");
    setFormOpen(true);
  }

  function startEdit(client) {
    setEditingId(client.id);
    setForm({ ...EMPTY_CLIENT, ...client });
    setError("");
    setFormOpen(true);
  }

  function closeForm() {
    setEditingId("");
    setForm({ ...EMPTY_CLIENT });
    setError("");
    setFormOpen(false);
  }

  function saveClient(event) {
    event.preventDefault();
    const name = form.name.trim();
    const cuit = String(form.cuit || "").trim();
    if (!name) {
      setError("Ingresá la razón social del cliente.");
      return;
    }
    if (cuit && !isValidCuit(cuit)) {
      setError("El CUIT debe tener 11 dígitos y ser válido.");
      return;
    }
    onSave({
      ...form,
      id: editingId || makeId(),
      name,
      cuit: cuit ? formatCuit(cuit) : "",
    });
    closeForm();
  }

  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">DIRECTORIO COMERCIAL</p>
          <h2>Clientes</h2>
          <p className="intro-copy">Administrá los datos de contacto y condiciones de cada cliente.</p>
        </div>
        <button type="button" className="primary-button" onClick={startCreate}>＋ Nuevo cliente</button>
      </header>

      <div className="client-toolbar">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Buscar clientes"
            placeholder="Buscar por razón social, CUIT o contacto"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </label>
      </div>

      {formOpen && (
        <form className="client-form" onSubmit={saveClient}>
          <div className="module-subheading">
            <h3>{editingId ? "Editar cliente" : "Nuevo cliente"}</h3>
            <button type="button" className="sec" onClick={closeForm}>Cerrar</button>
          </div>
          <div className="grid">
            <div className="full">
              <label htmlFor="client-name">Razón social</label>
              <input id="client-name" autoComplete="organization" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-cuit">CUIT</label>
              <input id="client-cuit" inputMode="numeric" placeholder="30-12345678-9" value={form.cuit} onChange={event => setForm(current => ({ ...current, cuit: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-contact">Contacto</label>
              <input id="client-contact" value={form.contact} onChange={event => setForm(current => ({ ...current, contact: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-phone">Teléfono</label>
              <input id="client-phone" type="tel" autoComplete="tel" value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-email">Email</label>
              <input id="client-email" type="email" autoComplete="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-locality">Localidad</label>
              <input id="client-locality" autoComplete="address-level2" value={form.locality} onChange={event => setForm(current => ({ ...current, locality: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-province">Provincia</label>
              <input id="client-province" autoComplete="address-level1" value={form.province} onChange={event => setForm(current => ({ ...current, province: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-responsible">Responsable interno</label>
              <input id="client-responsible" value={form.responsible} onChange={event => setForm(current => ({ ...current, responsible: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="client-category">Categoría</label>
              <input id="client-category" placeholder="Industria, mantenimiento…" value={form.category} onChange={event => setForm(current => ({ ...current, category: event.target.value }))} />
            </div>
            <div className="full">
              <label htmlFor="client-payment-form">Forma de pago habitual</label>
              <input id="client-payment-form" placeholder="Transferencia, contado…" value={form.paymentForm} onChange={event => setForm(current => ({ ...current, paymentForm: event.target.value }))} />
            </div>
            <div className="full">
              <label htmlFor="client-observations">Observaciones</label>
              <textarea id="client-observations" rows="3" value={form.observations} onChange={event => setForm(current => ({ ...current, observations: event.target.value }))} />
            </div>
          </div>
          {error && <p className="module-error" role="alert">{error}</p>}
          <div className="row module-form-actions">
            <button type="submit" className="primary-button">Guardar cliente</button>
            <button type="button" className="sec" onClick={closeForm}>Cancelar</button>
          </div>
        </form>
      )}

      <div className="client-list">
        {visibleClients.map(client => (
          <article className="client-card" key={client.id}>
            <div className="client-main">
              <div>
                <h3>{client.name}</h3>
                <p>{client.cuit || "CUIT no registrado"}{client.contact ? ` · ${client.contact}` : ""}</p>
                <p>{[client.locality, client.province].filter(Boolean).join(", ") || "Localidad no registrada"}</p>
              </div>
              <div className="client-balance">
                <span>Saldo / deuda</span>
                <strong>{money(0)}</strong>
              </div>
            </div>
            <div className="client-meta">
              {client.phone && <span>Tel. {client.phone}</span>}
              {client.email && <span>{client.email}</span>}
              {client.responsible && <span>Responsable: {client.responsible}</span>}
              {client.category && <span>{client.category}</span>}
              {client.paymentForm && <span>Pago: {client.paymentForm}</span>}
            </div>
            {client.observations && <p className="client-observations">{client.observations}</p>}
            <div className="row module-card-actions">
              <button type="button" className="sec" onClick={() => startEdit(client)}>Editar</button>
            </div>
          </article>
        ))}
        {!visibleClients.length && (
          <div className="empty-dashboard">
            {clients.length ? "No hay clientes que coincidan con la búsqueda." : "Todavía no hay clientes. Creá el primero para asociar cobros."}
          </div>
        )}
      </div>
    </section>
  );
}
