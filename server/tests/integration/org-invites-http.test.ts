import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import app from '../../src/index';
import { initializeMiniflare, cleanupMiniflare, getMiniflareDB, getMiniflareRawDB } from '../setup/miniflare-context';
import { resetTestDatabase } from '../setup/db-reset';
import { createTestOrganization, createTestUser, createTestOrganizationUser } from '../setup/fixtures';
import * as schema from '../../src/db/schema';

const JWT_SECRET = 'test-jwt-secret-min-32-characters-long!!';
const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

type InviteBody = { id: string; email: string | null; status: string; url: string | null; error?: string };

function request(method: string, path: string, token?: string, body?: unknown, mode = 'invite_only') {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, {
    DB: getMiniflareRawDB(),
    JWT_SECRET,
    APP_URL: 'https://app.test',
    DEPLOYMENT_MODE: mode,
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    GOOGLE_REDIRECT_BASE_URL: 'https://api.test',
  });
}

async function member(orgId: string, email: string, role = 'admin', permissions = ['settings.users.manage']) {
  const user = await createTestUser({ email });
  await createTestOrganizationUser(user.id, orgId, { role, permissions: JSON.stringify(permissions) });
  return sign({ sub: user.id, email, orgId, role, permissions, exp: inOneHour() }, JWT_SECRET);
}

async function issue(session: string, email?: string) {
  const res = await request('POST', '/api/org-invites', session, { email });
  expect(res.status).toBe(201);
  const body = await res.json() as InviteBody;
  return { ...body, token: new URL(body.url!).searchParams.get('invite')! };
}

async function setup(orgCreationToken: string | undefined, slug: string, adminEmail = `${slug}@new.test`) {
  const setupToken = await sign({ type: 'setup_session', exp: inOneHour() }, JWT_SECRET);
  return request('POST', '/api/setup', setupToken, {
    orgName: 'New Org', shortName: 'NEW', slug, adminEmail, adminPassword: 'password123', orgCreationToken,
  });
}

describe('Organization invites over HTTP', () => {
  let orgId: string;
  let admin: string;

  beforeEach(async () => {
    await initializeMiniflare();
    await resetTestDatabase();
    orgId = (await createTestOrganization()).id;
    admin = await member(orgId, 'admin@first.test');
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await cleanupMiniflare();
  });

  it('issues a link that creates one separate organization', async () => {
    const invite = await issue(admin);
    expect(invite.url).toMatch(/^https:\/\/app\.test\/signup\?invite=/);
    expect((await request('GET', `/api/setup/invites/${invite.token}`)).status).toBe(200);

    const created = await setup(invite.token, 'second');
    expect(created.status).toBe(200);
    const { user } = await created.json() as { user: { orgId: string } };
    expect(user.orgId).not.toBe(orgId);

    expect((await setup(invite.token, 'third')).status).toBe(403);
    expect((await request('GET', `/api/setup/invites/${invite.token}`)).status).toBe(400);
    const list = await (await request('GET', '/api/org-invites', admin)).json() as InviteBody[];
    expect(list).toMatchObject([{ id: invite.id, status: 'used', url: null }]);
  });

  it('still refuses a new organization without an invite', async () => {
    expect((await setup(undefined, 'uninvited')).status).toBe(403);
  });

  it('accepts an email-bound invite only for that address, and does not burn it on a mismatch', async () => {
    const invite = await issue(admin, ' Boss@New.test ');
    expect(invite.email).toBe('boss@new.test');

    expect((await setup(invite.token, 'second', 'other@new.test')).status).toBe(403);
    expect((await setup(invite.token, 'second', 'Boss@new.test')).status).toBe(200);
  });

  it('makes a revoked link useless', async () => {
    const invite = await issue(admin);
    expect((await request('DELETE', `/api/org-invites/${invite.id}`, admin)).status).toBe(200);

    expect((await setup(invite.token, 'second')).status).toBe(403);
    expect((await request('GET', `/api/setup/invites/${invite.token}`)).status).toBe(404);
    expect((await request('DELETE', `/api/org-invites/${invite.id}`, admin)).status).toBe(404);
  });

  it('refuses an expired invite', async () => {
    const invite = await issue(admin);
    await getMiniflareDB().update(schema.invite).set({ expiresAt: '2020-01-01T00:00:00.000Z' })
      .where(eq(schema.invite.id, invite.id)).run();

    expect((await setup(invite.token, 'second')).status).toBe(403);
    expect((await request('GET', `/api/setup/invites/${invite.token}`)).status).toBe(400);
  });

  it('never adds the holder to the inviting org through Google sign-in', async () => {
    const invite = await issue(admin);
    const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const idToken = `${b64url({ alg: 'none' })}.${b64url({ sub: 'g-1', email: 'outsider@new.test', email_verified: true })}.sig`;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id_token: idToken }), { status: 200 })));
    const state = await sign({ type: 'login', inviteToken: invite.token, exp: inOneHour() }, JWT_SECRET);

    const res = await request('GET', `/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`);

    expect(decodeURIComponent(res.headers.get('Location') ?? '')).toContain('Invite not found');
    const outsider = await getMiniflareDB().select().from(schema.user).where(eq(schema.user.email, 'outsider@new.test')).get();
    expect(outsider).toBeUndefined();
    expect((await setup(invite.token, 'second')).status).toBe(200);
  });

  it('lets only admins issue, list and revoke', async () => {
    const invite = await issue(admin);
    const manager = await member(orgId, 'manager@first.test', 'manager');
    const viewer = await member(orgId, 'viewer@first.test', 'viewer', ['settings.view']);

    for (const session of [manager, viewer]) {
      expect((await request('POST', '/api/org-invites', session, {})).status).toBe(403);
      expect((await request('GET', '/api/org-invites', session)).status).toBe(403);
      expect((await request('DELETE', `/api/org-invites/${invite.id}`, session)).status).toBe(403);
    }
    expect((await request('GET', '/api/org-invites')).status).toBe(401);
  });

  it('keeps invites private to the org that issued them', async () => {
    const invite = await issue(admin);
    const other = await member((await createTestOrganization()).id, 'admin@other.test');

    expect(await (await request('GET', '/api/org-invites', other)).json()).toEqual([]);
    expect((await request('DELETE', `/api/org-invites/${invite.id}`, other)).status).toBe(404);
  });

  it('issues invites only in invite_only mode and rejects a bad email', async () => {
    for (const mode of ['single_org', 'open', 'closed']) {
      expect((await request('POST', '/api/org-invites', admin, {}, mode)).status).toBe(409);
    }
    expect((await request('POST', '/api/org-invites', admin, { email: 'nope' })).status).toBe(400);
  });

  it('records who issued and revoked an invite', async () => {
    const invite = await issue(admin);
    await request('DELETE', `/api/org-invites/${invite.id}`, admin);

    for (const eventType of ['org_invite_created', 'org_invite_revoked']) {
      const event = await getMiniflareDB().select().from(schema.auditEvent)
        .where(and(eq(schema.auditEvent.eventType, eventType), eq(schema.auditEvent.orgId, orgId))).get();
      expect(event?.actorId).toBeTruthy();
      expect(JSON.parse(event!.payload!)).toMatchObject({ inviteId: invite.id });
    }
  });
});
