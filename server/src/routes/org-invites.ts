import { Hono, type Context } from 'hono';
import { sign } from 'hono/jwt';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { desc, eq, isNull } from 'drizzle-orm';
import { auditEvent, invite } from '../db/schema';
import { parseDeploymentMode } from '../lib/deployment-mode';
import { orgContext, type OrgContext } from '../lib/org-context';
import { ORG_CREATION_INVITE_ROLE, ORG_INVITE_TTL_SECONDS, orgInviteStatus } from '../lib/org-invites';
import { clientIp } from '../lib/rate-limit';

type Bindings = {
  DB: D1Database;
  JWT_SECRET: string;
  APP_URL?: string;
  DEPLOYMENT_MODE?: string;
};

type InviteRow = typeof invite.$inferSelect;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const orgInvitesRouter = new Hono<{ Bindings: Bindings }>();

/** Org context for admins; a user-management permission alone is not enough. */
function adminContext(c: Context): OrgContext | Response {
  const ctx = orgContext(c, 'settings.users.manage');
  if (ctx instanceof Response) return ctx;
  if (!['core_admin', 'admin'].includes(ctx.payload.role)) {
    return c.json({ error: 'Only administrators can manage organization invites' }, 403);
  }
  return ctx;
}

function toResponse(row: InviteRow, appUrl: string) {
  const status = orgInviteStatus(row);
  return {
    id: row.id,
    email: row.email,
    status,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    // Only a link that still works is worth handing back.
    url: status === 'pending' ? `${appUrl}/signup?invite=${encodeURIComponent(row.token)}` : null,
  };
}

const appUrlOf = (env: Bindings) => env.APP_URL ?? 'http://localhost:5173';

async function recordAudit(
  db: DrizzleD1Database,
  event: { eventType: string; actorId: string; orgId: string; ip: string; payload: Record<string, unknown> },
) {
  try {
    await db.insert(auditEvent).values({
      id: crypto.randomUUID(),
      ...event,
      payload: JSON.stringify(event.payload),
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Failed to create audit event:', err);
  }
}

// GET /api/org-invites: organization invites issued from the caller's org
orgInvitesRouter.get('/', async (c) => {
  const ctx = adminContext(c);
  if (ctx instanceof Response) return ctx;

  const rows = await ctx.db.select().from(invite)
    .where(ctx.scoped(invite.orgId, eq(invite.role, ORG_CREATION_INVITE_ROLE)))
    .orderBy(desc(invite.createdAt))
    .all();
  return c.json(rows.map((row) => toResponse(row, appUrlOf(c.env))));
});

// POST /api/org-invites: issue a single-use link that creates a new organization
orgInvitesRouter.post('/', async (c) => {
  const ctx = adminContext(c);
  if (ctx instanceof Response) return ctx;

  // In the other modes the link would be useless (single_org, closed) or unnecessary (open).
  if (parseDeploymentMode(c.env.DEPLOYMENT_MODE) !== 'invite_only') {
    return c.json({ error: 'Organization invites are only available in invite_only mode' }, 409);
  }

  const body: unknown = await c.req.json().catch(() => null);
  const rawEmail = typeof body === 'object' && body !== null && 'email' in body ? body.email : undefined;
  if (rawEmail !== undefined && rawEmail !== null && typeof rawEmail !== 'string') {
    return c.json({ error: 'Invalid email address' }, 400);
  }
  const email = rawEmail?.trim().toLowerCase() || null;
  if (email && !EMAIL_PATTERN.test(email)) {
    return c.json({ error: 'Invalid email address' }, 400);
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const token = await sign(
    { type: ORG_CREATION_INVITE_ROLE, inviteId: id, exp: Math.floor(now / 1000) + ORG_INVITE_TTL_SECONDS },
    c.env.JWT_SECRET,
  );
  const [row] = await ctx.db.insert(invite).values({
    id,
    orgId: ctx.orgId,
    email,
    token,
    role: ORG_CREATION_INVITE_ROLE,
    createdByUserId: ctx.payload.sub,
    expiresAt: new Date(now + ORG_INVITE_TTL_SECONDS * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
  }).returning();

  await recordAudit(ctx.db, {
    eventType: 'org_invite_created',
    actorId: ctx.payload.sub,
    orgId: ctx.orgId,
    ip: clientIp(c),
    payload: { inviteId: id, email },
  });

  return c.json(toResponse(row, appUrlOf(c.env)), 201);
});

// DELETE /api/org-invites/:id: revoke an unused invite. Setup requires the row, so
// removing it makes the signed link worthless.
orgInvitesRouter.delete('/:id', async (c) => {
  const ctx = adminContext(c);
  if (ctx instanceof Response) return ctx;

  const id = c.req.param('id');
  const removed = await ctx.db.delete(invite)
    .where(ctx.scoped(
      invite.orgId,
      eq(invite.id, id),
      eq(invite.role, ORG_CREATION_INVITE_ROLE),
      isNull(invite.usedAt),
    ))
    .returning({ email: invite.email });
  if (removed.length === 0) {
    return c.json({ error: 'Invite not found or already used' }, 404);
  }

  await recordAudit(ctx.db, {
    eventType: 'org_invite_revoked',
    actorId: ctx.payload.sub,
    orgId: ctx.orgId,
    ip: clientIp(c),
    payload: { inviteId: id, email: removed[0].email },
  });

  return c.json({ success: true });
});

export default orgInvitesRouter;
