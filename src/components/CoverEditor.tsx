"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setCoverUrl } from "@/lib/actions";
import { fileToImageInput } from "@/lib/image";

export default function CoverEditor({ bookId, coverUrl }: { bookId: number; coverUrl: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMsg("Uploading…");
    try {
      const img = await fileToImageInput(file, 900, 0.85);
      const res = await fetch(`/api/books/${bookId}/cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(img),
      });
      const data = (await res.json()) as { coverUrl?: string; error?: string };
      if (!res.ok || data.error) {
        setMsg(data.error ?? "Upload failed");
        return;
      }
      setMsg("");
      setOpen(false);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <label className={`btn cursor-pointer text-xs ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {busy ? "Uploading…" : coverUrl ? "📷 New photo" : "📷 Add cover photo"}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button type="button" className="btn text-xs" onClick={() => setOpen((o) => !o)}>
          Use a link
        </button>
      </div>
      {open && (
        <form action={setCoverUrl.bind(null, bookId)} className="flex gap-2" onSubmit={() => setOpen(false)}>
          <input name="coverUrl" type="url" defaultValue={coverUrl ?? ""} placeholder="https://…/cover.jpg" className="input text-sm" />
          <button className="btn text-xs">Save</button>
          {coverUrl && (
            <button className="btn btn-danger text-xs" formAction={setCoverUrl.bind(null, bookId)} name="coverUrl" value="">
              Remove
            </button>
          )}
        </form>
      )}
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
