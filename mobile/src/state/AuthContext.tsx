import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api, setAuthToken, ApiError } from '../api/client';
import type { User } from '../api/types';

const TOKEN_KEY = 'symbioos.token';
const USER_KEY = 'symbioos.user';

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

// SecureStore is unavailable on web; fall back to in-memory (dev convenience only).
const memoryStore = new Map<string, string>();
const store = {
  async get(key: string): Promise<string | null> {
    if (Platform.OS === 'web') return memoryStore.get(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (Platform.OS === 'web') {
      memoryStore.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  },
  async delete(key: string): Promise<void> {
    if (Platform.OS === 'web') {
      memoryStore.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const token = await store.get(TOKEN_KEY);
        const cachedUser = await store.get(USER_KEY);
        // Dev-only convenience: EXPO_PUBLIC_DEV_LOGIN="email:password" signs in
        // through the real backend when no valid session exists. Never bypasses
        // auth; inert in production builds and when the variable is unset.
        const devLogin = async (): Promise<boolean> => {
          if (!__DEV__ || !process.env.EXPO_PUBLIC_DEV_LOGIN) return false;
          const [email, password] = process.env.EXPO_PUBLIC_DEV_LOGIN.split(':');
          if (!email || !password) return false;
          try {
            const res = await api.post<{ token: string; user: User }>('/api/auth/login', { email, password });
            setAuthToken(res.data.token);
            await store.set(TOKEN_KEY, res.data.token);
            await store.set(USER_KEY, JSON.stringify(res.data.user));
            setUser(res.data.user);
            return true;
          } catch {
            return false; // fall through to the normal login screen
          }
        };
        if (!token && (await devLogin())) return;
        if (token && cachedUser) {
          setAuthToken(token);
          // Validate the stored session against the server.
          try {
            const me = await api.get<{ user: User }>('/api/me');
            setUser(me.data.user);
          } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
              setAuthToken(null);
              await store.delete(TOKEN_KEY);
              await store.delete(USER_KEY);
              await devLogin();
            } else {
              // Backend unreachable: keep the cached identity, screens will
              // show their offline states and retry.
              setUser(JSON.parse(cachedUser) as User);
            }
          }
        }
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>('/api/auth/login', { email, password });
    setAuthToken(res.data.token);
    await store.set(TOKEN_KEY, res.data.token);
    await store.set(USER_KEY, JSON.stringify(res.data.user));
    setUser(res.data.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // best effort — clear locally regardless
    }
    setAuthToken(null);
    await store.delete(TOKEN_KEY);
    await store.delete(USER_KEY);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, logout }), [user, ready, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
