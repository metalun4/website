"use client";

import { startTransition, useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveAytExamNote, saveExamNote, type CoachActionState } from "../coach-actions";

const maxLength = 2000;
const connectionError: CoachActionState = { error: "Sunucuya ulaşılamadı. Bağlantını kontrol edip tekrar dene. Girdiğin not korunuyor." };

/** Admin-only note and trend exclusion for one exam. Controlled fields keep the draft when the action returns an error. */
export function AnnotationForm({ examId, note, excluded, ayt = false }: { examId: string; note: string | null; excluded: boolean; ayt?: boolean }) {
  const id = useId();
  const [draft, setDraft] = useState(note ?? "");
  const [exclude, setExclude] = useState(excluded);
  const serverAction = ayt ? saveAytExamNote : saveExamNote;
  // Native pre-hydration/no-JS submissions POST directly to the Server Action instead of leaking notes in a GET query string.
  const nativeAction: (data: FormData) => void = serverAction.bind(null, {});
  const [state, action, pending] = useActionState(async (previous: CoachActionState, form: FormData) => {
    try {
      return await serverAction(previous, form);
    } catch { return connectionError; }
  }, {});
  const remaining = maxLength - Array.from(draft).length;
  return <form action={nativeAction} className="mt-3 grid min-w-0 gap-4" onSubmit={event => {
    event.preventDefault();
    const data = new FormData();
    data.set("examId", examId);
    data.set("note", draft);
    if (exclude) data.set("exclude", "on");
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="examId" value={examId} />
    {exclude ? <input type="hidden" name="exclude" value="on" /> : null}
    <fieldset disabled={pending} className="grid min-w-0 gap-4">
      <legend className="sr-only">Koç notu ve trend ayarı</legend>
      <div className="grid min-w-0 gap-2">
        <label htmlFor={`${id}-note`} className="text-sm font-medium">Deneme notu</label>
        <textarea
          id={`${id}-note`}
          name="note"
          value={draft}
          maxLength={maxLength}
          rows={3}
          onChange={event => setDraft(event.target.value)}
          aria-describedby={`${id}-note-hint ${id}-count`}
          className="min-h-24 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
        <p id={`${id}-note-hint`} className="text-xs leading-5 text-muted">Örn. hasta girdim, süre yetmedi. Koç da görür.</p>
        <p id={`${id}-count`} className="text-xs text-muted tabular-nums">{remaining} karakter kaldı</p>
      </div>
      <div className="flex min-w-0 items-start gap-3">
        <Switch id={`${id}-exclude`} checked={exclude} onCheckedChange={setExclude} aria-describedby={`${id}-exclude-hint`} className="mt-0.5" />
        <div className="grid min-w-0 gap-1">
          <label htmlFor={`${id}-exclude`} className="text-sm font-medium">Trendden hariç tut</label>
          <p id={`${id}-exclude-hint`} className="text-xs leading-5 text-muted">Hariç tutulan deneme grafikte soluk görünür; 3 deneme ortalamasına ve ortalamalara girmez.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" className="min-h-11">{pending ? "Kaydediliyor…" : "Kaydet"}</Button>
      </div>
    </fieldset>
    {state.error ? <p role="alert" className="break-words text-sm leading-6">{state.error}</p> : null}
    {state.success ? <p role="status" className="text-sm leading-6">{state.success}</p> : null}
  </form>;
}
