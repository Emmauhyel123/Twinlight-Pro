import React, { useRef, useState } from 'react';
import { Cloud, CloudCheck, CloudOff, Download, RefreshCw } from 'lucide-react';
import type { AppLanguage, CoupleInfo, ThemeMode, UserProfile } from '../shared/types';
import { loadCloudPreferences, syncUserBundleToFirestore } from '../utils/firestoreSync';
import { useFirebase } from './FirebaseProvider';

interface CloudSyncCardProps {
  user: UserProfile;
  couple: CoupleInfo | null;
  theme: ThemeMode;
  language: AppLanguage;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeLanguage: (lang: AppLanguage) => void;
  onRestoreStartDate?: (date: string) => void;
}

export const CloudSyncCard: React.FC<CloudSyncCardProps> = ({
  user,
  couple,
  theme,
  language,
  onChangeTheme,
  onChangeLanguage,
  onRestoreStartDate,
}) => {
  const { authReady, firebaseUser, cloudBusy, cloudError, signInWithGoogle, signOutFirebase } =
    useFirebase();
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const lastSyncedKeyRef = useRef<string | null>(null);

  const handlePush = async () => {
    if (!firebaseUser) return;
    const profilePayload = {
      displayName: user.displayName,
      petName: user.petName,
      profession: user.profession,
      mood: user.mood,
      twinlightUsername: user.username,
    };
    const prefsPayload = {
      theme,
      language,
      relationshipStartDate: couple?.relationshipStartDate ?? '',
    };
    const syncKey = JSON.stringify({ uid: firebaseUser.uid, profilePayload, prefsPayload });
    if (lastSyncedKeyRef.current === syncKey) {
      setStatus('Already up to date — no changes to write.');
      setTimeout(() => setStatus(null), 2800);
      return;
    }

    setSyncing(true);
    setLocalError(null);
    setStatus(null);
    try {
      await syncUserBundleToFirestore(firebaseUser, profilePayload, prefsPayload);
      lastSyncedKeyRef.current = syncKey;
      setStatus('Profile, theme, language, and anniversary date synced atomically.');
      setTimeout(() => setStatus(null), 3200);
    } catch (err) {
      setLocalError((err as Error).message || 'Could not sync to Firebase.');
    } finally {
      setSyncing(false);
    }
  };

  const handleRestore = async () => {
    if (!firebaseUser) return;
    setSyncing(true);
    setLocalError(null);
    setStatus(null);
    try {
      const prefs = await loadCloudPreferences(firebaseUser.uid);
      if (prefs) {
        onChangeTheme(prefs.theme);
        onChangeLanguage(prefs.language);
        if (prefs.relationshipStartDate && onRestoreStartDate) {
          onRestoreStartDate(prefs.relationshipStartDate);
        }
        setStatus('Restored saved appearance and language settings from Firebase.');
      } else {
        setStatus('No saved cloud settings found yet. Click Sync to cloud to back them up.');
      }
      setTimeout(() => setStatus(null), 3200);
    } catch (err) {
      setLocalError((err as Error).message || 'Could not load cloud settings.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="tl-glass space-y-4 rounded-3xl p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
            {firebaseUser ? (
              <CloudCheck className="h-5 w-5 text-[var(--tl-mint)]" />
            ) : (
              <Cloud className="h-5 w-5 text-[var(--tl-violet)]" />
            )}
            Firebase Cloud Sync
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--tl-ink-muted)]">
            {firebaseUser
              ? 'Connected with Google. Your profile, preferences, and saved memories sync privately to Cloud Firestore.'
              : 'Link your Google account to back up your Twinlight profile, preferences, and timeline memories in Cloud Firestore.'}
          </p>
        </div>
      </div>

      {!authReady ? (
        <p className="text-xs text-[var(--tl-ink-muted)]">Checking cloud session…</p>
      ) : firebaseUser ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--tl-mint)]/35 bg-[#8cf5d2]/10 px-3.5 py-2.5 text-xs">
            <div className="min-w-0">
              <p className="truncate font-bold text-[var(--tl-ink)]">
                {firebaseUser.displayName || 'Google account connected'}
              </p>
              <p className="truncate text-[11px] text-[var(--tl-ink-muted)]">
                {firebaseUser.email}
              </p>
            </div>
            <button
              type="button"
              disabled={cloudBusy}
              onClick={() => {
                lastSyncedKeyRef.current = null;
                void signOutFirebase();
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--tl-border)] bg-white/75 px-3 py-1 text-[11px] font-bold text-[var(--tl-ink)] hover:bg-white dark:bg-white/10 dark:hover:bg-white/15"
            >
              <CloudOff className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={syncing}
              onClick={handlePush}
              className="tl-btn-primary inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing…' : 'Sync to cloud'}
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={handleRestore}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-black/5 px-3.5 py-2 text-xs font-bold text-[var(--tl-ink)] hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5" />
              Load cloud settings
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={cloudBusy}
          onClick={signInWithGoogle}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--tl-violet)]/45 bg-[#8b6cff]/12 px-4 py-2.5 text-xs font-bold text-[var(--tl-ink)] transition-colors hover:bg-[#8b6cff]/20 disabled:opacity-50"
        >
          <Cloud className="h-4 w-4 text-[var(--tl-violet)]" />
          {cloudBusy ? 'Connecting Google…' : 'Connect Google for Cloud Sync'}
        </button>
      )}

      {status && (
        <p className="rounded-xl border border-[var(--tl-mint)]/35 bg-[#8cf5d2]/10 px-3.5 py-2 text-xs font-semibold text-[#065f46] dark:text-[#8cf5d2]">
          {status}
        </p>
      )}

      {(cloudError || localError) && (
        <p
          role="alert"
          className="rounded-xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/12 px-3.5 py-2 text-xs font-semibold text-[#be185d] dark:text-[#ff9ec1]"
        >
          {cloudError || localError}
        </p>
      )}
    </section>
  );
};
