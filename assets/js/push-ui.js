import { supabase } from "./supabase.js";
import { enableBrowserPush } from "./push.js";
import { showToast } from "./utils.js";

const host = document.querySelector(".topbar") || document.querySelector(".nav-links");

if (host && supabase) {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    showToast(error.message, "error");
  } else if (data.session) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline dashboard-push-button";
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span>Activar avisos</span>';
    host.appendChild(button);

    button.addEventListener("click", async () => {
      const label = button.querySelector("span");
      button.disabled = true;
      label.textContent = "Activando...";
      let enabled = false;
      try {
        await enableBrowserPush();
        label.textContent = "Avisos activos";
        enabled = true;
        showToast("Avisos del navegador activados");
      } catch (pushError) {
        label.textContent = "Activar avisos";
        const message = pushError instanceof Error
          ? pushError.message
          : pushError && typeof pushError === "object" && "message" in pushError
            ? String(pushError.message)
            : String(pushError);
        showToast(message, "error");
      } finally {
        button.disabled = enabled;
      }
    });
  }
}
