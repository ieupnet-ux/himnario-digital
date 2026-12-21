"use client";

import { useEffect, useMemo, useState } from "react";
import SongCard from "./SongCard";
import { ALL_KEYS, toAmericanNotation, toNotation } from "@/lib/chords";
import { SIN_CATEGORIA, songCategories } from "@/lib/categorias";
import type { Category, Song } from "@/lib/types";

/** Normaliza texto para buscar sin distinguir mayúsculas ni acentos. */
function norm(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Raíz de una tonalidad (acepta Do Re Mi o C D E): "Rem" → "D", "Sib" → "A#", "Dm" → "D". */
const ENHARMONIC: Record<string, string> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#" };
function keyRoot(k: string): string {
  const m = toAmericanNotation((k || "").trim()).match(/^[A-G][#b]?/);
  if (!m) return "";
  return ENHARMONIC[m[0]] ?? m[0];
}

const SEMITONE: Record<string, number> = {
  C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11,
};

type SortKey = "number" | "number-desc" | "title" | "title-desc" | "key" | "author" | "category" | "recent" | "views";

const SORT_OPTIONS: [SortKey, string][] = [
  ["number", "Número (menor a mayor)"],
  ["number-desc", "Número (mayor a menor)"],
  ["title", "Título (A → Z)"],
  ["title-desc", "Título (Z → A)"],
  ["key", "Tonalidad (Do → Si)"],
  ["author", "Autor (A → Z)"],
  ["category", "Temática (A → Z)"],
  ["recent", "Más recientes"],
  ["views", "Más vistas"],
];

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

interface Props {
  songs: Song[];
  categories: Category[];
  initialCategory?: string;
}

/** Biblioteca con búsqueda instantánea por título, autor, número, temática y tonalidad. */
export default function SearchLibrary({ songs, categories, initialCategory = "" }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(initialCategory);
  const [key, setKey] = useState("");
  const [author, setAuthor] = useState("");
  const [sort, setSort] = useState<SortKey>("number");

  // El buscador de la portada llega con ?q=… → precargar la búsqueda
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("q");
      if (q) setQuery(q);
    } catch {
      /* sin acceso a la URL: se ignora */
    }
  }, []);

  const authors = useMemo(() => Array.from(new Set(songs.map((s) => s.author))).sort(), [songs]);

  const results = useMemo(() => {
    const q = norm(query.trim());
    const filtered = songs.filter((s) => {
      if (category) {
        const cats = songCategories(s);
        if (category === SIN_CATEGORIA ? cats.length > 0 : !cats.some((c) => c.slug === category)) return false;
      }
      if (key && keyRoot(s.key) !== keyRoot(key)) return false;
      if (author && s.author !== author) return false;
      if (!q) return true;
      // Si escriben solo dígitos, buscar por número de himno
      if (/^\d+$/.test(q)) return String(s.number) === q || String(s.number).startsWith(q);
      return norm(s.title).includes(q) || norm(s.author).includes(q) || norm(s.lyrics).includes(q);
    });

    const byNumber = (a: Song, b: Song) => a.number - b.number;
    const keyOrder = (s: Song) => SEMITONE[keyRoot(s.key)] ?? 99;
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sort) {
        case "number-desc": return b.number - a.number;
        case "title": return collator.compare(a.title, b.title) || byNumber(a, b);
        case "title-desc": return collator.compare(b.title, a.title) || byNumber(a, b);
        case "key": return keyOrder(a) - keyOrder(b) || collator.compare(a.title, b.title);
        case "author": return collator.compare(a.author, b.author) || collator.compare(a.title, b.title);
        case "category": return collator.compare(a.category, b.category) || byNumber(a, b);
        case "recent": return (b.created_at ?? "").localeCompare(a.created_at ?? "") || b.number - a.number;
        case "views": return (b.views ?? 0) - (a.views ?? 0) || byNumber(a, b);
        default: return byNumber(a, b);
      }
    });
    return sorted;
  }, [songs, query, category, key, author, sort]);

  return (
    <div>
      <div className="rounded-2xl bg-white dark:bg-navy-900 border border-navy-100 dark:border-navy-800 p-4 shadow-card">
        <label htmlFor="buscador" className="sr-only">
          Buscar canción
        </label>
        <input
          id="buscador"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por título, autor, número o frase de la letra…"
          className="w-full rounded-xl border border-navy-200 dark:border-navy-700 bg-marfil dark:bg-navy-800 px-4 py-3 text-lg outline-none focus:border-oro-500"
          autoComplete="off"
        />
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filtrar por temática"
            className="rounded-lg border border-navy-200 dark:border-navy-700 bg-marfil dark:bg-navy-800 px-3 py-2"
          >
            <option value="">Todas las temáticas</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
            <option value={SIN_CATEGORIA}>Sin categoría</option>
          </select>
          <select
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            aria-label="Filtrar por autor"
            className="rounded-lg border border-navy-200 dark:border-navy-700 bg-marfil dark:bg-navy-800 px-3 py-2"
          >
            <option value="">Todos los autores</option>
            {authors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="Filtrar por tonalidad"
            className="rounded-lg border border-navy-200 dark:border-navy-700 bg-marfil dark:bg-navy-800 px-3 py-2"
          >
            <option value="">Todas las tonalidades</option>
            {ALL_KEYS.map((k) => (
              <option key={k} value={k}>
                Tono {toNotation(k, "latin")} · {k}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            aria-label="Ordenar canciones"
            className="rounded-lg border border-navy-200 dark:border-navy-700 bg-marfil dark:bg-navy-800 px-3 py-2"
          >
            {SORT_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>
                Ordenar: {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <p className="mt-4 text-sm text-navy-500 dark:text-navy-300" aria-live="polite">
        {results.length === 1 ? "1 canción encontrada" : `${results.length} canciones encontradas`}
      </p>

      <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
        {results.map((s) => (
          <SongCard key={s.id} song={s} />
        ))}
      </div>

      {results.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-navy-200 dark:border-navy-700 p-10 text-center text-navy-500 dark:text-navy-300">
          No hay canciones que coincidan. Probá con otra palabra o quitá los filtros.
        </div>
      )}
    </div>
  );
}
