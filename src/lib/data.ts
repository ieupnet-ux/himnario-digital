import { DEMO_CATEGORIES, DEMO_SONGS } from "./demo-songs";
import { getServerSupabase, supabaseEnabled } from "./supabase";
import type { Category, Song } from "./types";

/**
 * Capa de datos.
 * Si Supabase está configurado (.env.local) lee de la base de datos;
 * si no, usa los 20 himnos de demostración para que el proyecto
 * funcione de inmediato tras `npm install && npm run dev`.
 */

// "categories!category_id" desambigua la categoría principal cuando existe la tabla puente song_categories
const SONG_FIELDS =
  "id, number, title, slug, year, key, lyrics, notes, media_url, views, created_at, authors(name), categories!category_id(name, slug)";
const SONG_SELECT = `${SONG_FIELDS}, song_categories(categories(name, slug))`;
/** Con tonos alternativos (requiere la migración 2026-12-31-tonos-alternativos.sql). */
const SONG_SELECT_ALT = `${SONG_SELECT}, alt_keys`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSong(row: any): Song {
  const principal = row.categories ? { name: row.categories.name as string, slug: row.categories.slug as string } : null;
  const extra: { name: string; slug: string }[] = (row.song_categories ?? [])
    .map((sc: { categories: { name: string; slug: string } | null }) => sc.categories)
    .filter(Boolean);
  // La principal primero y sin repetidos
  const all = [...(principal ? [principal] : []), ...extra].filter(
    (c, i, arr) => arr.findIndex((x) => x.slug === c.slug) === i
  );
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    slug: row.slug,
    author: row.authors?.name ?? "Anónimo",
    year: row.year,
    category: all[0]?.name ?? "Sin categoría",
    category_slug: all[0]?.slug ?? "",
    categories: all,
    key: row.key,
    alt_keys: Array.isArray(row.alt_keys) ? row.alt_keys : [],
    lyrics: row.lyrics,
    notes: row.notes,
    media_url: row.media_url,
    views: row.views ?? 0,
    created_at: row.created_at,
  };
}

export async function getAllSongs(): Promise<Song[]> {
  if (supabaseEnabled) {
    const sb = getServerSupabase()!;
    const withAlt = await sb.from("songs").select(SONG_SELECT_ALT).order("number");
    if (!withAlt.error && withAlt.data) return withAlt.data.map(mapSong);
    const full = await sb.from("songs").select(SONG_SELECT).order("number");
    if (!full.error && full.data) return full.data.map(mapSong);
    // Si todavía no se ejecutó la migración de categorías múltiples, se usa la consulta anterior
    const basic = await sb.from("songs").select(SONG_FIELDS).order("number");
    if (!basic.error && basic.data) return basic.data.map(mapSong);
  }
  return [...DEMO_SONGS].sort((a, b) => a.number - b.number);
}

export async function getSongBySlug(slug: string): Promise<Song | null> {
  if (supabaseEnabled) {
    const sb = getServerSupabase()!;
    const withAlt = await sb.from("songs").select(SONG_SELECT_ALT).eq("slug", slug).maybeSingle();
    if (withAlt.data) return mapSong(withAlt.data);
    const full = await sb.from("songs").select(SONG_SELECT).eq("slug", slug).maybeSingle();
    if (full.data) return mapSong(full.data);
    const basic = await sb.from("songs").select(SONG_FIELDS).eq("slug", slug).maybeSingle();
    if (basic.data) return mapSong(basic.data);
    return null;
  }
  return DEMO_SONGS.find((s) => s.slug === slug) ?? null;
}

export async function getCategories(): Promise<Category[]> {
  if (supabaseEnabled) {
    const sb = getServerSupabase()!;
    const { data, error } = await sb.from("categories").select("id, name, slug, description").order("name");
    if (!error && data) return data as Category[];
  }
  return DEMO_CATEGORIES;
}

export async function getRecentSongs(limit = 6): Promise<Song[]> {
  const songs = await getAllSongs();
  return [...songs]
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "") || b.number - a.number)
    .slice(0, limit);
}

export async function getPopularSongs(limit = 6): Promise<Song[]> {
  const songs = await getAllSongs();
  return [...songs].sort((a, b) => b.views - a.views).slice(0, limit);
}
