import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { Building2, User, Mail, Phone, Lock, ArrowLeft, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';

export const Register: React.FC = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registered, setRegistered] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api.post('/api/auth/register', { name, email, phone, password });
      setRegistered(true);
      addToast('success', 'Account registered!', 'Your KYC status is PENDING until verified by a Teller/Admin.');
    } catch (err: any) {
      const details = err?.data?.error?.details;
      const msg = Array.isArray(details)
        ? details.map((d: any) => d.message).join(' • ')
        : err?.data?.error?.message || err.message;
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex items-center justify-center gap-2.5 mb-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-emerald-500 flex items-center justify-center text-white shadow">
            <Building2 className="w-5 h-5" />
          </div>
          <span className="font-bold text-xl text-slate-900 dark:text-slate-100">Secuuure Core</span>
        </div>
        <h2 className="text-center text-2xl font-bold text-slate-900 dark:text-slate-100">
          Open a Customer Profile
        </h2>
        <p className="text-center text-xs text-slate-500 mt-1">
          New profiles start with KYC PENDING and require staff verification before opening accounts
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl border border-slate-200 dark:border-slate-800 rounded-2xl">
          {registered ? (
            <div className="text-center space-y-4 py-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Registration Successful</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Your customer profile for <span className="font-mono font-bold">{email}</span> has been created with{' '}
                <strong>KYC_STATUS = PENDING</strong>. Log in or ask a Teller to verify your KYC.
              </p>
              <Button onClick={() => navigate('/login')} className="w-full bg-indigo-600 hover:bg-indigo-700">
                Proceed to Sign In
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <Input
                label="Full Name"
                placeholder="e.g. Aarav Kulkarni"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                leftIcon={<User className="w-4 h-4" />}
              />

              <Input
                label="Email Address"
                type="email"
                placeholder="aarav@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <Input
                label="Mobile Number (10-15 digits)"
                placeholder="9876543210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                leftIcon={<Phone className="w-4 h-4" />}
              />

              <Input
                label="Password"
                type="password"
                placeholder="Min 8 chars, Upper, Lower, Digit & Special"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                leftIcon={<Lock className="w-4 h-4" />}
                helperText="Must include uppercase, lowercase, number, and special character"
              />

              <Button type="submit" loading={loading} className="w-full bg-indigo-600 hover:bg-indigo-700">
                Register Customer Profile
              </Button>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
