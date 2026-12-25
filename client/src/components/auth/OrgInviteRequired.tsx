import { useTranslation } from 'react-i18next';

/** Shown instead of the setup wizard when a new organization needs a valid invite. */
export function OrgInviteRequired({ invalid }: { invalid: boolean }) {
  const { t } = useTranslation();
  const reason = invalid ? 'invalid' : 'required';
  return (
    <div className="min-h-screen bg-gradient-to-br from-neutral-900 via-neutral-800 to-neutral-900 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-neutral-800 rounded-lg shadow-2xl p-8 border border-neutral-700 text-center space-y-4">
        <h1 className="text-2xl font-bold text-fg">{t(`setup.invite.${reason}Title`)}</h1>
        <p className="text-neutral-300">{t(`setup.invite.${reason}Message`)}</p>
        <a
          href="/"
          className="inline-block px-6 py-2 bg-accent-600 hover:bg-accent-700 text-white rounded-lg transition-colors"
        >
          {t('setup.invite.backToSignIn')}
        </a>
      </div>
    </div>
  );
}
