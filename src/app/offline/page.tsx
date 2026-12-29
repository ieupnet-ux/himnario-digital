import OfflineReader from "@/components/OfflineReader";

export const metadata = { title: "Himnario sin conexión" };

/**
 * El service worker devuelve esta página cuando no hay internet y la pantalla pedida
 * no estaba guardada. El lector muestra la canción o la biblioteca desde el dispositivo.
 */
export default function OfflinePage() {
  return <OfflineReader />;
}
