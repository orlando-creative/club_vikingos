import { supabase } from "./supabase.js";
import { formatTime } from "./utils.js";

export async function getAvailableSlots(serviceId, barberId, date) {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_available_slots", {
    p_service_id: serviceId,
    p_barber_id: barberId,
    p_date: date
  });
  if (error) throw error;
  return data || [];
}

export function renderSlots(slots, container, onSelect) {
  container.innerHTML = "";
  if (!slots.length) {
    container.innerHTML = '<div class="empty-state"><i data-lucide="calendar-x"></i><p>No hay horarios disponibles.</p></div>';
    if (window.lucide) window.lucide.createIcons();
    return;
  }
  slots.forEach((slot) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "slot-button";
    button.dataset.startsAt = slot.starts_at;
    button.setAttribute("aria-pressed", "false");
    button.textContent = formatTime(slot.starts_at);
    button.addEventListener("click", () => onSelect(slot.starts_at));
    container.appendChild(button);
  });
}
