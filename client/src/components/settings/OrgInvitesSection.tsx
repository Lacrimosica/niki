import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, ChevronDown, Copy, Loader2, Send, Trash2 } from 'lucide-react';
import { useOrgInvites, type OrgInvite } from '../../hooks/useOrgInvites';
import { apiErrorMessage } from '../../lib/api-error';

interface OrgInvitesSectionProps {
  expanded: boolean;
  onToggle: () => void;
}

const statusStyles: Record<OrgInvite['status'], string> = {
  pending: 'border-info-700 text-info-300',
  used: 'border-success-700 text-success-300',
  expired: 'border-neutral-700 text-neutral-500',
};

export const OrgInvitesSection = ({ expanded, onToggle }: OrgInvitesSectionProps) => {
  const { t, i18n } = useTranslation();
  const { invites, loading, loadFailed, createInvite, revokeInvite } = useOrgInvites(expanded);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ tone: 'ok', text: success });
    } catch (err: unknown) {
      setMessage({ tone: 'error', text: apiErrorMessage(err) ?? failure });
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    void run(
      async () => {
        await createInvite(email);
        setEmail('');
      },
      t('settings.orgInvites.created'),
      t('settings.orgInvites.errorCreating'),
    );
  };

  const handleCopy = async (invite: OrgInvite) => {
    if (!invite.url) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopiedId(invite.id);
    } catch {
      setMessage({ tone: 'error', text: t('settings.orgInvites.errorCopying') });
    }
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleString(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <section className="bg-neutral-900 border border-neutral-800 rounded-xl p-5 shadow-xl space-y-4">
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between hover:opacity-80 transition-opacity"
      >
        <div className="flex items-center gap-3">
          <Building2 className="text-info-400" />
          <div className="text-left">
            <h2 className="text-lg font-semibold text-fg">{t('settings.orgInvites.title')}</h2>
            <p className="text-sm text-neutral-500">{t('settings.orgInvites.description')}</p>
          </div>
        </div>
        <ChevronDown size={20} className={`text-neutral-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="space-y-4 max-w-3xl mx-auto">
          <form onSubmit={handleCreate} className="space-y-2">
            <label htmlFor="org-invite-email" className="block text-sm font-medium text-neutral-300">
              {t('settings.orgInvites.emailLabel')}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="org-invite-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="admin@example.org"
                disabled={busy}
                className="flex-1 bg-neutral-950 border border-neutral-700 rounded-lg px-3 py-2 text-fg placeholder-neutral-500 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 bg-info-700 hover:bg-info-600 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                {t('settings.orgInvites.create')}
              </button>
            </div>
            <p className="text-xs text-neutral-500">{t('settings.orgInvites.hint')}</p>
          </form>

          {message && (
            <p role="status" className={`text-sm ${message.tone === 'error' ? 'text-danger-400' : 'text-success-400'}`}>
              {message.text}
            </p>
          )}

          {loading && <p className="text-sm text-neutral-500">{t('settings.orgInvites.loading')}</p>}
          {loadFailed && <p className="text-sm text-danger-400">{t('settings.orgInvites.errorLoading')}</p>}
          {invites?.length === 0 && <p className="text-sm text-neutral-500">{t('settings.orgInvites.empty')}</p>}

          <ul className="space-y-2">
            {invites?.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center gap-3 bg-neutral-950 border border-neutral-800 rounded-lg p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-fg truncate">{invite.email ?? t('settings.orgInvites.anyone')}</p>
                  <p className="text-xs text-neutral-500">
                    {invite.usedAt
                      ? t('settings.orgInvites.usedAt', { date: formatDate(invite.usedAt) })
                      : t(`settings.orgInvites.${invite.status === 'expired' ? 'expiredAt' : 'expiresAt'}`, {
                          date: formatDate(invite.expiresAt),
                        })}
                  </p>
                </div>
                <span className={`rounded-full border px-2 py-0.5 text-xs ${statusStyles[invite.status]}`}>
                  {t(`settings.orgInvites.status.${invite.status}`)}
                </span>
                {invite.url && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(invite)}
                    className="inline-flex items-center gap-1.5 text-sm text-info-400 hover:text-info-300"
                  >
                    <Copy size={14} />
                    {copiedId === invite.id ? t('settings.orgInvites.copied') : t('settings.orgInvites.copy')}
                  </button>
                )}
                {invite.status === 'pending' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => revokeInvite(invite.id),
                        t('settings.orgInvites.revoked'),
                        t('settings.orgInvites.errorRevoking'),
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-sm text-danger-400 hover:text-danger-300 disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    {t('settings.orgInvites.revoke')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
