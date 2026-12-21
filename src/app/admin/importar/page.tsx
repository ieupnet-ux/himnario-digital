"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase";
import { toAmericanNotation, toNotation } from "@/lib/chords";

/* ---------- Importación desde JSON (exportación de apps de cancioneros) ---------- */

const NOTE_WORDS = "do|re|mi|fa|sol|la|si";
/** "(SOL)", "(MI+)", "(re-)", "(sol menor)", "(Do#menor)" al final del título. */
const KEY_IN_PARENS = new RegExp(`\\(\\s*(${NOTE_WORDS})\\s*([#b]?)\\s*(\\+|-|m|menor|mayor)?\\s*\\)\\s*$`, "i");
/** "... RE" / "... DO" en mayúsculas pegado al final, cuando el resto del título tiene minúsculas. */
const KEY_BARE = /\s+(DO|RE|MI|FA|SOL|LA|SI)([#b]?)$/;

interface ParsedTitle { title: string; key: string }

/** Separa el título de la tonalidad que algunos archivos traen escrita en el nombre. */
function splitTitleAndKey(raw: string): ParsedTitle {
  let title = raw.replace(/\s+/g, " ").trim();
  let key = "";
  const build = (note: string, acc: string, mode?: string) => {
    const minor = !!mode && /^(-|m|menor)$/i.test(mode);
    const latin = note.charAt(0).toUpperCase() + note.slice(1).toLowerCase() + acc;
    return toAmericanNotation(latin) + (minor ? "m" : "");
  };
  const m = title.match(KEY_IN_PARENS);
  if (m) {
    key = build(m[1], m[2], m[3]);
    title = title.slice(0, m.index).trim();
  } else {
    const b = title.match(KEY_BARE);
    const rest = b ? title.slice(0, b.index) : "";
    if (b && /[a-záéíóúñ]/.test(rest)) {
      key = build(b[1], b[2]);
      title = rest.trim();
    }
  }
  title = title.replace(/_\s*/g, " – ").replace(/\s+/g, " ").trim();
  if (title === title.toUpperCase()) title = title.toLowerCase();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  // Nombres propios que deben llevar mayúscula inicial
  title = title.replace(
    /(?<![\p{L}])(jesús|jesus|jesucristo|dios|jehová|jehova|señor|cristo|espíritu|espiritu|rey)(?![\p{L}])/giu,
    (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  );
  return { title, key };
}

function normTitle(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function slugify(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

interface JsonSong {
  title?: unknown; artist?: unknown; author?: unknown; key?: unknown; note?: unknown;
  lyrics?: { full_text?: unknown; paragraphs?: { text?: unknown }[] };
}

interface Candidate {
  title: string;
  key: string;
  lyrics: string;
  category: string;
  author: string;
  notes: string;
  status: "nueva" | "existe" | "sin-letra";
  existingId?: string;
}

/**
 * Importación masiva.
 * — Excel (.xlsx / .csv): una fila por canción con las columnas
 *   numero, titulo, autor, anio, categoria, tonalidad, letra, notas, media_url
 * — JSON: lista de canciones de una app de cancioneros (title, lyrics.full_text…).
 * — PDF: extrae el texto y lo pre-carga en el formulario de nueva canción.
 */
export default function ImportarPage() {
  const router = useRouter();
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);

  function pushLog(line: string) {
    setLog((l) => [...l, line]);
  }

  async function importExcel(file: File) {
    setBusy(true);
    setLog([`Leyendo "${file.name}"…`]);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json<Record<string, string | number>>(wb.Sheets[wb.SheetNames[0]], { defval: "" });
      if (rows.length === 0) { pushLog("El archivo no tiene filas de datos."); setBusy(false); return; }

      const sb = getBrowserSupabase()!;
      const { data: cats } = await sb.from("categories").select("id, name, slug");
      const { data: auths } = await sb.from("authors").select("id, name");
      const catByName = new Map((cats ?? []).map((c) => [c.name.toLowerCase(), c.id]));
      const authByName = new Map((auths ?? []).map((a) => [a.name.toLowerCase(), a.id]));

      let ok = 0, fail = 0;
      for (const row of rows) {
        const numero = Number(row.numero ?? row.número ?? row.number);
        const titulo = String(row.titulo ?? row.título ?? row.title ?? "").trim();
        if (!numero || !titulo) { fail++; pushLog(`✗ Fila sin número o título — omitida.`); continue; }

        // Autor: crear si no existe
        const autorName = String(row.autor ?? row.author ?? "").trim();
        let author_id: string | null = authByName.get(autorName.toLowerCase()) ?? null;
        if (!author_id && autorName) {
          const { data } = await sb.from("authors").upsert({ name: autorName }, { onConflict: "name" }).select("id").single();
          if (data) { author_id = data.id; authByName.set(autorName.toLowerCase(), data.id); }
        }

        const catName = String(row.categoria ?? row.categoría ?? row.category ?? "").trim();
        const category_id = catByName.get(catName.toLowerCase()) ?? null;

        const slug = `${String(numero).padStart(2, "0")}-` + titulo
          .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
          .replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

        const { error } = await sb.from("songs").upsert({
          number: numero,
          title: titulo,
          slug,
          author_id,
          category_id,
          year: Number(row.anio ?? row.año ?? row.year) || null,
          key: String(row.tonalidad ?? row.key ?? "C").trim() || "C",
          lyrics: String(row.letra ?? row.lyrics ?? ""),
          notes: String(row.notas ?? row.notes ?? "").trim() || null,
          media_url: String(row.media_url ?? row.media ?? "").trim() || null,
        }, { onConflict: "number" });

        if (error) { fail++; pushLog(`✗ Himno ${numero} "${titulo}": ${error.message}`); }
        else { ok++; pushLog(`✓ Himno ${numero} — ${titulo}`); }
      }
      pushLog(`Terminado: ${ok} importadas, ${fail} con error.`);
    } catch {
      pushLog("No se pudo leer el archivo. Verificá que sea un Excel (.xlsx) o CSV válido.");
    }
    setBusy(false);
  }

  /** Paso 1 del JSON: lee el archivo y muestra qué es nuevo y qué ya existe. */
  async function previewJson(file: File) {
    setBusy(true);
    setCandidates(null);
    setLog([`Leyendo "${file.name}"…`]);
    try {
      const parsed = JSON.parse(await file.text());
      const list: JsonSong[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.songs) ? parsed.songs : [];
      if (list.length === 0) { pushLog("El JSON no contiene canciones (se esperaba una lista)."); setBusy(false); return; }

      const sb = getBrowserSupabase()!;
      const { data: existing } = await sb.from("songs").select("id, title");
      const byTitle = new Map((existing ?? []).map((s) => [normTitle(s.title as string), s.id as string]));
      const seen = new Map<string, number>();

      const out: Candidate[] = list.map((raw) => {
        const { title: base, key } = splitTitleAndKey(String(raw.title ?? ""));
        const paragraphs = (raw.lyrics?.paragraphs ?? []).map((p) => String(p.text ?? "").trim()).filter(Boolean);
        const lyrics = (String(raw.lyrics?.full_text ?? "").trim() || paragraphs.join("\n\n")).replace(/\r\n/g, "\n");
        const k = String(raw.key ?? "").trim() || key;

        // Títulos repetidos dentro del mismo archivo: se distinguen por tonalidad o numeración
        let title = base;
        const n = (seen.get(normTitle(base)) ?? 0) + 1;
        seen.set(normTitle(base), n);
        if (n > 1) title = k ? `${base} (${toNotation(toAmericanNotation(k), "latin")})` : `${base} (${n})`;

        const existingId = byTitle.get(normTitle(title));
        return {
          title, key: k, lyrics,
          category: String(raw.artist ?? "").trim(),
          author: String(raw.author ?? "").trim(),
          notes: String(raw.note ?? "").trim(),
          status: !title || !lyrics ? "sin-letra" : existingId ? "existe" : "nueva",
          existingId,
        };
      });
      setCandidates(out);
      const nuevas = out.filter((c) => c.status === "nueva").length;
      const ya = out.filter((c) => c.status === "existe").length;
      const vacias = out.filter((c) => c.status === "sin-letra").length;
      pushLog(`${out.length} canciones en el archivo: ${nuevas} nuevas, ${ya} ya existen, ${vacias} sin letra.`);
      pushLog("Revisá el resumen y tocá «Importar» para guardarlas.");
    } catch {
      pushLog("No se pudo leer el archivo. Verificá que sea un .json válido.");
    }
    setBusy(false);
  }

  /** Paso 2 del JSON: guarda las canciones nuevas (y opcionalmente actualiza las existentes). */
  async function confirmJson() {
    if (!candidates) return;
    setBusy(true);
    const sb = getBrowserSupabase()!;
    try {
      const { data: top } = await sb.from("songs").select("number").order("number", { ascending: false }).limit(1);
      let next = ((top?.[0]?.number as number | undefined) ?? 0) + 1;
      const { data: cats } = await sb.from("categories").select("id, name");
      const { data: auths } = await sb.from("authors").select("id, name");
      const catByName = new Map((cats ?? []).map((c) => [String(c.name).toLowerCase(), c.id as string]));
      const authByName = new Map((auths ?? []).map((a) => [String(a.name).toLowerCase(), a.id as string]));

      let ok = 0, upd = 0, fail = 0, skip = 0;
      for (const c of candidates) {
        if (c.status === "sin-letra") { skip++; pushLog(`– "${c.title || "(sin título)"}": sin letra, omitida.`); continue; }
        if (c.status === "existe" && !updateExisting) { skip++; continue; }

        let author_id: string | null = null;
        if (c.author) {
          author_id = authByName.get(c.author.toLowerCase()) ?? null;
          if (!author_id) {
            const { data } = await sb.from("authors").upsert({ name: c.author }, { onConflict: "name" }).select("id").single();
            if (data) { author_id = data.id; authByName.set(c.author.toLowerCase(), data.id); }
          }
        }
        const category_id = catByName.get(c.category.toLowerCase()) ?? null;

        if (c.status === "existe" && c.existingId) {
          const patch: Record<string, unknown> = { lyrics: c.lyrics, updated_at: new Date().toISOString() };
          if (c.key) patch.key = c.key;
          const { error } = await sb.from("songs").update(patch).eq("id", c.existingId);
          if (error) { fail++; pushLog(`✗ "${c.title}": ${error.message}`); }
          else { upd++; pushLog(`↻ Actualizada — ${c.title}`); }
          continue;
        }

        const number = next++;
        const { error } = await sb.from("songs").insert({
          number,
          title: c.title,
          slug: `${String(number).padStart(2, "0")}-${slugify(c.title)}`,
          author_id,
          category_id,
          key: c.key || "C",
          lyrics: c.lyrics,
          notes: c.notes || null,
        });
        if (error) { fail++; pushLog(`✗ "${c.title}": ${error.message}`); }
        else { ok++; pushLog(`✓ Himno ${number} — ${c.title}${c.key ? ` (${toNotation(c.key, "latin")})` : ""}`); }
      }
      pushLog(`Terminado: ${ok} nuevas, ${upd} actualizadas, ${skip} omitidas, ${fail} con error.`);
      setCandidates(null);
    } catch (e) {
      pushLog(`Error inesperado: ${e instanceof Error ? e.message : "desconocido"}`);
    }
    setBusy(false);
  }

  async function importPdf(file: File) {
    setBusy(true);
    setLog([`Extrayendo texto de "${file.name}"…`]);
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/import/pdf", { method: "POST", body: form });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) { pushLog(data.error ?? "Error al leer el PDF."); return; }
    window.sessionStorage.setItem("himnario:pdf-import", data.text);
    pushLog("Texto extraído. Abriendo el formulario de nueva canción…");
    router.push("/admin/canciones/nueva?import=pdf");
  }

  const zone = "rounded-xl bg-white dark:bg-navy-900 border border-navy-100 dark:border-navy-800 p-6 shadow-card";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
      <section className={zone}>
        <h2 className="font-display text-2xl font-semibold">Importar desde Excel</h2>
        <p className="mt-2 text-sm text-navy-500 dark:text-navy-300">
          Una fila por canción, con columnas: <code className="font-mono text-xs">numero, titulo, autor, anio,
          categoria, tonalidad, letra, notas, media_url</code>. Los acordes van entre corchetes dentro de la letra.
          Si el número ya existe, la canción se actualiza.
        </p>
        <label className="mt-4 inline-block rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-5 py-3 cursor-pointer">
          Elegir archivo .xlsx / .csv
          <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={busy}
            onChange={(e) => e.target.files?.[0] && importExcel(e.target.files[0])} />
        </label>
      </section>

      <section className={zone}>
        <h2 className="font-display text-2xl font-semibold">Importar desde PDF</h2>
        <p className="mt-2 text-sm text-navy-500 dark:text-navy-300">
          Extrae el texto del PDF y lo pre-carga en el formulario de nueva canción para que lo revises,
          agregues los acordes y completes los datos.
        </p>
        <label className="mt-4 inline-block rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-5 py-3 cursor-pointer">
          Elegir archivo .pdf
          <input type="file" accept=".pdf" className="sr-only" disabled={busy}
            onChange={(e) => e.target.files?.[0] && importPdf(e.target.files[0])} />
        </label>
      </section>

      <section className={`${zone} lg:col-span-2`}>
        <h2 className="font-display text-2xl font-semibold">Importar desde JSON</h2>
        <p className="mt-2 text-sm text-navy-500 dark:text-navy-300">
          Archivo exportado de una app de cancioneros: una lista de canciones con <code className="font-mono text-xs">title</code>{" "}
          y <code className="font-mono text-xs">lyrics.full_text</code>. Si el título trae la tonalidad —
          «(SOL)», «(MI+)», «(re-)», «(sol menor)»— se detecta y se saca del nombre. Las canciones nuevas reciben
          el siguiente número libre; las que ya existen (mismo título) se omiten salvo que lo indiques.
        </p>
        <label className="mt-4 inline-block rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-5 py-3 cursor-pointer">
          Elegir archivo .json
          <input type="file" accept=".json,application/json" className="sr-only" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) previewJson(f); e.target.value = ""; }} />
        </label>

        {candidates && (
          <div className="mt-5">
            <p className="text-sm font-semibold">
              {candidates.filter((c) => c.status === "nueva").length} nuevas ·{" "}
              {candidates.filter((c) => c.status === "existe").length} ya existen ·{" "}
              {candidates.filter((c) => c.status === "sin-letra").length} sin letra
            </p>
            <ul className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-navy-100 dark:border-navy-800 divide-y divide-navy-100 dark:divide-navy-800 text-sm">
              {candidates.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="truncate">{c.title || "(sin título)"}</span>
                  <span className="shrink-0 text-xs text-navy-500 dark:text-navy-300">
                    {c.key ? `Tono ${toNotation(toAmericanNotation(c.key), "latin")} · ` : ""}
                    {c.status === "nueva" ? "nueva" : c.status === "existe" ? "ya existe" : "sin letra"}
                  </span>
                </li>
              ))}
            </ul>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
              Actualizar también las que ya existen (reemplaza su letra por la del archivo)
            </label>
            <div className="mt-4 flex gap-3">
              <button
                onClick={confirmJson}
                disabled={busy}
                className="rounded-lg bg-oro-500 hover:bg-oro-400 text-navy-950 font-bold px-5 py-3 disabled:opacity-50"
              >
                Importar {candidates.filter((c) => c.status === "nueva" || (updateExisting && c.status === "existe")).length} canciones
              </button>
              <button
                onClick={() => { setCandidates(null); setLog([]); }}
                disabled={busy}
                className="rounded-lg border border-navy-200 dark:border-navy-700 font-semibold px-5 py-3"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      {log.length > 0 && (
        <div className="lg:col-span-2 rounded-xl bg-navy-950 text-navy-50 p-4 font-mono text-xs space-y-1 max-h-64 overflow-y-auto" role="log">
          {log.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}
    </div>
  );
}
