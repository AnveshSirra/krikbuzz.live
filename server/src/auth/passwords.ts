import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 12;

export function isValidPassword(password: string): boolean {
  return Array.from(password).length >= 12 && Buffer.byteLength(password, "utf8") <= 72;
}

export function isSupportedPasswordForLogin(password: string): boolean {
  return Buffer.byteLength(password, "utf8") <= 72;
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}
