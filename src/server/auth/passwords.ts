import "server-only";

import bcrypt from "bcryptjs";

/**
 * Passwords are never stored. We keep a bcrypt hash, which is slow to compute
 * on purpose so that a stolen database cannot be brute-forced quickly.
 * Cost 10 takes roughly 50-100 ms on a small server.
 */
const BCRYPT_COST = 10;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
