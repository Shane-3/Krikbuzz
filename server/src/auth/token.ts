import { jwtVerify, SignJWT } from "jose";

const ALGORITHM = "HS256";

export interface Tokens {
  sign(userId: string): Promise<string>;
  /** The user id, or null if the token is not ours, was changed, or has expired. */
  read(token: string): Promise<string | null>;
}

/** The token says who the user is and nothing else. The role is not in it, so no code can trust it from there (M1.3). */
export function createTokens(secret: string): Tokens {
  const key = new TextEncoder().encode(secret);
  return {
    sign: (userId) =>
      new SignJWT().setProtectedHeader({ alg: ALGORITHM }).setSubject(userId).setIssuedAt().setExpirationTime("7d").sign(key),
    async read(token) {
      try {
        // The algorithm is fixed here. A token must not choose how it is checked.
        const { payload } = await jwtVerify(token, key, { algorithms: [ALGORITHM], requiredClaims: ["sub", "exp"] });
        return payload.sub ?? null;
      } catch {
        return null;
      }
    },
  };
}
