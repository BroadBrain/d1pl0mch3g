import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";

const SALT_ROUNDS = 10;

// Старый формат хэша (SHA-256, hex). Используется только для проверки
// паролей, созданных до перехода на bcrypt, с последующей миграцией.
function legacyHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function isLegacyHash(hash: string): boolean {
  return !hash.startsWith("$2");
}

export async function hashPassword(value: string): Promise<string> {
  return bcrypt.hash(value, SALT_ROUNDS);
}

export async function verifyPassword(value: string, hash: string): Promise<boolean> {
  // bcrypt-хэши начинаются с "$2"; прочие считаем устаревшими SHA-256
  if (isLegacyHash(hash)) return legacyHash(value) === hash;
  return bcrypt.compare(value, hash);
}
