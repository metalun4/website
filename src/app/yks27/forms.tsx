"use client";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useActionState, useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { createPin, deleteExam, login, revokePin, type ActionState } from "./actions";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const inputClass = " mt-1";
function Feedback({ state }: { state: ActionState }) {
  return <div>
    {state.error && <Alert variant="destructive" className="my-3"><AlertDescription>{state.error}</AlertDescription></Alert>}
    <div role="status">{state.success && <p className="my-3">{state.success}</p>}</div>
  </div>;
}

export function LoginForm({ returnTo = "/yks27" }: { returnTo?: string }) {
  const [mode, setMode] = useState("viewer");
  return <>
    <ToggleGroup type="single" value={mode} onValueChange={value => { if(value) setMode(value); }} className="mb-6 w-full" aria-label="Giriş yöntemi">
      {[{ id: "viewer", name: "İzleyici PIN’i" }, { id: "admin", name: "Yönetici" }].map(item => <ToggleGroupItem key={item.id} value={item.id} className="flex-1">{item.name}</ToggleGroupItem>)}
    </ToggleGroup>
    <LoginFields key={mode} mode={mode} returnTo={returnTo} />
  </>;
}

function LoginFields({ mode, returnTo }: { mode: string; returnTo: string }) {
  const [state, action, pending] = useActionState(login, {});
  const [show, setShow] = useState(false);
  const [email, setEmail] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const isPin = mode === "viewer";
  const name = isPin ? "pin" : "password";
  useEffect(() => {
    if (state.field) (formRef.current?.elements.namedItem(state.field) as HTMLInputElement | null)?.focus();
  }, [state]);
  return <form ref={formRef} action={action} className="yks-login-form flex flex-col gap-4" aria-busy={pending}>
    <input type="hidden" name="mode" value={mode} /><input type="hidden" name="returnTo" value={returnTo} /><FieldGroup>
    {!isPin && <Field><FieldLabel htmlFor="login-email">E-posta</FieldLabel><Input id="login-email" name="email" type="email" value={email} onChange={event => setEmail(event.target.value)} spellCheck={false} autoComplete="username" required maxLength={254} className={inputClass} /></Field>}
    <Field data-invalid={state.field === name || undefined}>
      <FieldLabel htmlFor="login-secret">{isPin ? "10 haneli PIN" : "Şifre"}</FieldLabel>
      <div className="mt-1 flex min-w-0 gap-2">
        <Input id="login-secret" name={name} type={show ? "text" : "password"} inputMode={isPin ? "numeric" : undefined} pattern={isPin ? "[0-9]{10}" : undefined} minLength={isPin ? 10 : undefined} maxLength={isPin ? 10 : 1024} spellCheck={false} autoComplete={isPin ? "off" : "current-password"} required aria-invalid={state.field === name || undefined} aria-describedby={state.field === name ? "login-field-error" : isPin ? "pin-hint" : undefined} className="" />
        <Button type="button" aria-controls="login-secret" aria-pressed={show} aria-label={`${isPin ? "PIN’i" : "Şifreyi"} ${show ? "gizle" : "göster"}`} onClick={() => setShow(v => !v)} variant="outline">{show ? "Gizle" : "Göster"}</Button>
      </div>
      {isPin && <FieldDescription id="pin-hint" className="text-xs leading-6 last:mt-2 nth-last-2:mt-2">Yöneticinin paylaştığı PIN’i gir veya yapıştır. Erişimin yalnızca görüntüleme içindir. PIN’in süresi dolduysa yöneticiden yenisini iste.</FieldDescription>}
      {state.field && <FieldError id="login-field-error" className="mt-2">{state.error}</FieldError>}
    </Field></FieldGroup>
    <Feedback state={state.field ? {} : state} /><Button disabled={pending} variant="outline">{pending ? "Giriş yapılıyor…" : "Giriş yap"}</Button>
  </form>;
}

function CopyPin({ pin }: { pin: string }) {
  const [message, setMessage] = useState("");
  return <div className="mt-3 flex flex-wrap items-center gap-3">
    <Button type="button" variant="outline" onClick={async () => {
      try { await navigator.clipboard.writeText(pin); setMessage("PIN kopyalandı."); }
      catch { setMessage("Kopyalanamadı. PIN’i seçip elle kopyalayabilirsin."); }
    }}>PIN’i kopyala</Button>
    <p role="status" className="text-muted">{message}</p>
  </div>;
}

export function PinForm() {
  const [state, action, pending] = useActionState(createPin, {});
  return <form action={action} aria-busy={pending}><FieldGroup>
    <Field><FieldLabel htmlFor="pin-label">Kişi / açıklama</FieldLabel><Input id="pin-label" name="label" autoComplete="off" required maxLength={100} className={inputClass} /></Field>
    <Field><FieldLabel htmlFor="pin-days">Geçerlilik (gün)</FieldLabel><Input id="pin-days" name="days" type="number" inputMode="numeric" autoComplete="off" min={1} max={365} defaultValue={30} required className={inputClass} /></Field>
    <Feedback state={state} />
    {state.pin && <div className="rounded-lg border border-accent bg-accent-soft p-4">
      <output aria-label="Yeni izleyici PIN’i" aria-live="polite" className="block select-all break-all font-mono text-2xl tracking-widest">{state.pin}</output>
      {state.expiresAt && <p className="mt-2 text-muted">Son tarih: {new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" }).format(new Date(state.expiresAt))}</p>}
      <CopyPin key={state.pin} pin={state.pin} />
    </div>}
    <Button disabled={pending} variant="outline">{pending ? "Oluşturuluyor…" : "PIN oluştur"}</Button></FieldGroup>
  </form>;
}

const initialRemovalState: ActionState = {};
const removal = {
  exam: {
    action: deleteExam.bind(null, initialRemovalState),
    label: "Denemeyi sil",
    title: "Deneme silinsin mi?",
    consequence: "adlı deneme ve bu denemenin soru sonuçları kalıcı olarak silinecek.",
    pending: "Deneme siliniyor…",
    focusTarget: "exam-records-heading",
  },
  pin: {
    action: revokePin.bind(null, initialRemovalState),
    label: "Erişimi iptal et",
    title: "İzleyici erişimi iptal edilsin mi?",
    consequence: "adlı PIN ve bu PIN ile açılan oturumlar iptal edilecek.",
    pending: "Erişim iptal ediliyor…",
    focusTarget: "viewer-access-heading",
  },
};

const connectionErrorMessages = new Set([
  "Failed to fetch",
  "NetworkError when attempting to fetch resource.",
  "Load failed",
  "network error",
]);

function isRemovalConnectionError(error: unknown) {
  return (error instanceof TypeError && connectionErrorMessages.has(error.message))
    || (error instanceof DOMException && ["AbortError", "NetworkError", "TimeoutError"].includes(error.name));
}

export function RemoveButton({ id, kind, label }: { id: string; kind: keyof typeof removal; label: string }) {
  const copy = removal[kind];
  // Native form posts use the same bound server action. React ignores its result there.
  const formAction: (data: FormData) => void = copy.action;
  const [state, setState] = useState(initialRemovalState);
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const formId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen && (submitting.current || pending)) return;
    if (nextOpen) setPortalContainer(triggerRef.current?.closest<HTMLElement>(".yks") ?? null);
    setOpen(nextOpen);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (!open || !submitter || submitter !== confirmRef.current || submitting.current || pending) return;

    const form = new FormData(event.currentTarget);
    submitting.current = true;
    cancelRef.current?.focus();
    // The hydrated submission can recover when the browser loses its connection.
    startTransition(async () => {
      let result: ActionState;
      try {
        result = await copy.action(form);
      } catch (error) {
        if (!isRemovalConnectionError(error)) throw error;
        result = { error: "Sunucudan yanıt alınamadı. İşlem tamamlanmış olabilir. Bağlantını kontrol edip tekrar deneyebilirsin." };
      } finally {
        submitting.current = false;
      }
      startTransition(() => setState(result));
    });
  }

  return (
    <form id={formId} action={formAction} onSubmit={submit} aria-busy={pending}>
      <input type="hidden" name="id" value={id} />
      <AlertDialog open={open && !state.success} onOpenChange={changeOpen}>
        <AlertDialogTrigger asChild>
          <Button ref={triggerRef} type="button" variant="outline" aria-label={`${label}: ${copy.label}`}>
            {copy.label}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent
          container={portalContainer}
          onCloseAutoFocus={event => {
            if (triggerRef.current?.isConnected) return;
            const target = document.getElementById(copy.focusTarget);
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
        >
          <div className="grid gap-2">
            <AlertDialogTitle>{copy.title}</AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="wrap-anywhere font-semibold text-foreground">{label}</strong> {copy.consequence}
            </AlertDialogDescription>
            <p role="status" className="text-sm text-muted empty:sr-only">{pending ? copy.pending : null}</p>
            {!pending && state.error && <FieldError>{state.error}</FieldError>}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button ref={cancelRef} type="button" variant="outline" aria-disabled={pending} className="aria-disabled:opacity-50">
                Vazgeç
              </Button>
            </AlertDialogCancel>
            <Button ref={confirmRef} type="submit" form={formId} variant="destructive" disabled={pending}>
              {copy.label}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
