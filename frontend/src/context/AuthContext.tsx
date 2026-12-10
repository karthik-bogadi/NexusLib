import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  clearStoredAuthToken,
  fetchCurrentProfile,
  getStoredAuthToken,
  leavePresenceHeartbeat,
  loginAccount,
  logoutAccount,
  registerAccount,
  sendPresenceHeartbeat,
  setStoredAuthToken,
} from "../api/booksApi";
import type { CirculationPolicy, UserProfile } from "../types/library";

interface AuthContextValue {
  user: UserProfile | null;
  policy: CirculationPolicy | null;
  activeLoansCount: number;
  authLoading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (payload: {
    name: string;
    email: string;
    password: string;
    role: "STUDENT" | "FACULTY";
    memberId?: string;
    department?: string;
    designation?: string;
    researchInterests?: string[];
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [policy, setPolicy] = useState<CirculationPolicy | null>(null);
  const [activeLoansCount, setActiveLoansCount] = useState(0);
  const [authLoading, setAuthLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const token = getStoredAuthToken();
    if (!token) {
      setUser(null);
      setPolicy(null);
      setActiveLoansCount(0);
      setAuthLoading(false);
      return;
    }

    try {
      const profile = await fetchCurrentProfile();
      setUser(profile.user);
      setPolicy(profile.policy);
      setActiveLoansCount(profile.activeLoansCount);
    } catch {
      clearStoredAuthToken();
      setUser(null);
      setPolicy(null);
      setActiveLoansCount(0);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(
    async (email: string, password: string): Promise<UserProfile> => {
      const res = await loginAccount({ email, password });
      setStoredAuthToken(res.token);
      setUser(res.user);
      await refreshProfile();
      void sendPresenceHeartbeat();
      return res.user;
    },
    [refreshProfile]
  );

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      role: "STUDENT" | "FACULTY";
      memberId?: string;
      department?: string;
      designation?: string;
      researchInterests?: string[];
    }): Promise<UserProfile> => {
      const res = await registerAccount(payload);
      setStoredAuthToken(res.token);
      setUser(res.user);
      await refreshProfile();
      void sendPresenceHeartbeat();
      return res.user;
    },
    [refreshProfile]
  );

  const logout = useCallback(async () => {
    await leavePresenceHeartbeat();
    await logoutAccount();
    clearStoredAuthToken();
    setUser(null);
    setPolicy(null);
    setActiveLoansCount(0);
    void sendPresenceHeartbeat();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        policy,
        activeLoansCount,
        authLoading,
        login,
        register,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
