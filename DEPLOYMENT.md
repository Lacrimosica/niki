# Deployment Modes & Configuration

## Where each environment deploys

| Environment | Worker | Config used | How it deploys |
|---|---|---|---|
| Production | `gestionale-server` | top-level `wrangler.toml` | Automatically on every push to `main` (Cloudflare Workers Builds). `npm run deploy` does the same by hand. |
| Staging | `gestionale-server-staging` | `[env.staging]` | `npm run deploy:staging` |
| Demo | `gestionale-server-demo` | `[env.demo]` | `npm run deploy:demo` |

## Custom domains

The Pages project `niki` serves these frontend environments:

| Environment | URL | Pages deployment |
|---|---|---|
| Production | `https://niki.lacrimosica.com` | Production branch |
| Staging | `https://niki-staging.lacrimosica.com` | `staging` branch |
| Demo | `https://niki-demo.lacrimosica.com` | `demo` branch |

The `lacrimosica.com` zone is managed in the same Cloudflare account as Pages.
In **Workers & Pages → niki → Custom domains**, add all three hostnames.
Cloudflare creates the DNS records; make sure they are **Proxied**. For staging
and demo, edit the CNAME targets to the Pages branch aliases so each hostname
serves the intended branch:

| DNS name | CNAME target |
|---|---|
| `niki` | `niki.pages.dev` |
| `niki-staging` | `staging.niki.pages.dev` |
| `niki-demo` | `demo.niki.pages.dev` |

Add the domain in the Pages dashboard before creating or editing these records.
Branch aliases require Cloudflare-proxied DNS records.

The API remains on its existing `*.workers.dev` hostnames. The frontend build
files already target those API URLs; the worker's `CORS_ORIGIN` and `APP_URL`
must match the corresponding custom frontend domain. `GOOGLE_REDIRECT_BASE_URL`
remains on `workers.dev`, so Google OAuth callback URLs do not change.

After adding the Pages custom domains, redeploy the API environments so their
updated allowed origins and post-login redirect URLs take effect.

`wrangler deploy --env production` does **not** update production: it creates a separate
`gestionale-server-production` worker with no secrets. Don't use it.

Local `wrangler dev` reads the top-level config too, so local-only overrides (such as
`DEPLOYMENT_MODE=open`) belong in `.dev.vars`, never in the top-level `[vars]`.

Niki (formerly Gestionale-ETS) supports four deployment modes, controlled by the `DEPLOYMENT_MODE` environment variable. This replaces the older boolean `ALLOW_ORG_CREATION` flag with a more flexible enum-based approach.

---

## Deployment Modes

### `single_org` (Default)

**Use case:** Organization installs and runs the app for themselves only.

**Setup:**
- Set `DEPLOYMENT_MODE = "single_org"` in `wrangler.toml` (default — no action needed)
- Deploy normally

**Behavior:**
- On first visit, users see an interactive setup wizard to create their organization
- Form state persists across browser refreshes (localStorage-backed)
- Once setup is complete, no additional organizations can be created
- The `/signup` endpoint is not available
- `POST /api/setup` returns `409 Conflict` if called after first org is created
- Google OAuth users on a fresh database are automatically routed to setup with email pre-filled

**Security:**
- Rate limiting: max 5 setup attempts per IP per hour
- CSRF protection: setup endpoint requires a signed session token
- First-time Google users can skip password entry (account created automatically)

**Database:** Single D1 instance with one `organization` row

---

### `open`

**Use case:** SaaS or self-hosted deployment supporting multiple independent organizations. Anyone can create an organization.

**Setup:**
- Set `DEPLOYMENT_MODE = "open"` in `wrangler.toml` `[vars]`
- Optionally set in environment-specific sections: `[env.staging.vars]` / `[env.production.vars]`
- Deploy staging with `npm run deploy:staging`; production deploys from `main` (see [Where each environment deploys](#where-each-environment-deploys))

**Behavior:**
- First user to visit the app sees the setup wizard and creates organization #1
- Additional organizations can be created by visiting `/signup` (no authentication required)
- Each organization is isolated by `org_id` in the database
- Users can belong to multiple organizations with different roles per org
- API endpoints are scoped to the user's current organization (via JWT `orgId` claim)
- `/signup` link is visible in login error pages and post-login screens

**Security:**
- Rate limiting: max 5 setup attempts per IP per hour
- CSRF protection: setup endpoint requires a signed session token
- First-time Google users are routed to setup if no account exists

**Database:** Single D1 instance with multiple `organization` rows (one per tenant)

---

### `invite_only`

**Use case:** Controlled multi-tenant deployment. First organization created via setup wizard; additional organizations require an admin-issued invite token.

**Setup:**
- Set `DEPLOYMENT_MODE = "invite_only"` in `wrangler.toml`
- Deploy normally

**Behavior:**
- First user creates the first organization via setup wizard (no token required)
- Additional organization creation requires a valid invite token (issued by existing org admins)
- When a user attempts signup without a token, they see an error asking them to request an invite
- Admin users can issue org-creation invites (Settings → Organization invites). Each link works once, expires after 72 hours, can be tied to one email address, and can be revoked while unused
- Each organization is fully isolated by `org_id`

**Security:**
- Rate limiting: max 5 setup attempts per IP per hour
- CSRF protection: setup endpoint requires a signed session token
- Org creation tokens are single-use and time-limited (72 hours)
- Audit log records who issued and revoked which invites (`org_invite_created`, `org_invite_revoked`)

**Database:** Single D1 instance with multiple `organization` rows

---

### `closed`

**Use case:** Fully locked-down deployment. No new organizations can be created; only pre-existing users can access the system.

**Setup:**
- Set `DEPLOYMENT_MODE = "closed"` in `wrangler.toml`
- Deploy normally

**Behavior:**
- The setup wizard is completely disabled
- `GET /api/setup/status` returns `423 Locked`
- `POST /api/setup` returns `423 Locked`
- Only users with existing accounts can log in
- Admin invitation workflow can still add new users to existing orgs

**Use case:** Post-launch maintenance, data freeze, or administrative lock.

**Database:** Existing data remains untouched; no new organizations or setup attempts allowed

---

## Environment Variable Reference

### `DEPLOYMENT_MODE`

Controls how organizations can be created and accessed.

| Value | Single Org | Multiple Orgs | Public Signup | Invite Required |
|-------|:----------:|:-------------:|:-------------:|:---------------:|
| `single_org` | ✓ | ✗ | ✗ | N/A |
| `open` | ✓ | ✓ | ✓ | ✗ |
| `invite_only` | ✓ | ✓ | ✗ | ✓ |
| `closed` | ✗ | ✗ | ✗ | N/A |

**Location:** Set in `wrangler.toml` `[vars]` or override in environment-specific sections.

**Development:** Set in `server/.dev.vars` for local testing (default: `"open"`).

### Two-step sign-in: `MFA_ENCRYPTION_KEY`, `MFA_REQUIRED_ROLES`, `EMAIL_PROVIDER`

Password sign-ins can require a second step: a code from an authenticator app
(TOTP) or an emailed code. Google sign-ins skip it, since Google runs its own 2-step
verification. Users manage it under **Settings → Security**; a core admin can reset
another user's two-step sign-in from the users list.

| Variable | Kind | Effect |
|---|---|---|
| `MFA_ENCRYPTION_KEY` | secret | Encrypts authenticator secrets. Without it, authenticator apps are off. |
| `MFA_REQUIRED_ROLES` | var | Roles that must enrol on their next password sign-in. Default `core_admin,admin`; `""` turns enforcement off (demo). |
| `EMAIL_PROVIDER` | var | Unset: email codes **and email verification** are off. `log`: codes are printed to the Worker log (local dev only). |

Enforcement only applies when at least one method is available, so deploying the
code before setting the key never locks admins out.

Set the key once per environment (keep a copy: losing it disables every enrolled
authenticator, and users must be reset):

```bash
openssl rand -base64 32 | npx wrangler secret put MFA_ENCRYPTION_KEY --env production
openssl rand -base64 32 | npx wrangler secret put MFA_ENCRYPTION_KEY --env staging
```

**Email verification.** Once a real email provider is configured, every account
must confirm its address once, with an emailed code, before it can sign in with a
password. This is what stops someone who registered another person's email from
keeping access after the real owner links their Google account. Accounts are not
backfilled as verified on purpose.

### Backward Compatibility

If your deployment still uses the old `ALLOW_ORG_CREATION` variable, it will be automatically converted:
- `ALLOW_ORG_CREATION = "false"` → `DEPLOYMENT_MODE = "single_org"`
- `ALLOW_ORG_CREATION = "true"` → `DEPLOYMENT_MODE = "open"`

**Migration path:** Update `wrangler.toml` to use `DEPLOYMENT_MODE` at your next deployment window.

---

## Setup Wizard & Form Persistence

When deploying `single_org`, `open`, or `invite_only` modes, users see an interactive setup wizard on first visit. The wizard supports several advanced features:

### Form State Persistence

- All form data (except passwords) is persisted to browser localStorage
- If a user navigates away or closes the browser mid-setup, they can resume where they left off
- Form state is automatically cleared after successful organization creation
- Password and confirm-password fields are never stored locally

### Google OAuth Integration

- When a user attempts Google OAuth login on a fresh database, they are automatically routed to the setup wizard
- The wizard pre-fills the user's email from their Google account
- No password entry required for Google-authenticated users
- Account is created automatically with the Google ID linked

### Security

- CSRF protection: All setup submissions require a signed session token (30-minute expiry)
- Rate limiting: Maximum 5 setup attempts per IP address per hour (tracked in `setup_attempt` table)
- Audit logging: All successful setup operations are recorded in the `audit_event` table for compliance

---

## Migrating Between Modes

### Single-org → Open (or any multi-org mode)

1. Edit `wrangler.toml`: change `DEPLOYMENT_MODE` from `"single_org"` to `"open"` (or `"invite_only"`)
2. Redeploy: `wrangler deploy`
3. The existing organization is preserved; users can now create additional orgs
4. The `/signup` link will appear in the UI

No database migration needed — the mode only controls the app's acceptance of creation requests.

### Open/Invite-only → Single-org (not recommended)

1. Edit `wrangler.toml`: change `DEPLOYMENT_MODE` to `"single_org"`
2. Redeploy: `wrangler deploy`
3. Existing organizations remain but no new ones can be created
4. To remove unused organizations, delete them manually from the D1 dashboard (destructive operation — use with care)

### Any mode → Closed

1. Edit `wrangler.toml`: change `DEPLOYMENT_MODE` to `"closed"`
2. Redeploy: `wrangler deploy`
3. All setup endpoints immediately return 423 Locked
4. Existing users can still log in; no new orgs or users can be created

---

## Production Checklist

- [ ] Choose appropriate `DEPLOYMENT_MODE` for your use case
- [ ] Set `DEPLOYMENT_MODE` in the top-level `[vars]` section of `wrangler.toml` (production uses the top-level config, not `[env.production]`)
- [ ] Run all pending migrations: `npm run db:migrate:production`
- [ ] Verify `CORS_ORIGIN` is set to your production frontend URL
- [ ] Verify `GOOGLE_REDIRECT_BASE_URL` matches your Workers URL (registered in Google Cloud Console)
- [ ] Set `JWT_SECRET` on the production worker: `wrangler secret put JWT_SECRET --name gestionale-server`
- [ ] If using `invite_only` mode, ensure admin users can issue org-creation invites (Settings → Organization invites)
- [ ] Test org creation (if applicable):
  - Visit the setup wizard (should pre-fill email if Google OAuth was used)
  - Verify setup token is issued and required on POST
  - Complete setup and verify org is created
  - Reload browser mid-setup and verify form state is restored
- [ ] Verify rate limiting works: attempt 6 rapid setup requests from same IP, expect 429 on 6th
- [ ] Review audit logs to confirm setup events are recorded
- [ ] Verify JWT payload includes `orgId` for multi-tenant setups
- [ ] Test deployment mode behavior:
  - Single-org mode: Verify 2nd org creation is rejected with 409
  - Open mode: Verify unlimited orgs can be created
  - Invite-only mode: Verify org creation without token is rejected
  - Closed mode: Verify all setup endpoints return 423

---

## Troubleshooting

**Setup wizard shows "Account non trovato" on Google login (fresh database)?**
- This should be automatically handled: fresh DB should redirect to setup with email pre-filled
- Verify that migrations 0059 and 0060 have been applied
- Check `DEPLOYMENT_MODE` is not set to `"closed"`
- Restart the backend: `npm run dev` or restart wrangler

**Setup endpoint returns 401 Unauthorized?**
- The setup token may have expired (30-minute TTL)
- Frontend should automatically refresh the token before submission
- If the issue persists, clear browser localStorage and reload: `localStorage.clear()`

**Rate limiting: "Too many setup attempts" but user hasn't tried 5 times?**
- Rate limiting is per IP address, not per user
- Multiple users on the same network will share the limit
- For development, test from different IPs or wait 1 hour for the limit to reset

**`/signup` link not visible in UI?**
- Verify `DEPLOYMENT_MODE` is set to `"open"` or `"invite_only"` (not `"single_org"`)
- Check browser console — frontend logs the deployment mode on load
- Restart the dev server: `npm run dev`
- Clear browser cache and localStorage

**Setup wizard form state not persisting?**
- Verify browser allows localStorage (not in incognito/private mode)
- Check browser console for errors: `localStorage.getItem('setup_wizard_v2')`
- If localStorage is disabled, form state will not persist (but setup can still complete)

**CSRF token issue: "Invalid setup session token"?**
- Ensure frontend fetches setup token before submitting: `GET /api/setup/token`
- Verify token is sent as `Authorization: Bearer <token>` header
- Tokens expire after 30 minutes; frontend should refresh if necessary
- If issues persist, the server may be on a different time than client — check system clocks

---

## Database Migrations

The following migrations support the new deployment mode system:

- **0059_audit_event.sql**: Creates `audit_event` table for logging setup attempts and org creation
- **0060_setup_attempt.sql**: Creates `setup_attempt` table for rate limiting (IP-based, 5/hour)

These must be applied before using the new deployment modes:

```bash
npm run db:migrate:production
```

### One-off: link legacy agenda member names

Older agenda items stored members as plain names in `agenda_item.workflow_data.members`; the app now links people in `agenda_item_person` and shows legacy names read-only. `server/scripts/link-legacy-agenda-members.mjs` links names that match exactly one person in the same org (case/whitespace-insensitive "First Last") and leaves the rest as text.

The script only reads the database. It never writes to it: `--apply` writes a SQL file that you review and run yourself. Run it from `server/`, against staging first:

```bash
# 1. Dry run: prints what would be linked and which names stay as text
node scripts/link-legacy-agenda-members.mjs -- niki-db-staging --remote --env staging

# 2. Write the SQL file (still no database changes)
node scripts/link-legacy-agenda-members.mjs --apply --out legacy-links-staging.sql -- niki-db-staging --remote --env staging

# 3. Review the file, then run it
npx wrangler d1 execute niki-db-staging --remote --env staging --file legacy-links-staging.sql
```

For production use `-- niki-db --remote --env production`. Every statement is guarded on the item's current `workflow_data`, so re-running the file, or running it after someone edited an item, won't overwrite newer data. Names reported as `ambiguous` or `no_match` can be fixed by picking the people on the assembly page.
- **0067_two_step_sign_in.sql**: `user.email_verified_at`, `user_mfa`, `mfa_recovery_code`, `mfa_challenge`.

> **Check before the first migration after Nov 2026.** `[env.production]` and
> `[env.staging]` previously pointed `migrations_dir` at `drizzle/migrations`, which
> holds only the per-environment subfolders; they now point at `drizzle/migrations/prod`
> and `drizzle/migrations/staging`. Before applying, list what wrangler thinks is
> pending:
>
> ```bash
> npx wrangler d1 migrations list niki-db --remote --env production
> ```
>
> Only `0067_two_step_sign_in.sql` should be pending. If older files show up, the
> database recorded them under other names: do **not** apply; record them in
> `d1_migrations` first (or run 0067 by hand with `wrangler d1 execute --file`).

---

## Future Enhancements

- Email domain whitelist/blacklist for org creation (open mode)
- Organization deletion endpoint with cascade delete
- Org quota management and billing integration
- Invite token UI in admin settings (currently implemented in API only)
- Setup wizard analytics and funnel tracking
