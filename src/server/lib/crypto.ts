import { randomBytes } from "node:crypto";

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const sha256 = (input: string) => new Bun.CryptoHasher("sha256").update(input).digest("hex");

// Exactly 32 characters so every byte maps uniformly, without look-alikes.
const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
export function randomSlug(length = 6): string {
  let slug = "";
  for (const byte of randomBytes(length)) slug += alphabet[byte % alphabet.length];
  return slug;
}

export const hashPassword = (password: string) => Bun.password.hash(password, "argon2id");
export async function verifyPassword(password: string, hash: string | null | undefined) {
  if (!hash || !password || password.length > 256) return false;
  return Bun.password.verify(password, hash);
}
