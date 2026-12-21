"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase";

interface Row {
  id: string;
  number: number;
  title: string;
  slug: string;
  key: string;
  song_categories?: { category_id: string; categories: { name: string } | null }[];
}
interface Cat { id: string; name: string }

/** Divide una lista en tandas para no armar direcciones demasiado largas. */
function chunk<T>(list: T[], size = 40): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Listado administrativo: filtrar, editar, eliminar y asignar categorías en bloque. */
export default function AdminCanciones() {
  const [rows, setRows] = useState<Row[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [q, setQ] = useState("");
  const [filterCat, setFilterCat] = useState(""); // "" = todas · "none" = sin categoría · id
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkCat, setBulkCat] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [migrated, setMigrated] = useState(true);

  async function load() {
    const sb = getBrowserSupabase();
    if (!sb) { setMsg("Supabase no está configurado."); return; }
    const { data: c } = await sb.from("categories").select("id, name").order("name");
    setCats((c as Cat[]) ?? []);

    const full = await sb.from("songs")
      .select("id, number, title, slug, key, song_categories(category_id, categories(name))").order("number");
    if (!full.error) { setMigrated(true); setRows((full.data as unknown as Row[]) ?? []); return; }

    // Plan B: todavía no se ejecutó la migración de categorías múltiples
    setMigrated(false);
    const basic = await sb.from("songs").select("id, number, title, slug, key, categories!category_id(id, name)").order("number");
    if (basic.error) {
      setMsg(`No se pudieron cargar las canciones: ${basic.error.message}`);
      setRows([]);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setRows((basic.data as any[]).map((r) => ({
      id: r.id, number: r.number, title: r.title, slug: r.slug, key: r.key,
      song_categories: r.categories ? [{ category_id: r.categories.id, categories: { name: r.categories.name } }] : [],
    })));
  }
  useEffect(() => { load(); }, []);

  async function remove(row: Row) {
    if (!confirm(`¿Eliminar definitivamente el himno ${row.number} — "${row.title}"?`)) return;
    const sb = getBrowserSupabase()!;
    const { error } = await sb.from("songs").delete().eq("id", row.id);
    if (error) setMsg(`No se pudo eliminar: ${error.message}`);
    else { setMsg(`Se eliminó "${row.title}".`); load(); }
  }

  const filtered = useMemo(() => rows.filter((r) => {
    const ql = q.toLowerCase();
    if (q && !r.title.toLowerCase().includes(ql) && String(r.number) !== q) return false;
    const ids = (r.song_categories ?? []).map((c) => c.category_id);
    if (filterCat === "none") return ids.length === 0;
    if (filterCat) return ids.includes(filterCat);
    return true;
  }), [rows, q, filterCat]);

  const allSelected = filtered.length > 0 && filtered.every((r) => selected.has(r.id));
  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) filtered.forEach((r) => next.delete(r.id));
      else filtered.forEach((r) => next.add(r.id));
      return next;
    });
  }
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  /** Agrega la categoría elegida a todas las canciones marcadas. */
  async function bulkAdd() {
    if (!bulkCat || selected.size === 0) return;
    setBusy(true);
    const sb = getBrowserSupabase()!;
    const ids = [...selected];
    let failed = "";
    for (const part of chunk(ids)) {
      // La categoría principal de las que no tienen ninguna (el sistema la registra también en la tabla de categorías)
      const a = await sb.from("songs").update({ category_id: bulkCat }).in("id", part).is("category_id", null);
      if (a.error) { failed = a.error.message; break; }
      if (migrated) {
        const b = await sb.from("song_categories")
          .upsert(part.map((song_id) => ({ song_id, category_id: bulkCat })), { onConflict: "song_id,category_id", ignoreDuplicates: true });
        if (b.error) { failed = b.error.message; break; }
      }
    }
    setBusy(false);
    const name = cats.find((c) => c.id === bulkCat)?.name ?? "";
    setMsg(failed ? `No se pudo asignar: ${failed}` : `Se agregó «${name}» a ${ids.length} canciones.`);
    if (!failed) setSelected(new Set());
    load();
  }

  /** Quita la categoría elegida de todas las canciones marcadas. */
  async function bulkRemove() {
    if (!bulkCat || selected.size === 0 || !migrated) return;
    setBusy(true);
    const sb = getBrowserSupabase()!;
    const ids = [...selected];
    let failed = "";
    for (const part of chunk(ids)) {
      const d = await sb.from("song_categories").delete().in("song_id", part).eq("category_id", bulkCat);
      if (d.error) { failed = d.error.message; break; }
      // Si era la principal, pasa a ser otra de las que quedan (o ninguna)
      const { data: affected } = await sb.from("songs")
        .select("id, song_categories(category_id)").in("id", part).eq("category_id", bulkCat);
      for (const s of (affected ?? []) as unknown as { id: string; song_categories: { category_id: string }[] }[]) {
        const next = s.song_categories?.[0]?.category_id ?? null;
        await sb.from("songs").update({ category_id: next }).eq("id", s.id);
      }
    }
    setBusy(false);
    const name = cats.find((c) => c.id === bulkCat)?.name ?? "";
    setMsg(failed ? `No se pudo quitar: ${failed}` : `Se quitó «${name}» de ${ids.length} canciones.`);
    if (!failed) setSelected(new Set());
    load();
  }

  const field = "rounded-lg border border-navy-200 dark:border-navy-700 bg-white dark:bg-navy-800 px-3 py-2.5";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Filtrar por título o número…" aria-label="Filtrar canciones"
          className={`flex-1 min-w-[220px] ${field}`}
        />
        <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} aria-label="Filtrar por categoría" className={field}>
          <option value="">Todas las categorías</option>
          <option value="none">Sin categoría</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <Link href="/admin/canciones/nueva" className="rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-5 py-2.5">
          + Nueva canción
        </Link>
      </div>

      {!migrated && (
        <p className="mt-3 rounded-lg border border-oro-500/40 bg-oro-500/10 px-3 py-2 text-sm" role="status">
          Para asignar varias categorías por canción ejecutá <code className="font-mono">supabase/migrations/2026-12-21-categorias-multiples.sql</code> en
          el SQL Editor de Supabase.
        </p>
      )}
      {msg && <p className="mt-3 text-sm text-oro-600 dark:text-oro-400" role="status">{msg}</p>}

      {selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-oro-500/40 bg-oro-500/10 px-4 py-3">
          <span className="text-sm font-semibold">{selected.size} seleccionadas</span>
          <select value={bulkCat} onChange={(e) => setBulkCat(e.target.value)} aria-label="Categoría a asignar" className={field}>
            <option value="">Elegí una categoría…</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={bulkAdd} disabled={!bulkCat || busy}
            className="rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-4 py-2.5 disabled:opacity-40">
            Agregar categoría
          </button>
          <button onClick={bulkRemove} disabled={!bulkCat || busy || !migrated}
            className="rounded-lg border border-navy-200 dark:border-navy-700 font-semibold px-4 py-2.5 disabled:opacity-40">
            Quitar categoría
          </button>
          <button onClick={() => setSelected(new Set())} className="text-sm underline">Deseleccionar</button>
        </div>
      )}

      <div className="mt-5 overflow-x-auto rounded-xl border border-navy-100 dark:border-navy-800">
        <table className="w-full text-sm bg-white dark:bg-navy-900">
          <thead className="bg-navy-50 dark:bg-navy-800 text-left">
            <tr>
              <th className="px-4 py-3 w-10">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Seleccionar todas las canciones visibles" />
              </th>
              <th className="px-4 py-3 font-semibold">N.º</th>
              <th className="px-4 py-3 font-semibold">Título</th>
              <th className="px-4 py-3 font-semibold">Categorías</th>
              <th className="px-4 py-3 font-semibold">Tono</th>
              <th className="px-4 py-3 font-semibold text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className="border-t border-navy-100 dark:border-navy-800">
                <td className="px-4 py-3">
                  <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleOne(r.id)} aria-label={`Seleccionar ${r.title}`} />
                </td>
                <td className="px-4 py-3 font-bold text-oro-600 dark:text-oro-400">{r.number}</td>
                <td className="px-4 py-3">{r.title}</td>
                <td className="px-4 py-3">
                  {(r.song_categories ?? []).map((c) => c.categories?.name).filter(Boolean).join(", ") || "—"}
                </td>
                <td className="px-4 py-3">{r.key}</td>
                <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                  <Link href={`/cancion/${r.slug}`} className="font-semibold hover:text-oro-600">Ver</Link>
                  <Link href={`/admin/canciones/${r.id}`} className="font-semibold hover:text-oro-600">Editar</Link>
                  <button onClick={() => remove(r)} className="font-semibold text-red-600 hover:underline">Eliminar</button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-navy-500 dark:text-navy-300">
                {rows.length === 0 ? "No hay canciones para mostrar." : "Ninguna canción coincide con el filtro."}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
