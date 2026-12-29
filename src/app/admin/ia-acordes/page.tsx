"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase";
import {
  ALL_KEYS,
  isSectionLine,
  parseLineWithChords,
  stripChords,
  toAmericanNotation,
  toNotation,
} from "@/lib/chords";

interface SongRow { id: string; number: number; title: string; key: string; lyrics: string }
interface AiResult { key: string; lyrics: string; chordCount: number; unrecognized: number; lyricsChanged: boolean }

/** Acordes con IA: se pega la letra, la IA propone los acordes en Do Re Mi y se revisa antes de guardar. */
export default function IaAcordesPage() {
  const router = useRouter();
  const [songs, setSongs] = useState<SongRow[]>([]);
  const [targetId, setTargetId] = useState("");
  const [title, setTitle] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [key, setKey] = useState("");
  const [result, setResult] = useState<AiResult | null>(null);
  const [edited, setEdited] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updateKey, setUpdateKey] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    sb.from("songs").select("id, number, title, key, lyrics").order("number")
      .then(({ data }) => setSongs((data as SongRow[]) ?? []));
  }, []);

  const target = songs.find((s) => s.id === targetId);

  function pickSong(id: string) {
    setTargetId(id);
    setResult(null);
    setMsg("");
    setError("");
    const s = songs.find((x) => x.id === id);
    if (s) {
      setTitle(s.title);
      setLyrics(stripChords(s.lyrics)); // se parte de la letra limpia
      setKey("");
    }
  }

  async function generate() {
    setLoading(true);
    setError("");
    setMsg("");
    setResult(null);
    try {
      const res = await fetch("/api/ai/chords", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lyrics, title, key: key || undefined }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "No se pudo generar."); }
      else { setResult(data as AiResult); setEdited((data as AiResult).lyrics); }
    } catch {
      setError("No hay conexión con el servidor. Esta función necesita internet.");
    }
    setLoading(false);
  }

  async function saveToSong() {
    if (!target || !edited.trim()) return;
    if (!confirm(`¿Reemplazar la letra de «${target.title}» por esta versión con acordes?`)) return;
    setSaving(true);
    const sb = getBrowserSupabase()!;
    const patch: Record<string, unknown> = { lyrics: edited, updated_at: new Date().toISOString() };
    if (updateKey && result?.key) {
      const american = toAmericanNotation(result.key);
      const valid = ALL_KEYS.flatMap((k) => [k, `${k}m`]);
      if (valid.includes(american)) patch.key = american;
    }
    const { error: err } = await sb.from("songs").update(patch).eq("id", target.id);
    setSaving(false);
    if (err) setError(`No se pudo guardar: ${err.message}`);
    else {
      setMsg(`Se guardó la letra con acordes de «${target.title}».`);
      setSongs((prev) => prev.map((s) => (s.id === target.id ? { ...s, lyrics: edited } : s)));
    }
  }

  function createNew() {
    window.sessionStorage.setItem("himnario:pdf-import", edited);
    router.push("/admin/canciones/nueva?import=pdf");
  }

  async function copy() {
    try { await navigator.clipboard.writeText(edited); setMsg("Copiado al portapapeles."); } catch { setMsg("No se pudo copiar."); }
  }

  // Vista previa: acordes sobre la letra, en Do Re Mi
  const preview = useMemo(() => edited.split(/\r?\n/).map((line) => {
    if (isSectionLine(line)) return { section: line.replace(/[\[\]]/g, ""), chords: "", text: "" };
    const { cleanText, chordPositions } = parseLineWithChords(line);
    let chords = "";
    for (const cp of chordPositions) {
      chords += " ".repeat(Math.max(0, cp.charIndex - chords.length)) + toNotation(cp.chord, "latin");
      if (chords.length > cp.charIndex) chords += " ";
    }
    return { section: "", chords: chords.trimEnd(), text: cleanText };
  }), [edited]);

  const field = "w-full rounded-lg border border-navy-200 dark:border-navy-700 bg-white dark:bg-navy-800 px-3 py-2.5";

  return (
    <div className="max-w-4xl">
      <h1 className="filete font-display text-3xl font-semibold">Acordes con IA</h1>
      <p className="mt-2 text-sm text-navy-500 dark:text-navy-300">
        Pegá la letra (o elegí una canción ya cargada) y la IA propone los acordes en <strong>Do Re Mi</strong>.
        Es un punto de partida: la IA lee la letra pero no escucha la melodía, así que <strong>revisá y corregí</strong> antes de guardar.
      </p>

      <div className="mt-6 grid gap-4">
        <div>
          <label className="block text-sm font-semibold mb-1" htmlFor="existente">Canción ya cargada (opcional)</label>
          <select id="existente" value={targetId} onChange={(e) => pickSong(e.target.value)} className={field}>
            <option value="">— Pegar una letra nueva —</option>
            {songs.map((s) => <option key={s.id} value={s.id}>{s.number}. {s.title}</option>)}
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-sm font-semibold mb-1" htmlFor="titulo">Título (ayuda a la IA)</label>
            <input id="titulo" value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
          </div>
          <div>
            <label className="block text-sm font-semibold mb-1" htmlFor="tono">Tonalidad</label>
            <select id="tono" value={key} onChange={(e) => setKey(e.target.value)} className={field}>
              <option value="">Que la IA elija</option>
              {ALL_KEYS.flatMap((k) => [k, `${k}m`]).map((k) => (
                <option key={k} value={toNotation(k, "latin")}>{toNotation(k, "latin")} · {k}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold mb-1" htmlFor="letra">Letra</label>
          <textarea id="letra" rows={12} value={lyrics} onChange={(e) => setLyrics(e.target.value)}
            placeholder={"[Estrofa 1]\nGrande es tu amor por mí,\nmás alto que el cielo azul…"} className={`${field} font-mono text-sm`} />
        </div>

        <div>
          <button onClick={generate} disabled={loading || !lyrics.trim()}
            className="rounded-lg bg-navy-900 hover:bg-navy-800 text-marfil font-bold px-6 py-3 disabled:opacity-50">
            {loading ? "La IA está armando los acordes…" : "Generar acordes con IA"}
          </button>
        </div>
      </div>

      {error && <p className="mt-4 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
      {msg && <p className="mt-4 text-sm text-oro-600 dark:text-oro-400" role="status">{msg}</p>}

      {result && (
        <section className="mt-8">
          <h2 className="font-display text-2xl font-semibold">
            Resultado {result.key && <span className="text-oro-600 dark:text-oro-400">· Tono {result.key}</span>}
          </h2>
          <p className="mt-1 text-sm text-navy-500 dark:text-navy-300">
            {result.chordCount} acordes colocados.
          </p>
          {result.lyricsChanged && (
            <p className="mt-2 rounded-lg border border-oro-500/50 bg-oro-500/10 px-3 py-2 text-sm">
              ⚠ La IA modificó parte del texto de la letra. Compará con el original antes de guardar.
            </p>
          )}
          {result.unrecognized > 0 && (
            <p className="mt-2 rounded-lg border border-oro-500/50 bg-oro-500/10 px-3 py-2 text-sm">
              ⚠ Hay {result.unrecognized} marca(s) entre corchetes que no son acordes. Revisalas en el texto.
            </p>
          )}

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <div>
              <label className="block text-sm font-semibold mb-1" htmlFor="resultado">Letra con acordes (editable)</label>
              <textarea id="resultado" rows={18} value={edited} onChange={(e) => setEdited(e.target.value)}
                className={`${field} font-mono text-sm`} />
            </div>
            <div>
              <p className="block text-sm font-semibold mb-1">Vista previa</p>
              <div className="h-[28.5rem] overflow-auto rounded-lg border border-navy-200 dark:border-navy-700 bg-white dark:bg-navy-900 p-3 text-sm">
                {preview.map((l, i) =>
                  l.section ? (
                    <p key={i} className="mt-3 text-xs font-bold uppercase tracking-[0.18em] text-oro-600 dark:text-oro-400">{l.section}</p>
                  ) : (
                    <div key={i} className="py-0.5">
                      {l.chords && <div className="whitespace-pre font-mono font-semibold text-oro-600 dark:text-oro-400">{l.chords}</div>}
                      <div className="whitespace-pre-wrap font-mono">{l.text || "\u00A0"}</div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {target && (
              <>
                <button onClick={saveToSong} disabled={saving}
                  className="rounded-lg bg-oro-500 hover:bg-oro-400 text-navy-950 font-bold px-5 py-3 disabled:opacity-50">
                  {saving ? "Guardando…" : `Guardar en «${target.title}»`}
                </button>
                {result.key && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={updateKey} onChange={(e) => setUpdateKey(e.target.checked)} />
                    Actualizar también la tonalidad ({result.key})
                  </label>
                )}
              </>
            )}
            <button onClick={createNew} className="rounded-lg border border-navy-200 dark:border-navy-700 font-semibold px-5 py-3">
              Crear canción nueva con esta letra
            </button>
            <button onClick={copy} className="rounded-lg border border-navy-200 dark:border-navy-700 font-semibold px-5 py-3">
              Copiar
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
