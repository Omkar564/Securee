import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { TableSkeleton } from '../../components/Skeleton';
import { UserCog, CheckCircle2, XCircle, Snowflake, Play, Search } from 'lucide-react';

export const StaffCustomersKyc: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const isAuditor = user?.role === 'AUDITOR';

  const [search, setSearch] = useState('');
  const [kycFilter, setKycFilter] = useState<'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED'>('ALL');

  const { data: usersData, isLoading: loadingUsers } = useQuery({
    queryKey: ['admin-users', search, kycFilter],
    queryFn: () => {
      const p = new URLSearchParams({ limit: '50' });
      if (search) p.set('search', search);
      if (kycFilter !== 'ALL') p.set('kycStatus', kycFilter);
      return api.get(`/api/admin/users?${p.toString()}`);
    },
  });

  const { data: accountsData, isLoading: loadingAccounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get('/api/accounts'),
  });

  const kycMutation = useMutation({
    mutationFn: ({ id, kycStatus }: { id: string; kycStatus: 'VERIFIED' | 'REJECTED' }) =>
      api.patch(`/api/admin/users/${id}/kyc`, { kycStatus }),
    onSuccess: (_, vars) => {
      addToast('success', `KYC ${vars.kycStatus}`);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err: any) => addToast('error', 'KYC Update Failed', err.message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'FROZEN' | 'CLOSED' }) =>
      api.patch(`/api/accounts/${id}/status`, { status }),
    onSuccess: (_, vars) => {
      addToast('success', `Account ${vars.status}`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (err: any) => addToast('error', 'Status Update Failed', err.message),
  });

  const users: any[] = usersData?.data?.users || [];
  const accounts: any[] = (accountsData?.data || []).filter((a: any) => a.type === 'CUSTOMER');

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <UserCog className="w-6 h-6 text-indigo-600" />
          Customers, KYC Verification &amp; Account Controls
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Verify/reject customer KYC applications and activate, freeze, or unfreeze customer accounts
        </p>
      </div>

      {/* Users & KYC Queue */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-sm">Customer &amp; Staff Directory ({users.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                placeholder="Search name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            {(['ALL', 'PENDING', 'VERIFIED', 'REJECTED'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKycFilter(k)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  kycFilter === k
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingUsers ? (
            <TableSkeleton rows={5} cols={5} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Email / Phone</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">KYC Status</th>
                    <th className="py-3 px-4 text-right">KYC Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u: any) => (
                    <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{u.name}</td>
                      <td className="py-3 px-4 font-mono text-slate-500">
                        {u.email}
                        <span className="block text-[10px]">{u.phone}</span>
                      </td>
                      <td className="py-3 px-4"><Badge variant={u.role}>{u.role}</Badge></td>
                      <td className="py-3 px-4"><Badge variant={u.kyc_status}>{u.kyc_status}</Badge></td>
                      <td className="py-3 px-4 text-right space-x-1.5">
                        {!isAuditor && u.role === 'CUSTOMER' && u.kyc_status !== 'VERIFIED' && (
                          <Button
                            size="sm"
                            onClick={() => kycMutation.mutate({ id: u.id, kycStatus: 'VERIFIED' })}
                            loading={kycMutation.isPending}
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                            className="h-7 text-xs"
                          >
                            Verify KYC
                          </Button>
                        )}
                        {!isAuditor && u.role === 'CUSTOMER' && u.kyc_status === 'PENDING' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => kycMutation.mutate({ id: u.id, kycStatus: 'REJECTED' })}
                            loading={kycMutation.isPending}
                            icon={<XCircle className="w-3.5 h-3.5" />}
                            className="h-7 text-xs"
                          >
                            Reject
                          </Button>
                        )}
                        {(isAuditor || u.kyc_status === 'VERIFIED' || u.role !== 'CUSTOMER') && (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Customer Accounts Freeze/Unfreeze */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Customer Accounts ({accounts.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loadingAccounts ? (
            <TableSkeleton rows={4} cols={5} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Account Number</th>
                    <th className="py-3 px-4">Owner</th>
                    <th className="py-3 px-4 text-right">Balance</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {accounts.map((a: any) => (
                    <tr key={a.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-bold">{a.account_number}</td>
                      <td className="py-3 px-4 font-sans">
                        {a.user_name || 'Customer'} <span className="text-slate-400">({a.user_email})</span>
                      </td>
                      <td className="py-3 px-4 text-right font-bold">{formatPaise(a.balance_paise)}</td>
                      <td className="py-3 px-4"><Badge variant={a.status}>{a.status}</Badge></td>
                      <td className="py-3 px-4 text-right space-x-1.5 font-sans">
                        {!isAuditor && a.status !== 'ACTIVE' && (
                          <Button
                            size="sm"
                            onClick={() => statusMutation.mutate({ id: a.id, status: 'ACTIVE' })}
                            icon={<Play className="w-3 h-3" />}
                            className="h-7 text-xs"
                          >
                            {a.status === 'FROZEN' ? 'Unfreeze' : 'Activate'}
                          </Button>
                        )}
                        {!isAuditor && a.status === 'ACTIVE' && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => statusMutation.mutate({ id: a.id, status: 'FROZEN' })}
                            icon={<Snowflake className="w-3 h-3" />}
                            className="h-7 text-xs"
                          >
                            Freeze
                          </Button>
                        )}
                        {isAuditor && <span className="text-slate-400">Read-only</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
