import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function scryptPassword(value: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(value, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = await scryptPassword(password, salt);
  return salt + ":" + hash.toString("hex");
}

export async function verifyPassword(password: string, storedValue: string) {
  const [salt, storedHash] = storedValue.split(":");
  if (!salt || !storedHash) return false;
  const derivedHash = await scryptPassword(password, salt);
  const storedBuffer = Buffer.from(storedHash, "hex");
  return storedBuffer.length === derivedHash.length && timingSafeEqual(storedBuffer, derivedHash);
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function randomOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function hashToken(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
