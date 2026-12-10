import { supabase } from "./supabase.js";

export async function createBooking(payload) {
  if (!supabase) throw new Error("Supabase no está configurado");
  const { data, error } = await supabase.rpc("create_booking_with_push", {
    p_service_id: payload.serviceId,
    p_barber_id: payload.barberId,
    p_starts_at: payload.startsAt,
    p_full_name: payload.fullName,
    p_phone: payload.phone,
    p_email: payload.email || null,
    p_payment_method: payload.paymentMethod,
    p_notes: payload.notes || null
  });
  if (error) throw error;
  return data;
}
