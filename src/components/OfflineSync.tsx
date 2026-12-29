"use client";

import { useEffect, useState } from "react";
import { syncOfflineData } from "@/lib/offline";

/**
 * Mantiene una copia del himnario en el dispositivo y avisa del estado de la conexión.
 * — Con internet: descarga/renueva el catálogo en segundo plano.
 * — Sin internet: muestra un aviso y la app sigue funcionando con la copia guardada.
 */
export default function OfflineSync() {
  const [online, setOnline] = useState(true);
  const [saved, setSaved] = useState<number | null>(null);

  useEffect(() => {
    setOnline(navigator.onLine);
    let timer: number | undefined;

    const sync = async (force = false) => {
      if (!navigator.onLine) return;
      const data = await syncOfflineData(force);
      if (data) {
        try {
          // Aviso solo la primera vez que se guarda en este dispositivo
          if (!window.localStorage.getItem("himnario:offline-listo")) {
            window.localStorage.setItem("himnario:offline-listo", "1");
            setSaved(data.songs.length);
            timer = window.setTimeout(() => setSaved(null), 6000);
          }
        } catch { /* sin almacenamiento */ }
      }
    };

    const goOnline = () => { setOnline(true); sync(); };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    sync();
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (online && saved === null) return null;
  return (
    <div
      role="status"
      className={`fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg ${
        online ? "bg-oro-500 text-navy-950" : "bg-navy-900 text-marfil border border-oro-500/60"
      }`}
    >
      {online
        ? `✓ Himnario guardado para usar sin conexión (${saved} canciones)`
        : "Sin conexión · usando el himnario guardado en este dispositivo"}
    </div>
  );
}
