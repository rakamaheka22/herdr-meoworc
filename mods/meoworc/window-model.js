// The window buttons the top bar draws where the system draws none (Windows; also Linux). No imports, so Node can test it.

/** `[]` when the system draws the window's buttons itself (macOS, or a system title bar). */
export function windowButtons(w) {
  if (!w?.buttons) return [];
  return [
    { id: "window-minimize", label: "Minimize", icon: "win-min", action: "window.minimize" },
    { id: "window-maximize", label: w.maximized ? "Restore" : "Maximize", icon: w.maximized ? "win-restore" : "win-max", action: "window.maximize" },
    { id: "window-close", label: "Close", icon: "win-close", action: "window.close" },
  ];
}
