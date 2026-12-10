export function formatBs(value) {
  return `${Number(value || 0).toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })} Bs.`;
}

export function formatDate(value) {
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "medium"
  }).format(new Date(value));
}

export function formatTime(value) {
  return new Intl.DateTimeFormat("es-BO", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

export function showToast(message, type = "success") {
  let container = document.querySelector(".toast-container");
  if (!container) {
    container = document.createElement("div");
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

export function setLoading(element, loading, text = "Guardando...") {
  if (!element) return;
  if (loading) {
    element.dataset.label = element.textContent;
    element.disabled = true;
    element.innerHTML = `<span class="spinner"></span>${text}`;
  } else {
    element.disabled = false;
    element.textContent = element.dataset.label || element.textContent;
  }
}

export function requireSupabase() {
  if (!window.CLUB_CONFIG?.supabaseUrl || !window.CLUB_CONFIG?.supabaseAnonKey) {
    showToast("Falta configurar Supabase en assets/js/config.js", "error");
    return false;
  }
  return true;
}
