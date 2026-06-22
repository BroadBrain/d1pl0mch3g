import { NextResponse } from "next/server";
import { fail, ok } from "@/lib/http";
import { authService } from "@/server/services/auth.service";
import { setSessionCookie } from "@/server/auth/session";

export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(fail("Укажите имя пользователя и пароль."), { status: 400 });
    }

    const session = await authService.login(String(username).trim(), String(password));
    await setSessionCookie(session.userId);

    return NextResponse.json(ok({ username: session.username, name: session.name }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ошибка входа.";
    return NextResponse.json(fail(message), { status: 401 });
  }
}
