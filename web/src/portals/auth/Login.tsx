import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Building2,
  Lock,
  Mail,
  ArrowRight,
  ShieldAlert,
  Sparkles,
  ShieldCheck,
  Database,
  Repeat,
  Scale,
  UserPlus,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Badge } from '../../components/Badge';

export const Login: React.FC = () => {
  const [email, setEmail] = useState('rahul@bank.test');
  const [password, setPassword] = useState('Demo@12345');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
      const stored = localStorage.getItem('currentUser');
      const user = stored ? JSON.parse(stored) : null;
      if (user && ['TELLER', 'ADMIN', 'AUDITOR'].includes(user.role)) {
        navigate('/staff/dashboard');
      } else {
        navigate('/customer/dashboard');
      }
    } catch (err: any) {
      const rem = err?.data?.error?.details?.remainingSeconds;
      const msg = rem
        ? `${err.message} (Try again in ${rem}s)`
        : err?.data?.error?.message || err?.message || 'Login failed. Please check your credentials.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const personas = [
    { name: 'Rahul Verma', email: 'rahul@bank.test', role: 'CUSTOMER', desc: 'Verified customer (2 accounts)' },
    { name: 'Priya Patel', email: 'priya@bank.test', role: 'CUSTOMER', desc: 'Verified customer (Target account)' },
    { name: 'New User Gupta', email: 'newuser@bank.test', role: 'CUSTOMER', desc: 'KYC Pending customer' },
    { name: 'Teller Singh', email: 'teller@bank.test', role: 'TELLER', desc: 'Operations & KYC verifier' },
    { name: 'Admin One (Maker)', email: 'admin1@bank.test', role: 'ADMIN', desc: 'Maker • Proposes exceptions' },
    { name: 'Admin Two (Checker)', email: 'admin2@bank.test', role: 'ADMIN', desc: 'Checker • Approves exceptions' },
    { name: 'Auditor Sharma', email: 'auditor@bank.test', role: 'AUDITOR', desc: 'Strictly Read-Only' },
  ];

  const securityFeatures = [
    { icon: <Database className="w-4 h-4 text-indigo-200" />, text: 'Whole-paise BIGINT append-only double-entry ledger enforced by DB triggers' },
    { icon: <Repeat className="w-4 h-4 text-indigo-200" />, text: 'SHA-256 Idempotency-Key & ordered SELECT FOR UPDATE deadlock prevention' },
    { icon: <ShieldCheck className="w-4 h-4 text-indigo-200" />, text: 'IMPS/NEFT distributed Saga orchestration with SUSPENSE & auto-reversals' },
    { icon: <Scale className="w-4 h-4 text-indigo-200" />, text: 'Algorithm 1 daily settlement reconciliation with Maker-Checker control' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 grid grid-cols-1 lg:grid-cols-12">
      {/* Left Branded Gradient Panel */}
      <div className="lg:col-span-5 bg-gradient-to-br from-indigo-950 via-indigo-900 to-slate-900 text-white p-8 sm:p-12 flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />
        <div className="absolute -left-24 -bottom-24 w-72 h-72 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-500 to-emerald-400 flex items-center justify-center shadow-lg">
              <Building2 className="w-6 h-6 text-white" />
            </div>
            <div>
              <span className="font-bold text-xl tracking-tight block">Secuuure Core</span>
              <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-white/10 text-indigo-200 border border-white/15 font-semibold">
                Simulated Bank Environment
              </span>
            </div>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
            Correctness-First Core Banking &amp; Reconciliation
          </h1>
          <p className="mt-4 text-sm text-indigo-200/85 leading-relaxed">
            Built to stay strictly balanced across duplicate retries, parallel traffic spikes, mid-transaction crashes, and external partner bank timeouts.
          </p>

          <div className="mt-8 space-y-4">
            {securityFeatures.map((f, idx) => (
              <div key={idx} className="flex items-start gap-3 text-xs text-indigo-100/90">
                <div className="p-2 rounded-lg bg-white/10 shrink-0">{f.icon}</div>
                <span className="pt-1 leading-relaxed">{f.text}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 mt-10 pt-6 border-t border-white/10 text-[11px] text-indigo-200/70 flex items-center justify-between">
          <span>Argon2id + JWT + TOTP Protected</span>
          <span className="font-mono">PostgreSQL 18 Engine</span>
        </div>
      </div>

      {/* Right Login & Demo Chips */}
      <div className="lg:col-span-7 flex flex-col justify-center py-10 px-4 sm:px-10 lg:px-16">
        <div className="w-full max-w-md mx-auto">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Sign in to portal</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Access your Customer NetBanking or Staff Operations console
              </p>
            </div>
            <Link
              to="/register"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              <UserPlus className="w-3.5 h-3.5" />
              New Customer
            </Link>
          </div>

          <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl border border-slate-200 dark:border-slate-800 rounded-2xl">
            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-400 font-medium"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <Input
                label="Email Address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <Input
                label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                leftIcon={<Lock className="w-4 h-4" />}
              />

              <Button type="submit" loading={loading} className="w-full mt-2 bg-indigo-600 hover:bg-indigo-700 focus:ring-indigo-500">
                Sign In <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </form>

            {/* Quick Demo Credentials Chips */}
            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-indigo-500" />
                  Demo Credentials (Password: <code className="font-mono">Demo@12345</code>)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {personas.map((p) => (
                  <button
                    key={p.email}
                    type="button"
                    onClick={() => {
                      setEmail(p.email);
                      setPassword('Demo@12345');
                    }}
                    className={`p-2 rounded-lg text-left text-xs border transition flex items-center justify-between ${
                      email === p.email
                        ? 'bg-indigo-50 border-indigo-300 dark:bg-indigo-950/40 dark:border-indigo-700'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="truncate pr-1.5">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 block truncate">
                        {p.name}
                      </span>
                      <span className="text-[10px] text-slate-400 truncate block">{p.desc}</span>
                    </div>
                    <Badge variant={p.role}>{p.role}</Badge>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
