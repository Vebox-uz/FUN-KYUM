import { create } from 'zustand';
import type { User } from '../types';
import { api, setAccessToken } from '../lib/api';

type AuthState = {
  user: User | null;
  ready: boolean;
  busy: boolean;
  setSession: (user: User, token: string) => void;
  updateUser: (user: User) => void;
  clearSession: () => void;
  bootstrap: () => Promise<void>;
  signOut: () => Promise<void>;
};

export const useAuth = create<AuthState>((set) => ({
  user: null,
  ready: false,
  busy: false,
  setSession: (user, token) => { setAccessToken(token); set({ user, ready: true }); },
  updateUser: (user) => set({ user }),
  clearSession: () => { setAccessToken(null); set({ user: null, ready: true }); },
  bootstrap: async () => {
    set({ busy: true });
    try {
      const session = await api.refresh();
      setAccessToken(session.accessToken);
      set({ user: session.user, ready: true, busy: false });
    } catch {
      setAccessToken(null);
      set({ user: null, ready: true, busy: false });
    }
  },
  signOut: async () => {
    try { await api.logout(); } finally {
      setAccessToken(null);
      set({ user: null, ready: true });
    }
  }
}));
