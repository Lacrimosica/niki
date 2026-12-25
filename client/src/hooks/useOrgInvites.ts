import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE_URL } from '../config';

/** An organization-creation invite as admins see it in Settings. */
export interface OrgInvite {
  id: string;
  email: string | null;
  status: 'pending' | 'used' | 'expired';
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  /** The signup link; null once the invite is used or expired. */
  url: string | null;
}

/** What the setup wizard learns about the invite in its link. */
export interface OrgInviteDetails {
  email: string | null;
  invitedBy: string;
  expiresAt: string;
}

/** Loads the invites issued by the current organization while `enabled`. */
export function useOrgInvites(enabled: boolean) {
  const [invites, setInvites] = useState<OrgInvite[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(
    () =>
      axios
        .get<OrgInvite[]>(`${API_BASE_URL}/org-invites`)
        .then((response) => {
          setInvites(response.data);
          setLoadFailed(false);
        })
        .catch(() => setLoadFailed(true)),
    [],
  );

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const createInvite = async (email: string) => {
    const response = await axios.post<OrgInvite>(`${API_BASE_URL}/org-invites`, { email: email.trim() || null });
    setInvites((prev) => [response.data, ...(prev ?? [])]);
    return response.data;
  };

  const revokeInvite = async (id: string) => {
    await axios.delete(`${API_BASE_URL}/org-invites/${id}`);
    setInvites((prev) => prev?.filter((item) => item.id !== id) ?? null);
  };

  return { invites, loading: enabled && !invites && !loadFailed, loadFailed, createInvite, revokeInvite };
}

/** Checks the invite token from a signup link. Does nothing without a token. */
export function useOrgInviteLookup(token: string | null) {
  const [result, setResult] = useState<{ token: string; invite?: OrgInviteDetails; failed?: boolean } | null>(null);

  useEffect(() => {
    if (!token) return;
    let stale = false;
    axios
      .get<OrgInviteDetails>(`${API_BASE_URL}/setup/invites/${encodeURIComponent(token)}`)
      .then((response) => {
        if (!stale) setResult({ token, invite: response.data });
      })
      .catch(() => {
        if (!stale) setResult({ token, failed: true });
      });
    return () => {
      stale = true;
    };
  }, [token]);

  const current = result?.token === token ? result : null;
  return { invite: current?.invite, failed: !!current?.failed, loading: !!token && !current };
}
