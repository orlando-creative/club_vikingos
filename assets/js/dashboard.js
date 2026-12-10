const shell = document.querySelector(".dashboard-shell");
const sidebar = shell?.querySelector(".sidebar");
const main = shell?.querySelector(".dashboard-main");
const topbar = shell?.querySelector(".topbar");

if (sidebar && main && topbar) {
  const nav = sidebar.querySelector(".sidebar-nav");
  const iconShapes = {
    "index.html": '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    "clientes.html": '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    "barberos.html": '<circle cx="12" cy="12" r="9"/><path d="M8 15h8M9 10h.01M15 10h.01"/>',
    "servicios.html": '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.1 8.1 11.8 11.8M14 6l6-6M8.1 15.9 20 4"/>',
    "galeria.html": '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    "reservas.html": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18m-13 5 2 2 4-4"/>',
    "pagos.html": '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M7 15h4"/>',
    "reportes.html": '<path d="M3 3v18h18M8 16v-4m5 4V7m5 9v-7"/>',
    "configuracion.html": '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z"/>',
    "calendario.html": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>'
  };
  const menuQuery = window.matchMedia("(max-width: 700px)");
  const normalizePath = path =>
    path.replace(/\/index(?:\.html)?$/i, "").replace(/\.html$/i, "").replace(/\/+$/, "") || "/";
  const toggle = document.createElement("button");
  const closeButton = document.createElement("button");
  const backdrop = document.createElement("button");

  sidebar.id = "dashboard-sidebar";
  sidebar.setAttribute("aria-label", "Navegación del panel");

  toggle.type = "button";
  toggle.className = "dashboard-menu-toggle";
  toggle.setAttribute("aria-controls", sidebar.id);
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "Abrir navegación");
  toggle.innerHTML = '<span></span><span></span><span></span>';
  topbar.prepend(toggle);

  closeButton.type = "button";
  closeButton.className = "dashboard-menu-close";
  closeButton.setAttribute("aria-label", "Cerrar menú");
  closeButton.textContent = "×";
  sidebar.appendChild(closeButton);

  backdrop.type = "button";
  backdrop.className = "dashboard-backdrop";
  backdrop.setAttribute("aria-label", "Cerrar menú");
  shell.insertBefore(backdrop, sidebar);

  function setMenuOpen(open, restoreFocus) {
    document.body.classList.toggle("dashboard-menu-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Cerrar navegación" : "Abrir navegación");
    sidebar.inert = menuQuery.matches && !open;
    main.inert = menuQuery.matches && open;

    if (open) closeButton.focus();
    else if (restoreFocus) toggle.focus();
  }

  nav?.querySelectorAll("a").forEach(link => {
    const linkPath = new URL(link.href, window.location.href).pathname;
    const isCurrentPage = normalizePath(linkPath) === normalizePath(window.location.pathname);
    const fileName = new URL(link.href, window.location.href).pathname.split("/").pop();
    link.classList.toggle("active", isCurrentPage);
    if (isCurrentPage) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
    if (!link.querySelector("i, svg") && iconShapes[fileName]) {
      const icon = document.createElement("span");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.className = "sidebar-nav-icon";
      icon.setAttribute("aria-hidden", "true");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("focusable", "false");
      svg.innerHTML = iconShapes[fileName];
      icon.appendChild(svg);
      link.prepend(icon);
    }
    link.addEventListener("click", () => setMenuOpen(false));
  });

  nav?.querySelectorAll("button").forEach(button => {
    if (button.id === "logout" && !button.querySelector("i, svg")) {
      const icon = document.createElement("span");
      icon.className = "sidebar-nav-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M10 17l5-5-5-5M15 12H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/></svg>';
      button.prepend(icon);
    }
    button.addEventListener("click", () => setMenuOpen(false));
  });

  toggle.addEventListener("click", () => {
    setMenuOpen(toggle.getAttribute("aria-expanded") !== "true");
  });
  closeButton.addEventListener("click", () => setMenuOpen(false, true));
  backdrop.addEventListener("click", () => setMenuOpen(false, true));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.body.classList.contains("dashboard-menu-open")) {
      setMenuOpen(false, true);
    }
  });
  const handleMenuBreakpoint = event => {
    if (!event.matches) setMenuOpen(false);
    else {
      sidebar.inert = true;
      main.inert = false;
    }
  };
  if (typeof menuQuery.addEventListener === "function") {
    menuQuery.addEventListener("change", handleMenuBreakpoint);
  } else {
    menuQuery.addListener(handleMenuBreakpoint);
  }
  sidebar.inert = menuQuery.matches;
  main.inert = false;
}
