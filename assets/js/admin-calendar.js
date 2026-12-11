import { supabase } from "./supabase.js";
import { requireRole, logout } from "./auth.js";
import { escapeHtml } from "./html.js";
import { showToast } from "./utils.js";

const rowHeight = 76;
const timeZone = "America/La_Paz";
const dateInput = document.querySelector("#calendar-date");
const barberFilter = document.querySelector("#barber-filter");
const weekStrip = document.querySelector("#calendar-week-strip");
const hourAxis = document.querySelector("#calendar-hours");
const laneContainer = document.querySelector("#calendar-lanes");
let barbers = [];
let selectedDate = dateKeyInLaPaz(new Date());

function dateKeyInLaPaz(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function dateFromKey(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function addDays(value, days) {
  const date = dateFromKey(value);
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function weekStart(value) {
  const date = dateFromKey(value);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function formatDay(value, options) {
  return new Intl.DateTimeFormat("es-BO", { timeZone: "UTC", ...options }).format(dateFromKey(value));
}

function minutesAtLocalTime(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function formatClock(value) {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(new Date(value));
}

function timeAsMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function renderWeek() {
  const firstDay = weekStart(selectedDate);
  const lastDay = addDays(firstDay, 6);
  const firstDate = dateFromKey(firstDay);
  const lastDate = dateFromKey(lastDay);
  const sameMonth = firstDate.getUTCMonth() === lastDate.getUTCMonth();
  document.querySelector("#calendar-week-label").textContent = sameMonth
    ? new Intl.DateTimeFormat("es-BO", { month: "long", year: "numeric", timeZone: "UTC" }).format(lastDate)
    : `${formatDay(firstDay, { month: "short" })} – ${formatDay(lastDay, { month: "short", year: "numeric" })}`;

  weekStrip.innerHTML = Array.from({ length: 7 }, (_, index) => {
    const value = addDays(firstDay, index);
    const selected = value === selectedDate;
    return `<button class="calendar-date-chip${selected ? " selected" : ""}" type="button" data-calendar-day="${value}" aria-pressed="${selected}">
      <span>${escapeHtml(formatDay(value, { weekday: "short" }).replace(".", ""))}</span>
      <strong>${dateFromKey(value).getUTCDate()}</strong>
    </button>`;
  }).join("");

  document.querySelector("#calendar-day-title").textContent =
    formatDay(selectedDate, { weekday: "long", day: "numeric", month: "long" });
  dateInput.value = selectedDate;
}

function statusDetails(status) {
  const details = {
    confirmed: ["Confirmada", "confirmed"],
    waiting: ["En espera", "waiting"],
    in_service: ["En servicio", "in-service"],
    completed: ["Completada", "completed"],
    cancelled: ["Cancelada", "cancelled"],
    no_show: ["No asistió", "no-show"]
  };
  return details[status] || ["Reserva", "confirmed"];
}

function renderTimeline(bookings, openingHours, scheduleError) {
  const validHours = openingHours?.open_time && openingHours?.close_time;
  if (scheduleError) showToast("No se pudieron cargar los horarios del local.", "error");
  const visibleStarts = bookings.map(booking => minutesAtLocalTime(booking.starts_at));
  const visibleEnds = bookings.map(booking => minutesAtLocalTime(booking.ends_at));
  const startMinutes = validHours
    ? timeAsMinutes(openingHours.open_time)
    : visibleStarts.length ? Math.min(...visibleStarts) : 9 * 60;
  const endMinutes = validHours
    ? timeAsMinutes(openingHours.close_time)
    : visibleEnds.length ? Math.max(...visibleEnds) : 10 * 60;
  const startHour = Math.max(0, Math.min(Math.floor(startMinutes / 60), ...visibleStarts.map(value => Math.floor(value / 60))));
  const endHour = Math.min(24, Math.max(Math.ceil(endMinutes / 60), ...visibleEnds.map(value => Math.ceil(value / 60))));
  const hours = Array.from({ length: Math.max(1, endHour - startHour) }, (_, index) => startHour + index);
  hourAxis.style.setProperty("--calendar-hour-count", hours.length);
  hourAxis.innerHTML = hours.map(hour => `<span>${String(hour).padStart(2, "0")}:00</span>`).join("");

  const selectedBarberId = barberFilter.value;
  const visibleBarbers = selectedBarberId === "all"
    ? barbers
    : barbers.filter(barber => barber.id === selectedBarberId);
  laneContainer.style.setProperty("--calendar-hour-count", hours.length);
  laneContainer.style.setProperty("--calendar-lane-count", Math.max(visibleBarbers.length, 1));

  if (!visibleBarbers.length) {
    laneContainer.innerHTML = '<p class="empty-state">No hay barberos para mostrar.</p>';
    return;
  }

  laneContainer.innerHTML = visibleBarbers.map(barber => {
    const events = bookings.filter(booking => booking.barber_id === barber.id);
    const eventMarkup = events.map(booking => {
      const start = minutesAtLocalTime(booking.starts_at);
      let end = minutesAtLocalTime(booking.ends_at);
      if (end <= start) end += 24 * 60;
      const top = Math.max(0, (start - startHour * 60) * rowHeight / 60);
      const height = Math.max(30, (end - start) * rowHeight / 60 - 4);
      const customer = booking.clients?.full_name || booking.guest_name || "Invitado";
      const services = (booking.booking_items || [])
        .map(item => item.services?.name)
        .filter(Boolean)
        .join(", ") || "Servicio";
      const [statusLabel, statusClass] = statusDetails(booking.status);
      const compact = end - start <= 45 ? " compact" : "";
      const label = `${booking.code} · ${customer} · ${services} · ${statusLabel}`;

      return `<article class="calendar-event status-${statusClass}${compact}" style="--event-top:${top}px;--event-height:${height}px" title="${escapeHtml(label)}">
        <span class="calendar-event-time">${formatClock(booking.starts_at)} – ${formatClock(booking.ends_at)}</span>
        <strong>${escapeHtml(customer)}</strong>
        <span class="calendar-event-service">${escapeHtml(services)}</span>
        <span class="calendar-event-code">${escapeHtml(booking.code)}</span>
        <button class="calendar-event-delete" type="button" data-delete-booking="${booking.id}" aria-label="Eliminar reserva ${escapeHtml(booking.code)}" title="Eliminar reserva">×</button>
      </article>`;
    }).join("");

    return `<section class="calendar-lane" aria-label="Agenda de ${escapeHtml(barber.full_name)}">
      <h3 class="calendar-lane-title">${escapeHtml(barber.full_name)}</h3>
      <div class="calendar-lane-track" style="--calendar-hour-count:${hours.length}">${eventMarkup}</div>
    </section>`;
  }).join("");

  laneContainer.querySelectorAll("[data-delete-booking]").forEach(button => {
    button.addEventListener("click", () => deleteBooking(button.dataset.deleteBooking));
  });
}

async function loadDay() {
  const nextDate = addDays(selectedDate, 1);
  const start = new Date(`${selectedDate}T00:00:00-04:00`).toISOString();
  const end = new Date(`${nextDate}T00:00:00-04:00`).toISOString();
  const weekday = dateFromKey(selectedDate).getUTCDay();
  laneContainer.innerHTML = '<p class="empty-state">Cargando agenda…</p>';

  const [bookingResult, scheduleResult] = await Promise.all([
    supabase.from("bookings")
      .select("id,code,status,starts_at,ends_at,barber_id,guest_name,clients(full_name),barbers(full_name),booking_items(services(name))")
      .gte("starts_at", start)
      .lt("starts_at", end)
      .order("starts_at", { ascending: true }),
    supabase.from("business_hours")
      .select("open_time,close_time")
      .eq("weekday", weekday)
      .eq("active", true)
      .maybeSingle()
  ]);

  if (bookingResult.error) {
    showToast(bookingResult.error.message, "error");
    laneContainer.innerHTML = '<p class="empty-state">No se pudo cargar la agenda.</p>';
    return;
  }

  const bookings = bookingResult.data || [];
  const scheduleNote = scheduleResult.error
    ? " · horario no disponible"
    : scheduleResult.data ? "" : " · sin atención programada";
  document.querySelector("#calendar-count").textContent =
    `${bookings.length} ${bookings.length === 1 ? "reserva" : "reservas"}${scheduleNote}`;
  renderTimeline(bookings, scheduleResult.data, scheduleResult.error);
}

async function deleteBooking(id) {
  const button = Array.from(laneContainer.querySelectorAll("[data-delete-booking]"))
    .find(candidate => candidate.dataset.deleteBooking === id);
  const code = button?.closest(".calendar-event")?.querySelector(".calendar-event-code")?.textContent || "";
  if (!window.confirm(`¿Eliminar la reserva ${code}? También se borrarán los pagos y recordatorios asociados. Esta acción no se puede deshacer.`)) return;

  if (button) button.disabled = true;
  const { error } = await supabase.rpc("admin_delete_booking", { p_booking_id: id });
  if (error) {
    if (button) button.disabled = false;
    showToast(error.message, "error");
    return;
  }

  showToast("Reserva eliminada.");
  await loadDay();
}

async function init() {
  if (!supabase || !(await requireRole(["admin"]))) return;

  document.querySelector("#logout").addEventListener("click", logout);
  const { data, error } = await supabase.from("barbers").select("id,full_name").order("full_name");
  if (error) {
    showToast(error.message, "error");
    laneContainer.innerHTML = '<p class="empty-state">No se pudieron cargar los barberos.</p>';
    return;
  }

  barbers = data || [];
  barberFilter.innerHTML = '<option value="all">Todos los barberos</option>' +
    barbers.map(barber => `<option value="${barber.id}">${escapeHtml(barber.full_name)}</option>`).join("");
  renderWeek();
  await loadDay();

  document.querySelector("#previous-week").addEventListener("click", async () => {
    selectedDate = addDays(selectedDate, -7);
    renderWeek();
    await loadDay();
  });
  document.querySelector("#next-week").addEventListener("click", async () => {
    selectedDate = addDays(selectedDate, 7);
    renderWeek();
    await loadDay();
  });
  document.querySelector("#go-today").addEventListener("click", async () => {
    selectedDate = dateKeyInLaPaz(new Date());
    renderWeek();
    await loadDay();
  });
  dateInput.addEventListener("change", async () => {
    if (!dateInput.value) return;
    selectedDate = dateInput.value;
    renderWeek();
    await loadDay();
  });
  barberFilter.addEventListener("change", loadDay);
  weekStrip.addEventListener("click", async event => {
    const button = event.target.closest("[data-calendar-day]");
    if (!button) return;
    selectedDate = button.dataset.calendarDay;
    renderWeek();
    await loadDay();
  });
}

init();
