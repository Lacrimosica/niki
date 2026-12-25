import { verify } from 'hono/jwt';

/**
 * Organization-creation invites share the `invite` table with member invites.
 * This value in the `role` column marks them. It is deliberately not a real org
 * role, so a row can never grant membership in the inviting org.
 */
export const ORG_CREATION_INVITE_ROLE = 'org_creation';

export const ORG_INVITE_TTL_SECONDS = 72 * 60 * 60;

/** True when `token` is a signed, unexpired token of type 'org_creation'. */
export async function isOrgCreationToken(token: string, secret: string): Promise<boolean> {
  try {
    const payload = await verify(token, secret, 'HS256') as { type?: string };
    return payload.type === ORG_CREATION_INVITE_ROLE;
  } catch {
    return false;
  }
}

type InviteState = { usedAt: string | null; expiresAt: string };

export type OrgInviteStatus = 'pending' | 'used' | 'expired';

export function orgInviteStatus(record: InviteState, now: Date = new Date()): OrgInviteStatus {
  if (record.usedAt) return 'used';
  return new Date(record.expiresAt) < now ? 'expired' : 'pending';
}
