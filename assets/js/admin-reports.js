import { supabase } from "./supabase.js";
import { requireRole, logout } from "./auth.js";
import { escapeHtml } from "./html.js";
import { formatBs, showToast } from "./utils.js";

const pageSize = 25;
const reportTable = document.querySelector("#report-table");
const pagination = document.querySelector("#report-pagination");
const paymentFields = "amount,method,status,paid_at,bookings(code,guest_name,barbers(full_name),clients(full_name))";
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
  return value ? new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(value)) : "—";
}

function statusLabel(status) {
  return ({ pending: "Pendiente", confirmed: "Confirmado", void: "Anulado" })[status] || "Desconocido";
}

function createQuery({ includeCount = false, from, to, status } = {}) {
  let query = supabase.from("payments")
    .select(paymentFields, includeCount ? { count: "exact" } : undefined)
    .order("paid_at", { ascending: false, nullsFirst: false });
  if (from) query = query.gte("paid_at", toLocalBoundary(from));
  if (to) query = query.lt("paid_at", toLocalBoundary(nextDay(to)));
  if (status !== "all") query = query.eq("status", status);
  return query;
}

function getFilters() {
  return {
    from: document.querySelector("#from").value,
    to: document.querySelector("#to").value,
    status: document.querySelector("#status").value
  };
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

async function loadReport() {
  const thisRequest = ++requestId;
  const filters = getFilters();
  reportTable.innerHTML = '<div class="card admin-table-message">Cargando movimientos…</div>';
  pagination.innerHTML = "";
  if (filters.from && filters.to && filters.from > filters.to) {
    showToast("La fecha inicial debe ser anterior a la fecha final.", "error");
    reportTable.innerHTML = '<div class="card admin-table-message">Corrige el rango de fechas para consultar el reporte.</div>';
    document.querySelector("#report-count").textContent = "Rango de fechas inválido";
    document.querySelector("#report-page-label").textContent = "";
    return;
  }

  const { data, error, count } = await createQuery({ ...filters, includeCount: true })
    .range(currentPage * pageSize, currentPage * pageSize + pageSize - 1);
  if (thisRequest !== requestId) return;
  if (error) {
    showToast(error.message, "error");
    reportTable.innerHTML = '<div class="card admin-table-message">No se pudo cargar el reporte.</div>';
    document.querySelector("#report-count").textContent = "No se pudo cargar el reporte.";
    document.querySelector("#report-page-label").textContent = "";
    return;
  }

  const rows = data || [];
  const total = count || 0;
  document.querySelector("#report-count").textContent = `${total} ${total === 1 ? "movimiento" : "movimientos"} en el período`;
  document.querySelector("#report-page-label").textContent = total
    ? `Mostrando ${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, total)}`
    : "";
  reportTable.innerHTML = rows.length ? `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Fecha de pago</th><th>Reserva</th><th>Cliente</th><th>Barbero</th><th>Método</th><th>Estado</th><th>Importe</th></tr></thead>
        <tbody>${rows.map(payment => {
          const booking = payment.bookings || {};
          const client = booking.clients?.full_name || booking.guest_name || "Invitado";
          return `<tr>
            <td data-label="Fecha de pago">${escapeHtml(formatLocalDate(payment.paid_at))}</td>
            <td data-label="Reserva"><strong>${escapeHtml(booking.code || "—")}</strong></td>
            <td data-label="Cliente">${escapeHtml(client)}</td>
            <td data-label="Barbero">${escapeHtml(booking.barbers?.full_name || "—")}</td>
            <td data-label="Método">${payment.method === "cash" ? "Efectivo" : "QR"}</td>
            <td data-label="Estado"><span class="admin-state ${escapeHtml(payment.status)}">${escapeHtml(statusLabel(payment.status))}</span></td>
            <td data-label="Importe"><strong>${formatBs(payment.amount)}</strong></td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>` : '<div class="card admin-table-message">No hay movimientos que coincidan con los filtros.</div>';
  renderPagination(total);
}

async function exportCsv() {
  const filters = getFilters();
  if (filters.from && filters.to && filters.from > filters.to) {
    showToast("La fecha inicial debe ser anterior a la fecha final.", "error");
    return;
  }

  const button = document.querySelector("#export-csv");
  button.disabled = true;
  button.textContent = "Preparando CSV…";
  const rows = [];
  const exportPageSize = 1000;

  for (let offset = 0; ; offset += exportPageSize) {
    const { data, error } = await createQuery(filters).range(offset, offset + exportPageSize - 1);
    if (error) {
      showToast(error.message, "error");
      button.disabled = false;
      button.textContent = "Exportar CSV";
      return;
    }
    rows.push(...(data || []));
    if (!data || data.length < exportPageSize) break;
  }

  const header = ["Fecha de pago", "Reserva", "Cliente", "Barbero", "Método", "Estado", "Importe"];
  const body = rows.map(payment => [
    payment.paid_at || "",
    payment.bookings?.code || "",
    payment.bookings?.clients?.full_name || payment.bookings?.guest_name || "Invitado",
    payment.bookings?.barbers?.full_name || "",
    payment.method === "cash" ? "Efectivo" : "QR",
    statusLabel(payment.status),
    payment.amount
  ]);
  const csv = [header, ...body]
    .map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "club-vikingos-reporte-pagos.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  button.disabled = false;
  button.textContent = "Exportar CSV";
  showToast(`${rows.length} movimientos exportados.`);
}

async function init() {
  if (!supabase || !(await requireRole(["admin"]))) return;
  document.querySelector("#logout").addEventListener("click", logout);
  ["#from", "#to", "#status"].forEach(selector => document.querySelector(selector).addEventListener("change", () => {
    currentPage = 0;
    loadReport();
  }));
  pagination.addEventListener("click", event => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    currentPage = Number(button.dataset.page);
    loadReport();
  });
  document.querySelector("#export-csv").addEventListener("click", exportCsv);
  document.querySelector("#print-report").addEventListener("click", () => window.print());
  await loadReport();
}

init();
