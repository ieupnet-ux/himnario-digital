"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SearchLibrary from "@/components/SearchLibrary";
import FavoritesStrip from "@/components/FavoritesStrip";
import SongViewer from "@/components/SongViewer";
import { loadOfflineData, syncOfflineData, type OfflineData } from "@/lib/offline";

/**
 * Dirección que pidió el usuario. El service worker responde con la página /offline
 * cuando no hay conexión; se guarda aquí, antes de que la app la reescriba, para saber
 * qué quería abrir (una canción, la biblioteca, favoritos…).
 */
const REQUESTED_PATH = typeof window !== "undefined" ? decodeURIComponent(window.location.pathname) : "/offline";

/** Lector sin conexión: muestra el himnario guardado en el dispositivo. */
export default function OfflineReader() {
  const [data, setData] = useState<OfflineData | null>(null);
  const [state, setState] = useState<"loading" | "empty" | "ready">("loading");

  useEffect(() => {
    let alive = true;
    (async () => {
      let d = await loadOfflineData();
      if (!d && navigator.onLine) d = await syncOfflineData(true);
      if (!alive) return;
      setData(d);
      setState(d ? "ready" : "empty");
    })();
    return () => { alive = false; };
  }, []);

  if (state === "loading") {
    return <p className="mx-auto max-w-3xl px-4 py-16 text-center text-navy-500 dark:text-navy-300">Cargando el himnario guardado…</p>;
  }

  if (state === "empty" || !data) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-semibold">Sin conexión</h1>
        <p className="mt-3 text-navy-500 dark:text-navy-300">
          Todavía no se guardó el himnario en este dispositivo. Conectate a internet una vez y abrí la
          aplicación: se descarga solo y después funciona sin señal.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-6 py-3"
        >
          Reintentar
        </button>
      </div>
    );
  }

  const { songs, categories, syncedAt } = data;
  const when = new Date(syncedAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
  const notice = (
    <p className="mb-4 rounded-lg border border-oro-500/40 bg-oro-500/10 px-3 py-2 text-xs text-navy-700 dark:text-navy-100">
      Versión sin conexión · himnario guardado el {when}. Se actualiza solo cuando hay internet.
    </p>
  );

  // --- Canción: /cancion/<slug | número | id> ---
  const songMatch = REQUESTED_PATH.match(/^\/cancion\/([^/]+)/);
  if (songMatch) {
    const param = songMatch[1];
    const song =
      songs.find((s) => s.slug === param) ??
      (/^\d+$/.test(param) ? songs.find((s) => s.number === Number(param)) : undefined) ??
      songs.find((s) => s.id === param);
    if (!song) {
      return (
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <h1 className="font-display text-2xl font-semibold">Canción no disponible sin conexión</h1>
          <p className="mt-3 text-navy-500 dark:text-navy-300">No está en la copia guardada de este dispositivo.</p>
          <Link href="/biblioteca" className="mt-5 inline-block font-semibold text-oro-600 dark:text-oro-400 hover:underline">
            Ir a la biblioteca →
          </Link>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        {notice}
        <header className="flex items-start gap-5">
          <span className="medallon h-16 w-16 sm:h-20 sm:w-20 text-2xl sm:text-3xl shrink-0">{song.number}</span>
          <div className="min-w-0">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold leading-tight">{song.title}</h1>
            <p className="mt-1 text-navy-500 dark:text-navy-300">
              {song.author}{song.year ? ` · ${song.year}` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-navy-900 text-oro-300 px-3 py-1">Tono original: {song.key}</span>
              {(song.categories && song.categories.length > 0
                ? song.categories
                : [{ name: song.category, slug: song.category_slug }]
              ).map((c) => (
                <span key={c.slug || c.name} className="rounded-full bg-navy-50 dark:bg-navy-800 px-3 py-1">{c.name}</span>
              ))}
            </div>
          </div>
        </header>
        {song.notes && (
          <p className="mt-5 rounded-xl bg-oro-500/10 border border-oro-500/30 px-4 py-3 text-sm">
            <strong className="text-oro-600 dark:text-oro-400">Notas musicales: </strong>{song.notes}
          </p>
        )}
        <div className="mt-6">
          <SongViewer song={song} />
        </div>
      </div>
    );
  }

  // --- Favoritos / historial ---
  if (/^\/(favoritos|historial)/.test(REQUESTED_PATH)) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        {notice}
        <h1 className="filete font-display text-3xl font-semibold">Tus favoritos</h1>
        <div className="mt-6"><FavoritesStrip songs={songs} mode="favoritos" /></div>
        <h2 className="filete font-display text-2xl font-semibold mt-12">Historial reciente</h2>
        <div className="mt-4"><FavoritesStrip songs={songs} mode="historial" /></div>
      </div>
    );
  }

  // --- Biblioteca (y cualquier otra página): búsqueda en el himnario guardado ---
  const catMatch = REQUESTED_PATH.match(/^\/categorias\/([^/]+)/);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {notice}
      <h1 className="filete font-display text-3xl font-semibold">Biblioteca de canciones</h1>
      <div className="mt-6">
        <SearchLibrary songs={songs} categories={categories} initialCategory={catMatch?.[1] ?? ""} />
      </div>
    </div>
  );
}
