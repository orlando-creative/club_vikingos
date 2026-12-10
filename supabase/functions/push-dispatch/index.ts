import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { isTrustedPushEndpoint, parseBrowserPushSubscription, type BrowserPushSubscription } from "../_shared/push.ts";

type PushJob = {
  id: string;
  booking_id: string;
  recipient_profile_id: string | null;
  title: string;
  message: string;
  target_url: string;
  attempts: number;
};

function response(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

Deno.serve(async request => {
  if (request.method !== "POST") return response(405, { error: "Método no permitido" });

  const cronSecret = Deno.env.get("PUSH_CRON_SECRET");
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return response(401, { error: "No autorizado" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT");
  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
    console.error("Faltan secretos requeridos para enviar avisos push");
    return response(500, { error: "El servicio de avisos no está configurado" });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const retryJob = async (job: PushJob, errorMessage: string) => {
    const attempts = job.attempts + 1;
    const stopRetrying = attempts >= 8;
    const retrySeconds = Math.min(3600, 30 * (2 ** Math.min(attempts, 6)));
    const { error } = await supabase.from("push_notification_jobs").update({
      attempts,
      last_error: errorMessage.slice(0, 500),
      scheduled_at: stopRetrying
        ? new Date().toISOString()
        : new Date(Date.now() + retrySeconds * 1000).toISOString(),
      cancelled_at: stopRetrying ? new Date().toISOString() : null
    }).eq("id", job.id);
    if (error) console.error("No se pudo actualizar el reintento de aviso", job.id, error.message);
  };
  const { data: jobs, error: jobsError } = await supabase
    .from("push_notification_jobs")
    .select("id,booking_id,recipient_profile_id,title,message,target_url,attempts")
    .is("sent_at", null)
    .is("cancelled_at", null)
    .lte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(50);

  if (jobsError) {
    console.error("No se pudieron leer los avisos pendientes", jobsError.message);
    return response(500, { error: "No se pudieron consultar los avisos pendientes" });
  }

  let sent = 0;
  let retried = 0;
  for (const job of (jobs || []) as PushJob[]) {
    let subscriptionQuery = supabase.from("push_subscriptions").select("id,endpoint,subscription");
    subscriptionQuery = job.recipient_profile_id
      ? subscriptionQuery.eq("profile_id", job.recipient_profile_id).is("booking_id", null)
      : subscriptionQuery.eq("booking_id", job.booking_id).is("profile_id", null);

    const { data: subscriptions, error: subscriptionsError } = await subscriptionQuery;
    if (subscriptionsError) {
      console.error("No se pudieron consultar las suscripciones", job.id, subscriptionsError.message);
      await retryJob(job, subscriptionsError.message);
      retried += 1;
      continue;
    }

    const validSubscriptions: Array<{ id: string; subscription: BrowserPushSubscription }> = [];
    for (const row of subscriptions || []) {
      const parsed = parseBrowserPushSubscription(row.subscription);
      if (!parsed || parsed.endpoint !== row.endpoint || !isTrustedPushEndpoint(parsed.endpoint)) {
        const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
        if (deleteError) console.error("No se pudo eliminar una suscripción inválida", row.id, deleteError.message);
        continue;
      }
      validSubscriptions.push({ id: row.id, subscription: parsed });
    }

    if (!validSubscriptions.length) {
      const { error: markError } = await supabase.from("push_notification_jobs").update({
        sent_at: new Date().toISOString(),
        last_error: subscriptions?.length ? "Suscripción inválida eliminada" : "No había navegador suscrito"
      }).eq("id", job.id);
      if (markError) console.error("No se pudo cerrar el aviso sin destinatarios", job.id, markError.message);
      continue;
    }

    let delivered = 0;
    let lastError = "";
    for (const entry of validSubscriptions) {
      try {
        await webpush.sendNotification(entry.subscription, JSON.stringify({
          title: job.title,
          body: job.message,
          data: { url: job.target_url }
        }));
        delivered += 1;
      } catch (error) {
        const statusCode = typeof error === "object" && error !== null && "statusCode" in error
          ? Number(error.statusCode)
          : 0;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", entry.id);
          if (deleteError) console.error("No se pudo quitar una suscripción vencida", entry.id, deleteError.message);
        } else {
          lastError = error instanceof Error ? error.message : "Error desconocido al enviar el aviso";
          console.error("Falló el envío push", job.id, lastError);
        }
      }
    }

    if (delivered > 0) {
      const { error: markError } = await supabase.from("push_notification_jobs").update({
        sent_at: new Date().toISOString(),
        last_error: lastError || null
      }).eq("id", job.id);
      if (markError) console.error("No se pudo marcar el aviso como enviado", job.id, markError.message);
      else sent += 1;
    } else if (lastError) {
      await retryJob(job, lastError);
      retried += 1;
    } else {
      const { error: markError } = await supabase.from("push_notification_jobs").update({
        sent_at: new Date().toISOString(),
        last_error: "No hay suscripciones activas"
      }).eq("id", job.id);
      if (markError) console.error("No se pudo cerrar el aviso sin suscripciones activas", job.id, markError.message);
    }
  }

  return response(200, { processed: jobs?.length || 0, sent, retried });
});
