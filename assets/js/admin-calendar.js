import { supabase } from "./supabase.js";
import { requireRole, logout } from "./auth.js";
import { escapeHtml } from "./html.js";
import { formatBs, showToast } from "./utils.js";

const rowHeight = 76;
const timeZone = "America/La_Paz";
const dateInput = document.querySelector("#calendar-date");
const barberFilter = document.querySelector("#barber-filter");
const weekStrip = document.querySelector("#calendar-week-strip");
const hourAxis = document.querySelector("#calendar-hours");
const laneContainer = document.querySelector("#calendar-lanes");
const laneScroll = document.querySelector("#calendar-lanes-scroll");
let barbers = [];
let selectedDate = dateKeyInLaPaz(new Date());
let dayBookings = [];
let selectedBookingId = null;
let rescheduleRequest = 0;
let selectionPositionFrame = 0;
let openingHours = null;
let scheduleError = null;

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

function getBookingDetails(booking) {
  const items = booking.booking_items || [];
  return {
    service: items.map(item => item.services?.name).filter(Boolean).join(", ") || "Servicio",
    amount: items.reduce((total, item) => total + Number(item.unit_price || 0), 0)
  };
}

function clearSelection() {
  selectedBookingId = null;
  document.querySelector("#calendar-selection").hidden = true;
  laneContainer.querySelectorAll(".calendar-event.selected").forEach(event => event.classList.remove("selected"));
}

function positionSelectionMenu() {
  const menu = document.querySelector("#calendar-selection");
  const anchor = laneContainer.querySelector(".calendar-event.selected");
  if (!anchor || menu.hidden) return;

  const anchorRect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.visualViewport?.height || window.innerHeight;
  const gap = 10;
  const padding = 12;
  const anchorCenter = anchorRect.left + anchorRect.width / 2;
  const maxLeft = Math.max(padding, viewportWidth - menuRect.width - padding);
  const left = Math.max(padding, Math.min(anchorCenter - menuRect.width / 2, maxLeft));
  const roomAbove = anchorRect.top - gap;
  const roomBelow = viewportHeight - anchorRect.bottom - gap;
  const isAbove = roomAbove >= menuRect.height || roomAbove >= roomBelow;
  const proposedTop = isAbove
    ? anchorRect.top - menuRect.height - gap
    : anchorRect.bottom + gap;
  const maxTop = Math.max(padding, viewportHeight - menuRect.height - padding);
  const top = Math.max(padding, Math.min(proposedTop, maxTop));

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function scheduleSelectionMenuPosition() {
  if (selectionPositionFrame) return;
  selectionPositionFrame = requestAnimationFrame(() => {
    selectionPositionFrame = 0;
    positionSelectionMenu();
  });
}

function selectBooking(id) {
  const booking = dayBookings.find(item => item.id === id);
  if (!booking) return;

  selectedBookingId = id;
  const details = getBookingDetails(booking);
  const customer = booking.clients?.full_name || booking.guest_name || "Invitado";
  const barber = barbers.find(item => item.id === booking.barber_id)?.full_name || booking.barbers?.full_name || "Barbero";
  const [statusLabel] = statusDetails(booking.status);
  document.querySelector("#selected-booking-title").textContent = `Reserva ${booking.code}`;
  document.querySelector("#selected-booking-summary").textContent =
    `${customer} · ${barber} · ${formatDay(selectedDate, { day: "numeric", month: "long" })} · ${formatClock(booking.starts_at)}–${formatClock(booking.ends_at)} · ${statusLabel}`;
  document.querySelector("#selected-booking-service").textContent = `Servicio: ${details.service}`;
  document.querySelector("#selected-booking-amount").textContent = `Total: ${formatBs(details.amount)}`;
  document.querySelector("#calendar-selection").hidden = false;
  laneContainer.querySelectorAll(".calendar-event").forEach(event => {
    event.classList.toggle("selected", event.dataset.bookingId === id);
  });
  positionSelectionMenu();

  const canReschedule = ["confirmed", "waiting"].includes(booking.status);
  document.querySelector("#reschedule-booking").disabled = !canReschedule;
  document.querySelector('[data-booking-status="in_service"]').disabled =
    ["in_service", "completed", "cancelled", "no_show"].includes(booking.status);
  document.querySelector('[data-booking-status="completed"]').disabled =
    ["completed", "cancelled", "no_show"].includes(booking.status);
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
      const { service, amount } = getBookingDetails(booking);
      const [statusLabel, statusClass] = statusDetails(booking.status);
      const compact = end - start <= 45 ? " compact" : "";
      const label = `${booking.code} · ${customer} · ${service} · ${formatBs(amount)} · ${statusLabel}`;

      return `<article class="calendar-event status-${statusClass}${compact}${selectedBookingId === booking.id ? " selected" : ""}" data-booking-id="${booking.id}" style="--event-top:${top}px;--event-height:${height}px">
        <button class="calendar-event-select" type="button" data-select-booking="${booking.id}" aria-pressed="${selectedBookingId === booking.id}" aria-label="${escapeHtml(label)}">
          <span class="calendar-event-time">${formatClock(booking.starts_at)}–${formatClock(booking.ends_at)}</span>
          <strong>${escapeHtml(customer)}</strong>
          <span class="calendar-event-details">
            <span class="calendar-event-service">${escapeHtml(service)}</span>
            <b class="calendar-event-amount">${escapeHtml(formatBs(amount))}</b>
          </span>
          <span class="calendar-event-code">${escapeHtml(booking.code)}</span>
        </button>
      </article>`;
    }).join("");

    return `<section class="calendar-lane" aria-label="Agenda de ${escapeHtml(barber.full_name)}">
      <h3 class="calendar-lane-title">${escapeHtml(barber.full_name)}</h3>
      <div class="calendar-lane-track" style="--calendar-hour-count:${hours.length}">${eventMarkup}</div>
    </section>`;
  }).join("");

  if (selectedBookingId) selectBooking(selectedBookingId);
}

async function loadDay() {
  const nextDate = addDays(selectedDate, 1);
  const start = new Date(`${selectedDate}T00:00:00-04:00`).toISOString();
  const end = new Date(`${nextDate}T00:00:00-04:00`).toISOString();
  const weekday = dateFromKey(selectedDate).getUTCDay();
  laneContainer.innerHTML = '<p class="empty-state">Cargando agenda…</p>';

  const [bookingResult, scheduleResult] = await Promise.all([
    supabase.from("bookings")
      .select("id,code,status,starts_at,ends_at,barber_id,guest_name,clients(full_name),barbers(full_name),booking_items(unit_price,duration_minutes,service_id,services(name))", { count: "exact" })
      .gte("starts_at", start)
      .lt("starts_at", end)
      .order("starts_at", { ascending: true })
      .limit(200),
    supabase.from("business_hours")
      .select("open_time,close_time")
      .eq("weekday", weekday)
      .eq("active", true)
      .maybeSingle()
  ]);

  openingHours = scheduleResult.data;
  scheduleError = scheduleResult.error;
  if (bookingResult.error) {
    showToast(bookingResult.error.message, "error");
    dayBookings = [];
    clearSelection();
    laneContainer.innerHTML = '<p class="empty-state">No se pudo cargar la agenda.</p>';
    return;
  }

  dayBookings = bookingResult.data || [];
  const scheduleNote = scheduleResult.error
    ? " · horario no disponible"
    : scheduleResult.data ? "" : " · sin atención programada";
  const limitNote = bookingResult.count > dayBookings.length ? " · mostrando 200" : "";
  document.querySelector("#calendar-count").textContent =
    `${bookingResult.count ?? dayBookings.length} ${(bookingResult.count ?? dayBookings.length) === 1 ? "reserva" : "reservas"}${scheduleNote}${limitNote}`;
  renderTimeline(dayBookings, openingHours, scheduleError);
}

async function deleteBooking(id) {
  const booking = dayBookings.find(item => item.id === id);
  if (!booking) return;
  if (!window.confirm(`¿Eliminar la reserva ${booking.code}? También se borrarán los pagos y recordatorios asociados. Esta acción no se puede deshacer.`)) return;

  const { error } = await supabase.rpc("admin_delete_booking", { p_booking_id: id });
  if (error) {
    showToast(error.message, "error");
    return;
  }

  clearSelection();
  showToast("Reserva eliminada.");
  await loadDay();
}

async function updateBookingStatus(status) {
  if (!selectedBookingId) return;
  const { error } = await supabase.rpc("admin_update_booking_status", {
    p_booking_id: selectedBookingId,
    p_status: status
  });
  if (error) {
    showToast(error.message, "error");
    return;
  }

  clearSelection();
  showToast(status === "completed" ? "Reserva concluida." : "Reserva marcada en servicio.");
  await loadDay();
}

async function loadRescheduleSlots() {
  const bookingId = selectedBookingId;
  const date = document.querySelector("#reschedule-date").value;
  const barberId = document.querySelector("#reschedule-barber").value;
  const slotSelect = document.querySelector("#reschedule-slot");
  const feedback = document.querySelector("#reschedule-feedback");
  const saveButton = document.querySelector("#save-reschedule");
  const requestId = ++rescheduleRequest;

  slotSelect.disabled = true;
  saveButton.disabled = true;
  slotSelect.innerHTML = '<option value="">Cargando horarios…</option>';
  feedback.textContent = "";
  if (!bookingId || !date || !barberId) return;

  const { data, error } = await supabase.rpc("admin_get_reschedule_slots", {
    p_booking_id: bookingId,
    p_barber_id: barberId,
    p_date: date
  });
  if (requestId !== rescheduleRequest) return;

  if (error) {
    slotSelect.innerHTML = '<option value="">No se pudieron cargar</option>';
    feedback.textContent = error.message;
    showToast(error.message, "error");
    return;
  }

  const slots = data || [];
  slotSelect.innerHTML = slots.length
    ? '<option value="">Selecciona un horario</option>' + slots.map(slot =>
      `<option value="${escapeHtml(slot.starts_at)}">${escapeHtml(formatClock(slot.starts_at))}</option>`
    ).join("")
    : '<option value="">No hay horarios disponibles</option>';
  slotSelect.disabled = !slots.length;
  feedback.textContent = slots.length ? `${slots.length} horarios disponibles` : "Prueba otra fecha o barbero.";
}

async function saveReschedule(event) {
  event.preventDefault();
  if (!selectedBookingId) return;

  const date = document.querySelector("#reschedule-date").value;
  const barberId = document.querySelector("#reschedule-barber").value;
  const startsAt = document.querySelector("#reschedule-slot").value;
  if (!date || !barberId || !startsAt) return;

  const saveButton = document.querySelector("#save-reschedule");
  saveButton.disabled = true;
  const { error } = await supabase.rpc("admin_reschedule_booking", {
    p_booking_id: selectedBookingId,
    p_barber_id: barberId,
    p_starts_at: startsAt
  });
  if (error) {
    saveButton.disabled = false;
    showToast(error.message, "error");
    await loadRescheduleSlots();
    return;
  }

  document.querySelector("#reschedule-dialog").close();
  selectedDate = date;
  barberFilter.value = barberId;
  clearSelection();
  renderWeek();
  showToast("Reserva reprogramada.");
  await loadDay();
}

function openRescheduleDialog() {
  const booking = dayBookings.find(item => item.id === selectedBookingId);
  if (!booking) return;

  const activeBarbers = barbers.filter(barber => barber.active);
  if (!activeBarbers.length) {
    showToast("No hay barberos activos para reprogramar.", "error");
    return;
  }

  const dateField = document.querySelector("#reschedule-date");
  const barberField = document.querySelector("#reschedule-barber");
  const slotField = document.querySelector("#reschedule-slot");
  dateField.min = dateKeyInLaPaz(new Date());
  dateField.value = selectedDate;
  barberField.innerHTML = activeBarbers.map(barber =>
    `<option value="${barber.id}">${escapeHtml(barber.full_name)}</option>`
  ).join("");
  barberField.value = activeBarbers.some(barber => barber.id === booking.barber_id)
    ? booking.barber_id
    : activeBarbers[0]?.id || "";
  document.querySelector("#reschedule-booking-summary").textContent =
    `${booking.code} · ${getBookingDetails(booking).service}`;
  slotField.value = "";
  document.querySelector("#save-reschedule").disabled = true;
  document.querySelector("#reschedule-feedback").textContent = "";
  document.querySelector("#reschedule-dialog").showModal();
  loadRescheduleSlots();
}

async function init() {
  if (!supabase || !(await requireRole(["admin"]))) return;

  document.querySelector("#logout").addEventListener("click", logout);
  const { data, error } = await supabase.from("barbers").select("id,full_name,active").order("full_name");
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

  laneContainer.addEventListener("click", event => {
    const button = event.target.closest("[data-select-booking]");
    if (button) selectBooking(button.dataset.selectBooking);
  });
  laneScroll.addEventListener("scroll", scheduleSelectionMenuPosition, { passive: true });
  window.addEventListener("resize", scheduleSelectionMenuPosition);
  window.addEventListener("scroll", scheduleSelectionMenuPosition, true);
  document.querySelector("#close-selection").addEventListener("click", clearSelection);
  document.querySelector("#reschedule-booking").addEventListener("click", openRescheduleDialog);
  document.querySelector("#delete-booking").addEventListener("click", () => {
    if (selectedBookingId) deleteBooking(selectedBookingId);
  });
  document.querySelectorAll("[data-booking-status]").forEach(button => {
    button.addEventListener("click", () => updateBookingStatus(button.dataset.bookingStatus));
  });

  const rescheduleDialog = document.querySelector("#reschedule-dialog");
  document.querySelector("#close-reschedule").addEventListener("click", () => rescheduleDialog.close());
  document.querySelector("#cancel-reschedule").addEventListener("click", () => rescheduleDialog.close());
  document.querySelector("#reschedule-form").addEventListener("submit", saveReschedule);
  document.querySelector("#reschedule-date").addEventListener("change", loadRescheduleSlots);
  document.querySelector("#reschedule-barber").addEventListener("change", loadRescheduleSlots);
  document.querySelector("#reschedule-slot").addEventListener("change", event => {
    document.querySelector("#save-reschedule").disabled = !event.currentTarget.value;
  });

  document.querySelector("#previous-week").addEventListener("click", async () => {
    clearSelection();
    selectedDate = addDays(selectedDate, -7);
    renderWeek();
    await loadDay();
  });
  document.querySelector("#next-week").addEventListener("click", async () => {
    clearSelection();
    selectedDate = addDays(selectedDate, 7);
    renderWeek();
    await loadDay();
  });
  document.querySelector("#go-today").addEventListener("click", async () => {
    clearSelection();
    selectedDate = dateKeyInLaPaz(new Date());
    renderWeek();
    await loadDay();
  });
  dateInput.addEventListener("change", async () => {
    if (!dateInput.value) return;
    clearSelection();
    selectedDate = dateInput.value;
    renderWeek();
    await loadDay();
  });
  barberFilter.addEventListener("change", () => {
    clearSelection();
    const visibleCount = barberFilter.value === "all"
      ? dayBookings.length
      : dayBookings.filter(booking => booking.barber_id === barberFilter.value).length;
    document.querySelector("#calendar-count").textContent =
      `${visibleCount} ${visibleCount === 1 ? "reserva" : "reservas"}`;
    renderTimeline(dayBookings, openingHours, scheduleError);
  });
  weekStrip.addEventListener("click", async event => {
    const button = event.target.closest("[data-calendar-day]");
    if (!button) return;
    clearSelection();
    selectedDate = button.dataset.calendarDay;
    renderWeek();
    await loadDay();
  });
}

init();
