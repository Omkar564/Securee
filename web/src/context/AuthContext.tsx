import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, UserProfile } from '../api/client';

interface AuthContextType {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  switchUser: (email: string, password?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(api.getCurrentUser());
  const [loading, setLoading] = useState<boolean>(
    Boolean(localStorage.getItem('accessToken') && !api.getCurrentUser())
  );

  useEffect(() => {
    async function verifyAuth() {
      try {
        if (localStorage.getItem('accessToken')) {
          const res = await api.get('/api/auth/me');
          const userData = res?.data || res?.user || res;
          if (userData && userData.id) {
            setUser(userData);
            localStorage.setItem('currentUser', JSON.stringify(userData));
          }
        } else {
          setUser(null);
        }
      } catch (err) {
        setUser(null);
        api.clearTokens();
      } finally {
        setLoading(false);
      }
    }
    verifyAuth();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.post('/api/auth/login', { email, password });
    const payload = res?.data || res;
    api.setTokens(payload.accessToken, payload.refreshToken, payload.user);
    setUser(payload.user);
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (refreshToken) {
        await api.post('/api/auth/logout', { refreshToken });
      }
    } catch {
      // Ignore logout error
    } finally {
      api.clearTokens();
      setUser(null);
    }
  };

  const switchUser = async (email: string, password = 'Demo@12345') => {
    await logout();
    await login(email, password);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, switchUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
