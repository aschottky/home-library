"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeWallPhoto } from "@/lib/actions";
import { fileToImageInput } from "@/lib/image";

/** The wall's photo with controls to add, replace or remove it. */
/** `src` is the authenticated /api/walls/[id]/photo URL (see wallPhotoSrc), never the storage URL. */
export default function WallPhoto({ wallId, src, name }: { wallId: number; src: string | null; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState("");

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMsg("Uploading…");
    try {
      const img = await fileToImageInput(file, 1600, 0.85);
      const res = await fetch(`/api/walls/${wallId}/photo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(img),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || data.error) {
        setMsg(data.error ?? "Upload failed");
        return;
      }
      setMsg("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    startTransition(async () => {
      await removeWallPhoto(wallId);
      router.refresh();
    });

  return (
    <div className="space-y-2">
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`Photo of ${name}`} className="w-full rounded-xl bg-border object-cover shadow" />
      )}
      <div className="flex gap-2">
        <label className={`btn cursor-pointer text-xs ${busy ? "pointer-events-none opacity-50" : ""}`}>
          {busy ? "Uploading…" : src ? "📷 New photo" : "📷 Add a photo of this wall"}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {src && (
          <button type="button" className="btn btn-danger text-xs" onClick={remove} disabled={pending}>
            {pending ? "Removing…" : "Remove"}
          </button>
        )}
      </div>
      {msg && <p className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
