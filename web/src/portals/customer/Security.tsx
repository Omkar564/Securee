import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Shield, KeyRound, Smartphone, Lock, Trash2, CheckCircle2 } from 'lucide-react';

export const CustomerSecurity: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(() => 30 - (Math.floor(Date.now() / 1000) % 30));

  useEffect(() => {
    const t = setInterval(() => {
      setSecondsLeft(30 - (Math.floor(Date.now() / 1000) % 30));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const { data: totpData, refetch: refetchTotp } = useQuery({
    queryKey: ['totp-security'],
    queryFn: () => api.get('/api/auth/totp-secret'),
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (secondsLeft === 30) refetchTotp();
  }, [secondsLeft, refetchTotp]);

  const { data: sessionsData } = useQuery({
    queryKey: ['active-sessions'],
    queryFn: () => api.get('/api/auth/sessions'),
  });

  const changePwdMutation = useMutation({
    mutationFn: () => api.post('/api/auth/change-password', { currentPassword, newPassword }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      addToast('success', 'Password Updated', 'Your Argon2 password hash has been updated.');
    },
    onError: (err: any) => {
      const msg = err?.data?.error?.details?.[0]?.message || err?.data?.error?.message || err.message;
      addToast('error', 'Password Update Failed', msg);
    },
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/auth/sessions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['active-sessions'] });
      addToast('success', 'Session revoked');
    },
  });

  const totp = totpData?.data;
  const sessions: any[] = sessionsData?.data || [];

  // SVG countdown ring calculations
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const progress = ((30 - secondsLeft) / 30) * circumference;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Shield className="w-6 h-6 text-indigo-600" />
          Security &amp; Profile
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          KYC status, Demo TOTP Authenticator (RFC 6238), active refresh sessions, and password management
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile & KYC */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Customer Identity &amp; KYC Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Full Name</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{user?.name}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Email</span>
              <span className="font-mono">{user?.email}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Role</span>
              <Badge variant={user?.role}>{user?.role}</Badge>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500">KYC Verification</span>
              <Badge variant={user?.kycStatus || 'PENDING'}>{user?.kycStatus || 'PENDING'}</Badge>
            </div>
          </CardContent>
        </Card>

        {/* Demo Authenticator Widget with 30s Ring */}
        <Card className="border-indigo-200 dark:border-indigo-900/60">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-indigo-600" />
              Demo Authenticator (High-Value TOTP)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-slate-500">
              Transfers exceeding the OTP threshold (₹50,000) require this live 6-digit RFC 6238 code generated from your secret key.
            </p>
            <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400 block">
                  Current Valid Code
                </span>
                <span className="text-3xl font-extrabold font-mono tracking-[0.2em] text-slate-900 dark:text-slate-100">
                  {totp?.code || '------'}
                </span>
                <span className="text-[11px] font-mono text-slate-500 block mt-1">
                  Secret: {totp?.secret || '...'}
                </span>
              </div>

              {/* 30-second countdown ring */}
              <div className="relative w-14 h-14 flex items-center justify-center">
                <svg className="w-14 h-14 -rotate-90">
                  <circle
                    cx="28"
                    cy="28"
                    r={radius}
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth="4"
                    className="text-indigo-200 dark:text-indigo-900"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r={radius}
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeDasharray={circumference}
                    strokeDashoffset={progress}
                    className="text-indigo-600 transition-all duration-1000"
                  />
                </svg>
                <span className="absolute text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300">
                  {secondsLeft}s
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Lock className="w-4 h-4 text-indigo-600" />
              Change Password (Argon2id)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                changePwdMutation.mutate();
              }}
              className="space-y-3"
            >
              <Input
                label="Current Password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <Input
                label="New Password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                helperText="Min 8 chars with uppercase, lowercase, digit & special character"
              />
              <Button
                type="submit"
                loading={changePwdMutation.isPending}
                className="bg-indigo-600 hover:bg-indigo-700"
              >
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Active Sessions */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              Active Refresh Sessions ({sessions.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {sessions.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-400">No active refresh tokens</p>
              ) : (
                sessions.map((s: any) => (
                  <div key={s.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        Session {s.id.slice(0, 8)}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-0.5">
                        Issued: {new Date(s.created_at).toLocaleString()} • Expires: {new Date(s.expires_at).toLocaleDateString()}
                      </span>
                    </div>
                    <button
                      onClick={() => revokeSessionMutation.mutate(s.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                      title="Revoke Session"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
