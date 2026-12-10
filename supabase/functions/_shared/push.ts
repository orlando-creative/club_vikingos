export type BrowserPushSubscription = {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
};

export function parseBrowserPushSubscription(value: unknown): BrowserPushSubscription | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const keys = candidate.keys;
  if (!keys || typeof keys !== "object") return null;
  const parsedKeys = keys as Record<string, unknown>;
  const p256dh = parsedKeys.p256dh;
  const auth = parsedKeys.auth;

  if (
    typeof candidate.endpoint !== "string" ||
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    p256dh.length < 20 ||
    auth.length < 8
  ) {
    return null;
  }

  let endpoint: URL;
  try {
    endpoint = new URL(candidate.endpoint);
  } catch {
    return null;
  }

  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) return null;

  return {
    endpoint: endpoint.toString(),
    expirationTime: typeof candidate.expirationTime === "number" ? candidate.expirationTime : null,
    keys: {
      p256dh,
      auth
    }
  };
}

export function isTrustedPushEndpoint(endpoint: string): boolean {
  const hostname = new URL(endpoint).hostname.toLowerCase();
  return hostname === "fcm.googleapis.com" ||
    hostname === "fcmregistrations.googleapis.com" ||
    hostname === "web.push.apple.com" ||
    hostname.endsWith(".push.services.mozilla.com") ||
    hostname.endsWith(".notify.windows.com");
}
