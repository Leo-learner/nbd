import {
  createAuthGate,
  type AuthGate,
  type HeadersLike,
} from "../lib/dkz-gate/dkz-gate.js";
import type { Config } from "../config.js";
import type { Db, Row } from "../db/index.js";

export type OwnerAccess =
  | { ok: true; user: Row }
  | { ok: false; access: "signed-out" | "reauth-required" | "not-owner" };

/**
 * The one NBD owner, signed in with the shared dkz12345 unified account. The
 * session JWT (Bearer header or `__dkz_session` cookie) is verified locally
 * with dkz-auth's RS256 public key; the owner policy in dkz-gate decides
 * whether the password login is fresh enough for NBD (within the last hour).
 */
export class OwnerService {
  private gate: AuthGate | null;
  constructor(
    private db: Db,
    private config: Config,
  ) {
    this.gate = config.auth
      ? createAuthGate({
          jwtKey: config.auth.jwtKey,
          siteOrigin: config.publicOrigin,
          ...(config.auth.issuer ? { issuer: config.auth.issuer } : {}),
        })
      : null;
  }
  async check(headers: HeadersLike): Promise<OwnerAccess> {
    if (!this.gate || !this.config.auth)
      return { ok: false, access: "signed-out" };
    const result = await this.gate.requireOwner(headers, {
      ownerUserId: this.config.auth.ownerUserId,
      site: "nbd",
    });
    if (!result.ok)
      return {
        ok: false,
        access:
          result.status === 401
            ? "signed-out"
            : result.reason === "not-owner"
              ? "not-owner"
              : "reauth-required",
      };
    const user = this.db
      .prepare("SELECT * FROM users ORDER BY created_at LIMIT 1")
      .get() as Row | undefined;
    // No owner row yet means the server was never initialised with create-owner.
    return user ? { ok: true, user } : { ok: false, access: "signed-out" };
  }
}
