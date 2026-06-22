import { userRepository } from "@/server/repositories/user.repository";
import { hashPassword, verifyPassword, isLegacyHash } from "@/server/auth/password";

export interface AuthSession {
  userId: string;
  username: string;
  name: string;
}

function validateUsername(username: string): string | null {
  if (username.length < 3) return "Имя пользователя должно быть не менее 3 символов.";
  if (username.length > 30) return "Имя пользователя не может быть длиннее 30 символов.";
  if (!/^[a-zA-Z0-9_а-яА-ЯёЁ]+$/.test(username)) return "Имя пользователя содержит недопустимые символы.";
  return null;
}

function validatePassword(password: string): string | null {
  if (password.length < 4) return "Пароль должен быть не менее 4 символов.";
  return null;
}

export const authService = {
  async login(username: string, password: string): Promise<AuthSession> {
    const user = await userRepository.findByUsername(username);
    if (!user) throw new Error("Пользователь с таким именем не найден.");
    if (!(await verifyPassword(password, user.passwordHash))) throw new Error("Неверный пароль.");
    // Прозрачная миграция: пароли в старом формате (SHA-256) перехэшируются в bcrypt при входе
    if (isLegacyHash(user.passwordHash)) {
      await userRepository.updatePassword(user.id, await hashPassword(password));
    }
    return { userId: user.id, username: user.username!, name: user.name };
  },

  async register(username: string, password: string): Promise<AuthSession> {
    const usernameErr = validateUsername(username);
    if (usernameErr) throw new Error(usernameErr);

    const passwordErr = validatePassword(password);
    if (passwordErr) throw new Error(passwordErr);

    const existing = await userRepository.findByUsername(username);
    if (existing) throw new Error("Пользователь с таким именем уже существует.");

    const user = await userRepository.create({
      username,
      email: `${username}@local`,
      passwordHash: await hashPassword(password),
      name: username,
    });

    return { userId: user.id, username: user.username!, name: user.name };
  },

  async getSession(userId: string): Promise<AuthSession | null> {
    const user = await userRepository.findById(userId);
    if (!user) return null;
    return { userId: user.id, username: user.username!, name: user.name };
  },
};
