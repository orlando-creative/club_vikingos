const installButton = document.createElement("button");
let deferredInstallPrompt = null;
const isIosPlatform = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isIosDevice = isIosPlatform && !navigator.standalone;

installButton.type = "button";
installButton.className = "pwa-install-button";
installButton.setAttribute("aria-label", "Instalar Club Vikingos como aplicación");
installButton.innerHTML = '<span aria-hidden="true">↓</span><span>Instalar app</span>';
installButton.hidden = !isIosDevice;
document.body.appendChild(installButton);

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installButton.hidden = false;
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installButton.hidden = true;
});

installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    if (isIosDevice) window.alert("En Safari, toca Compartir y elige «Añadir a pantalla de inicio».");
    return;
  }

  const prompt = deferredInstallPrompt;
  deferredInstallPrompt = null;
  await prompt.prompt();
  await prompt.userChoice;
  installButton.hidden = true;
});

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  const registerWorker = () => {
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" })
      .catch(error => console.error("No se pudo registrar la aplicación sin conexión.", error));
  };
  if (document.readyState === "complete") registerWorker();
  else window.addEventListener("load", registerWorker, { once: true });
}
