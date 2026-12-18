import React, { Component, createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { clearFirebaseSessionCache, ensureFirebaseUserDocs } from '../utils/firestoreSync';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  cloudBusy: boolean;
  cloudError: string | null;
  clearCloudError: () => void;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue>({
  authReady: false,
  firebaseUser: null,
  cloudBusy: false,
  cloudError: null,
  clearCloudError: () => {},
  signInWithGoogle: async () => null,
  signOutFirebase: async () => {},
});

export function useFirebase() {
  return useContext(FirebaseContext);
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected cloud sync error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Twinlight ErrorBoundary:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto flex min-h-screen max-w-lg items-center justify-center p-6">
          <div className="tl-glass-strong w-full rounded-3xl p-8 text-center">
            <h1 className="font-display text-2xl font-semibold text-[var(--tl-rose)]">
              Something went out of sync
            </h1>
            <p className="mt-3 text-sm text-[var(--tl-ink-soft)]">
              We hit an issue communicating with cloud storage. You can reload to continue safely.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="tl-btn-primary mt-6 inline-flex min-h-[44px] items-center justify-center rounded-2xl px-6 py-2.5 text-sm"
            >
              Reload Twinlight
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setCloudError(null);
    setCloudBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureFirebaseUserDocs(cred.user);
      return cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setCloudError('Google sign-in popup was closed before finishing.');
      } else if (code === 'auth/popup-blocked') {
        setCloudError('Your browser blocked the Google sign-in popup. Please allow popups for this site.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setCloudError(`Add "${host}" to Authorized Domains in Firebase Console (Authentication → Settings).`);
      } else {
        setCloudError((err as Error).message || 'Could not sign in with Google.');
      }
      return null;
    } finally {
      setCloudBusy(false);
    }
  }, []);

  const signOutFirebase = useCallback(async () => {
    setCloudError(null);
    setCloudBusy(true);
    try {
      const uid = auth.currentUser?.uid;
      await signOut(auth);
      clearFirebaseSessionCache(uid);
    } catch (err) {
      setCloudError((err as Error).message || 'Could not disconnect Google account.');
    } finally {
      setCloudBusy(false);
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        firebaseUser,
        cloudBusy,
        cloudError,
        clearCloudError: () => setCloudError(null),
        signInWithGoogle,
        signOutFirebase,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};
