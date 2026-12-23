import { hash, verify } from "@node-rs/argon2";

/** argon2id with a random salt, 19 MiB and 2 passes: the library's defaults, which a test pins. */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

// The hash of a value nobody can type, made once on first use.
let nobody: Promise<string> | undefined;

/**
 * With no user, a hash is still checked. Otherwise an unknown email would answer some 15 ms
 * sooner than a wrong password, and the time alone would say which emails have accounts (M1.5).
 */
export async function passwordMatches(storedHash: string | undefined, password: string): Promise<boolean> {
  nobody ??= hashPassword(crypto.randomUUID());
  const matches = await verify(storedHash ?? (await nobody), password);
  return storedHash !== undefined && matches;
}
