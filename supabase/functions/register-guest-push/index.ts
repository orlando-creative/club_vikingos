import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { isTrustedPushEndpoint, parseBrowserPushSubscription } from "../_shared/push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

Deno.serve(async request => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido" }), { status: 405, headers: corsHeaders });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "El cuerpo de la solicitud no es válido" }), { status: 400, headers: corsHeaders });
  }

  const bookingId = payload.booking_id;
  const guestToken = payload.guest_access_token;
  const subscription = parseBrowserPushSubscription(payload.subscription);
  const serializedSubscription = JSON.stringify(payload.subscription);
  if (
    typeof bookingId !== "string" ||
    typeof guestToken !== "string" ||
    guestToken.length > 64 ||
    !subscription ||
    !isTrustedPushEndpoint(subscription.endpoint) ||
    !serializedSubscription ||
    serializedSubscription.length > 8192
  ) {
    return new Response(JSON.stringify({ error: "Datos de suscripción no válidos" }), { status: 400, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Faltan las variables de servicio de Supabase");
    return new Response(JSON.stringify({ error: "El servicio de avisos no está configurado" }), { status: 500, headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: booking, error: bookingError } = await supabase
    .from("bookings")
    .select("id,client_id,starts_at,status")
    .eq("id", bookingId)
    .eq("guest_access_token", guestToken)
    .maybeSingle();

  if (bookingError) {
    console.error("No se pudo validar la reserva de invitado", bookingError.message);
    return new Response(JSON.stringify({ error: "No se pudo validar la reserva" }), { status: 500, headers: corsHeaders });
  }
  if (!booking) {
    return new Response(JSON.stringify({ error: "La reserva no es válida para esta suscripción" }), { status: 403, headers: corsHeaders });
  }
  const { data: client, error: clientError } = await supabase
    .from("clients")
    .select("profile_id")
    .eq("id", booking.client_id)
    .maybeSingle();
  if (clientError) {
    console.error("No se pudo validar el cliente de la reserva", clientError.message);
    return new Response(JSON.stringify({ error: "No se pudo validar la reserva" }), { status: 500, headers: corsHeaders });
  }
  if (client?.profile_id) {
    return new Response(JSON.stringify({ error: "La reserva no es válida para esta suscripción" }), { status: 403, headers: corsHeaders });
  }
  if (
    booking.starts_at <= new Date().toISOString() ||
    ["cancelled", "completed", "no_show"].includes(booking.status)
  ) {
    return new Response(JSON.stringify({ error: "Esta reserva ya no admite avisos" }), { status: 409, headers: corsHeaders });
  }

  const { error: saveError } = await supabase.from("push_subscriptions").upsert({
    profile_id: null,
    booking_id: booking.id,
    endpoint: subscription.endpoint,
    subscription
  }, { onConflict: "endpoint" });

  if (saveError) {
    console.error("No se pudo guardar la suscripción push", saveError.message);
    return new Response(JSON.stringify({ error: "No se pudo activar el aviso" }), { status: 500, headers: corsHeaders });
  }

  return new Response(JSON.stringify({ subscribed: true }), { status: 200, headers: corsHeaders });
});
