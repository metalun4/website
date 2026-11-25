"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/auth-config";
import { assertAdminSession } from "@/lib/db/admin-session";
import { getDatabase, transaction } from "@/lib/db/connection";
import { createViewerPin, revokeViewerPin } from "@/lib/db/viewer-access";
import { allowLogin, destroySession, requireAdmin, signInAdmin, signInViewer } from "@/lib/session";
import { configured } from "@/lib/storage";
import { safeReturnTo } from "@/lib/yks-navigation";

export type ActionState = { error?: string; success?: string; pin?: string; expiresAt?: string; field?: "pin" | "password" };
const errorText = (error: unknown) => error instanceof Error && error.message === "ADMIN_REQUIRED"
  ? "Yönetici oturumu sona erdi. Yeniden giriş yapın."
  : "İşlem başarısız.";

export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  if (!configured()) return { error: "Önce SQLite ve giriş ayarları tamamlanmalı. README dosyasındaki adımları izleyin." };
  try {
    if (!await allowLogin()) return { error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." };
    if (form.get("mode") === "admin") {
      const email = String(form.get("email") ?? "").trim();
      const password = String(form.get("password") ?? "");
      if (!email || email.length > 254 || !password || password.length > 1024 || !await signInAdmin(email, password)) {
        return { error: "E-posta adresini ve şifreni kontrol et.", field: "password" };
      }
    } else {
      const pin = String(form.get("pin") ?? "").trim();
      if (!/^\d{10}$/.test(pin)) return { error: "10 haneli PIN’i kontrol et. Erişim süresi dolduysa yöneticiden yeni PIN iste.", field: "pin" };
      if (!await signInViewer(pin)) return { error: "PIN geçersiz veya süresi dolmuş. PIN’i kontrol et veya yöneticiden yenisini iste.", field: "pin" };
    }
  } catch { return { error: "Giriş yapılamadı. Veritabanı bağlantısını ve kurulumu kontrol edin." }; }
  redirect(safeReturnTo(form.get("returnTo")));
}

export async function logout() {
  try {
    await destroySession();
  } catch {
    throw new Error("Çıkış yapılamadı. Yeniden deneyin.");
  }
  redirect("/yks27/login");
}

export async function deleteExam(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = form.get("id");
  if (!isUuid(id)) return { error: "Geçersiz kayıt." };
  try {
    const db = getDatabase();
    transaction(db, () => {
      assertAdminSession(db, admin.sessionId);
      db.prepare("DELETE FROM exams WHERE id = ?").run(id.toLowerCase());
    });
  } catch (error) { return { error: errorText(error) }; }
  revalidatePath("/yks27/tyt");
  revalidatePath("/yks27/tyt/dashboard");
  revalidatePath("/yks27/admin");
  return { success: "Kayıt silindi." };
}

export async function createPin(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const label = String(form.get("label") ?? "").trim();
  const days = Number(form.get("days"));
  if (!label || label.length > 100 || !Number.isInteger(days) || days < 1 || days > 365) {
    return { error: "Ad ve 1–365 gün arasında süre girin." };
  }
  try {
    const { pin, expiresAt } = createViewerPin(getDatabase(), admin.sessionId, label, days);
    revalidatePath("/yks27/admin");
    return { pin, expiresAt, success: "PIN yalnızca şimdi gösterilir. Sayfadan ayrılmadan önce kopyalayıp paylaşın." };
  } catch (error) { return { error: errorText(error) }; }
}

export async function revokePin(_: ActionState, form: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = form.get("id");
  if (!isUuid(id)) return { error: "Geçersiz kayıt." };
  try { revokeViewerPin(getDatabase(), admin.sessionId, id.toLowerCase()); }
  catch (error) { return { error: errorText(error) }; }
  revalidatePath("/yks27/admin");
  return { success: "PIN ve bu PIN ile açılan oturumlar iptal edildi." };
}
