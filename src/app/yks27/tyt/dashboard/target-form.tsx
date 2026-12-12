"use client";

import { startTransition, useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveAytTarget, saveTarget, type CoachActionState } from "../coach-actions";

const connectionError: CoachActionState = { error: "Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene. Girdiğin değer korunuyor." };

/** Admin-only target total net. An empty value removes the target. The draft is kept when the action fails. */
export function TargetForm({ target, track }: { target: number | null; track?: "say" | "ea" }) {
  const id = useId();
  const [draft, setDraft] = useState(target === null ? "" : String(target));
  const serverAction = track ? saveAytTarget : saveTarget;
  // Native pre-hydration/no-JS submissions POST directly to the Server Action.
  const nativeAction: (data: FormData) => void = serverAction.bind(null, {});
  const [state, action, pending] = useActionState(async (previous: CoachActionState, form: FormData) => {
    try {
      const result = await serverAction(previous, form);
      if (result.success) setDraft(String(form.get("targetNet") ?? ""));
      return result;
    } catch { return connectionError; }
  }, {});
  const submit = (value: string) => {
    const data = new FormData();
    data.set("targetNet", value);
    if (track) data.set("track", track);
    startTransition(() => action(data));
  };
  return <form action={nativeAction} className="mb-3 grid min-w-0 gap-2" onSubmit={event => {
    event.preventDefault();
    submit(draft);
  }}>
    {track ? <input type="hidden" name="track" value={track} /> : null}
    <fieldset disabled={pending} className="flex flex-wrap items-end gap-2">
      <legend className="sr-only">Hedef toplam net</legend>
      <div className="grid gap-1">
        <label htmlFor={`${id}-target`} className="text-sm font-medium">Hedef toplam net</label>
        <Input
          id={`${id}-target`}
          name="targetNet"
          inputMode="decimal"
          placeholder="örn. 75"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          aria-describedby={`${id}-status`}
          className="h-9 w-32 tabular-nums"
        />
      </div>
      <Button type="submit" variant="outline" className="min-h-11">{pending ? "Kaydediliyor…" : "Kaydet"}</Button>
      {target !== null ? <Button type="button" variant="ghost" className="min-h-11" onClick={() => submit("")}>Hedefi kaldır</Button> : null}
    </fieldset>
    <p id={`${id}-status`} className="text-sm leading-6 text-muted" role={state.error ? "alert" : "status"}>
      {state.error ?? state.success ?? ""}
    </p>
  </form>;
}
