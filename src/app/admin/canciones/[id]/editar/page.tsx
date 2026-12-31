"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import SongForm, { type SongFormValues } from "@/components/admin/SongForm";
import { getBrowserSupabase } from "@/lib/supabase";

/** Edición de una canción existente. */
export default function EditarCancionPage() {
  const { id } = useParams<{ id: string }>();
  const [initial, setInitial] = useState<SongFormValues | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    (async () => {
      const { data } = await sb.from("songs").select("*").eq("id", id).maybeSingle();
      if (!data) { setNotFound(true); return; }
      const { data: links } = await sb.from("song_categories").select("category_id").eq("song_id", id);
      const ids = new Set<string>((links ?? []).map((r) => r.category_id as string));
      if (data.category_id) ids.add(data.category_id);
      setInitial({
        id: data.id,
        number: data.number,
        title: data.title,
        slug: data.slug,
        author_id: data.author_id ?? "",
        category_id: data.category_id ?? "",
        category_ids: [...ids],
        year: data.year ?? "",
        key: data.key,
        alt_keys: (data.alt_keys as string[] | null) ?? [],
        lyrics: data.lyrics,
        notes: data.notes ?? "",
        media_url: data.media_url ?? "",
      });
    })();
  }, [id]);

  if (notFound) return <p className="p-6 text-navy-500">La canción no existe o fue eliminada.</p>;
  if (!initial) return <p className="p-6 text-navy-500">Cargando canción…</p>;

  return (
    <div>
      <h1 className="mb-1 font-serif text-2xl font-bold text-navy-900 dark:text-cream">
        Editar canción
      </h1>
      <p className="mb-6 text-sm text-navy-500 dark:text-navy-300">{initial.title}</p>
      <SongForm initial={initial} />
    </div>
  );
}