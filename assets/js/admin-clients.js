import { supabase } from "./supabase.js";
import { requireRole, logout } from "./auth.js";
import { escapeHtml } from "./html.js";
import { showToast } from "./utils.js";

const pageSize = 25;
const searchInput = document.querySelector("#search");
const clientTable = document.querySelector("#client-table");
const pagination = document.querySelector("#client-pagination");
let currentPage = 0;
let requestId = 0;
let debounceTimer;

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

async function loadClients() {
  const thisRequest = ++requestId;
  const query = searchInput.value.trim();
  clientTable.innerHTML = '<div class="card admin-table-message">Buscando clientes…</div>';
  pagination.innerHTML = "";

  const { data, error } = await supabase.rpc("admin_search_clients", {
    p_query: query || null,
    p_limit: pageSize,
    p_offset: currentPage * pageSize
  });
  if (thisRequest !== requestId) return;

  if (error) {
    showToast(error.message, "error");
    document.querySelector("#client-count").textContent = "No se pudieron cargar los clientes.";
    document.querySelector("#client-page-label").textContent = "";
    clientTable.innerHTML = '<div class="card admin-table-message">Intenta recargar la página o revisar la conexión.</div>';
    return;
  }

  const clients = data || [];
  const total = Number(clients[0]?.total_count || 0);
  const start = total ? currentPage * pageSize + 1 : 0;
  const end = Math.min((currentPage + 1) * pageSize, total);
  document.querySelector("#client-count").textContent =
    `${total} ${total === 1 ? "cliente" : "clientes"}${query ? " encontrados" : " en el directorio"}`;
  document.querySelector("#client-page-label").textContent = total ? `Mostrando ${start}–${end}` : "";

  clientTable.innerHTML = clients.length ? `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Cliente</th><th>Teléfono</th><th>Correo</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>${clients.map(client => `
          <tr>
            <td data-label="Cliente"><strong>${escapeHtml(client.full_name)}</strong></td>
            <td data-label="Teléfono">${escapeHtml(client.phone || "—")}</td>
            <td data-label="Correo">${escapeHtml(client.email || "—")}</td>
            <td data-label="Estado"><span class="admin-state ${client.active ? "active" : "inactive"}">${client.active ? "Activo" : "Inactivo"}</span></td>
            <td data-label="Acción"><button class="btn ${client.active ? "btn-outline" : "btn-primary"}" type="button" data-toggle-client="${client.client_id}" data-active="${client.active}">${client.active ? "Desactivar" : "Activar"}</button></td>
          </tr>`).join("")}</tbody>
      </table>
    </div>` : `<div class="card admin-table-message">${query ? "No encontramos clientes con esa búsqueda." : "Todavía no hay clientes registrados."}</div>`;

  renderPagination(total);
  clientTable.querySelectorAll("[data-toggle-client]").forEach(button => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      const { error: updateError } = await supabase.from("clients")
        .update({ active: button.dataset.active !== "true" })
        .eq("id", button.dataset.toggleClient);
      if (updateError) {
        button.disabled = false;
        showToast(updateError.message, "error");
        return;
      }
      showToast(button.dataset.active === "true" ? "Cliente desactivado." : "Cliente activado.");
      await loadClients();
    });
  });
}

async function init() {
  if (!supabase || !(await requireRole(["admin"]))) return;
  document.querySelector("#logout").addEventListener("click", logout);
  pagination.addEventListener("click", event => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    currentPage = Number(button.dataset.page);
    loadClients();
  });
  searchInput.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      currentPage = 0;
      loadClients();
    }, 280);
  });
  await loadClients();
}

init();
