import { supabase } from "./supabase.js";

function decodeApplicationKey(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function enableBrowserPush(guestBooking = null) {
  const config = window.CLUB_CONFIG;
  if (!config?.webPushPublicKey) {
    throw new Error("Falta configurar la clave pública Web Push en assets/js/config.js.");
  }
  if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("Este navegador no admite notificaciones push o requiere HTTPS.");
  }
  if (!supabase) throw new Error("Supabase no está configurado.");

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Permite las notificaciones en la configuración de tu navegador para recibir avisos.");
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const profileId = sessionData.session?.user.id || null;
  if (!profileId && (!guestBooking?.bookingId || !guestBooking?.guestAccessToken)) {
    throw new Error("Inicia sesión o activa los avisos desde la confirmación de tu reserva.");
  }

  const registration = await navigator.serviceWorker.register("/service-worker.js", { scope: "/" });
  const subscription = await registration.pushManager.getSubscription() ||
    await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationKey(config.webPushPublicKey)
    });
  const subscriptionData = subscription.toJSON();

  if (profileId) {
    const { error } = await supabase.from("push_subscriptions").upsert({
      profile_id: profileId,
      booking_id: null,
      endpoint: subscriptionData.endpoint,
      subscription: subscriptionData
    }, { onConflict: "endpoint" });
    if (error) throw error;
    return;
  }

  const { error } = await supabase.functions.invoke("register-guest-push", {
    body: {
      booking_id: guestBooking.bookingId,
      guest_access_token: guestBooking.guestAccessToken,
      subscription: subscriptionData
    }
  });
  if (error) throw error;
}
