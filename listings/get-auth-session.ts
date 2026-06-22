import { getSessionUserId } from "@/server/auth/session";
import { authService } from "@/server/services/auth.service";
import type { AuthSession } from "@/server/services/auth.service";

export type { AuthSession };

export async function getAuthSession(): Promise<AuthSession> {
  const userId = await getSessionUserId();
  if (!userId) throw new Error("Не авторизован.");

  const session = await authService.getSession(userId);
  if (!session) throw new Error("Сессия недействительна.");

  return session;
}
