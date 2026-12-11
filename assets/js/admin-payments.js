import { supabase } from "./supabase.js";
import { requireRole, logout } from "./auth.js";
import { escapeHtml } from "./html.js";
import { formatBs, showToast } from "./utils.js";

const pageSize = 25;
const paymentTable = document.querySelector("#payment-table");
const pagination = document.querySelector("#payment-pagination");
let currentPage = 0;
let requestId = 0;

function nextDay(value) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function toLocalBoundary(value) {
  return new Date(`${value}T00:00:00-04:00`).toISOString();
}

function formatLocalDate(value) {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(value));
}

function statusLabel(status) {
  return ({ pending: "Pendiente", confirmed: "Confirmado", void: "Anulado" })[status] || "Desconocido";
}

function renderPagination(total) {
  const totalPages = Math.ceil(total / pageSize);
  if (totalPages <= 1) {
    pagination.innerHTML = "";
    return;
  }
  const first = Math.max(0, Math.min(currentPage - 2, totalPages - 5));
  const last = Math.min(totalPages, first + 5);
  pagination.innerHTML = `
    <button class="btn btn-outline" type="button" data-page="${currentPage - 1}" ${currentPage === 0 ? "disabled" : ""}>Anterior</button>
    ${Array.from({ length: last - first }, (_, index) => {
      const page = first + index;
      return `<button class="pagination-number${page === currentPage ? " active" : ""}" type="button" data-page="${page}" aria-label="Página ${page + 1}" aria-current="${page === currentPage ? "page" : "false"}">${page + 1}</button>`;
    }).join("")}
    <button class="btn btn-outline" type="button" data-page="${currentPage + 1}" ${currentPage >= totalPages - 1 ? "disabled" : ""}>Siguiente</button>
  `;
}

async function loadSummary() {
  const { data, error } = await supabase.rpc("admin_payment_summary");
  if (error) {
    showToast(error.message, "error");
    document.querySelector("#payment-summary").innerHTML =
      '<article class="card payment-summary-card payment-summary-error">No se pudo cargar el resumen de pagos.</article>';
    return;
  }

  const summary = data || {};
  const cards = [
    ["Confirmados", summary.confirmed_count, summary.confirmed_amount, "Ingresos confirmados"],
    ["Pendientes", summary.pending_count, summary.pending_amount, "Por cobrar"],
    ["Anulados", summary.void_count, summary.void_amount, "Importe anulado"]
  ];
  document.querySelector("#payment-summary").innerHTML = cards.map(([title, count, amount, hint]) => `
    <article class="card payment-summary-card">
      <span>${title}</span>
      <strong>${Number(count || 0)}</strong>
      <small>${hint}: ${formatBs(amount)}</small>
    </article>`).join("");
}

async function loadPayments() {
  const thisRequest = ++requestId;
  paymentTable.innerHTML = '<div class="card admin-table-message">Cargando movimientos…</div>';
  pagination.innerHTML = "";
  const status = document.querySelector("#status-filter").value;
  const from = document.querySelector("#from-date").value;
  const to = document.querySelector("#to-date").value;
  if (from && to && from > to) {
    showToast("La fecha inicial debe ser anterior a la fecha final.", "error");
    paymentTable.innerHTML = '<div class="card admin-table-message">Corrige el rango de fechas para consultar pagos.</div>';
    document.querySelector("#payment-count").textContent = "Rango de fechas inválido";
    document.querySelector("#payment-page-label").textContent = "";
    return;
  }

  let query = supabase.from("payments")
    .select("id,amount,method,status,created_at,bookings(code,guest_name,clients(full_name),barbers(full_name))", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(currentPage * pageSize, currentPage * pageSize + pageSize - 1);
  if (status !== "all") query = query.eq("status", status);
  if (from) query = query.gte("created_at", toLocalBoundary(from));
  if (to) query = query.lt("created_at", toLocalBoundary(nextDay(to)));

  const [paymentResult] = await Promise.all([query, loadSummary()]);
  if (thisRequest !== requestId) return;
  if (paymentResult.error) {
    showToast(paymentResult.error.message, "error");
    paymentTable.innerHTML = '<div class="card admin-table-message">No se pudieron cargar los pagos.</div>';
    document.querySelector("#payment-count").textContent = "No se pudieron cargar los pagos.";
    document.querySelector("#payment-page-label").textContent = "";
    return;
  }

  const payments = paymentResult.data || [];
  const total = paymentResult.count || 0;
  const first = total ? currentPage * pageSize + 1 : 0;
  const last = Math.min((currentPage + 1) * pageSize, total);
  document.querySelector("#payment-count").textContent = `${total} ${total === 1 ? "pago" : "pagos"} en el filtro`;
  document.querySelector("#payment-page-label").textContent = total ? `Mostrando ${first}–${last}` : "";
  paymentTable.innerHTML = payments.length ? `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Reserva</th><th>Cliente</th><th>Barbero</th><th>Fecha</th><th>Importe</th><th>Método</th><th>Estado</th></tr></thead>
        <tbody>${payments.map(payment => {
          const booking = payment.bookings || {};
          const customer = booking.clients?.full_name || booking.guest_name || "Invitado";
          return `<tr>
            <td data-label="Reserva"><strong>${escapeHtml(booking.code || "—")}</strong></td>
            <td data-label="Cliente">${escapeHtml(customer)}</td>
            <td data-label="Barbero">${escapeHtml(booking.barbers?.full_name || "—")}</td>
            <td data-label="Fecha">${escapeHtml(formatLocalDate(payment.created_at))}</td>
            <td data-label="Importe"><strong>${formatBs(payment.amount)}</strong></td>
            <td data-label="Método">${payment.method === "cash" ? "Efectivo" : "QR"}</td>
            <td data-label="Estado">
              <select class="payment-status-select" data-payment="${payment.id}" data-current="${payment.status}" aria-label="Estado del pago ${escapeHtml(booking.code || "")}">
                <option value="pending" ${payment.status === "pending" ? "selected" : ""}>Pendiente</option>
                <option value="confirmed" ${payment.status === "confirmed" ? "selected" : ""}>Confirmado</option>
                <option value="void" ${payment.status === "void" ? "selected" : ""}>Anulado</option>
              </select>
            </td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>` : '<div class="card admin-table-message">No hay pagos que coincidan con los filtros.</div>';

  renderPagination(total);
  paymentTable.querySelectorAll("[data-payment]").forEach(select => {
    select.addEventListener("change", async () => {
      const previousStatus = select.dataset.current;
      select.disabled = true;
      const payload = {
        status: select.value,
        paid_at: select.value === "confirmed" ? new Date().toISOString() : null
      };
      const { error } = await supabase.from("payments").update(payload).eq("id", select.dataset.payment);
      if (error) {
        select.value = previousStatus;
        select.disabled = false;
        showToast(error.message, "error");
        return;
      }
      showToast(`Pago ${statusLabel(select.value).toLowerCase()}.`);
      await loadPayments();
    });
  });
}

async function init() {
  if (!supabase || !(await requireRole(["admin", "barber"]))) return;
  document.querySelector("#logout").addEventListener("click", logout);
  const filters = ["#status-filter", "#from-date", "#to-date"];
  filters.forEach(selector => document.querySelector(selector).addEventListener("change", () => {
    currentPage = 0;
    loadPayments();
  }));
  pagination.addEventListener("click", event => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    currentPage = Number(button.dataset.page);
    loadPayments();
  });
  await loadPayments();
}

init();
