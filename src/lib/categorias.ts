import type { Song } from "./types";

/** Valor especial (y ruta /categorias/sin-categoria) para las canciones sin categoría asignada. */
export const SIN_CATEGORIA = "sin-categoria";

/** Todas las categorías de una canción (compatible con canciones que solo traen la principal). */
export function songCategories(song: Song): { name: string; slug: string }[] {
  if (song.categories && song.categories.length > 0) return song.categories;
  return song.category_slug ? [{ name: song.category, slug: song.category_slug }] : [];
}
