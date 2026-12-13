import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { TableSkeleton } from '../../components/Skeleton';
import {
  Download,
  Filter,
  BookOpen,
  ArrowUpRight,
  ArrowDownLeft,
  PlusCircle,
  ShieldAlert,
  Inbox,
} from 'lucide-react';

export const CustomerAccounts: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterType, setFilterType] = useState<'all' | 'DEBIT' | 'CREDIT'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const { data: accountsData, isLoading: loadingAccounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get('/api/accounts'),
  });

  const accounts: any[] = Array.isArray(accountsData?.data)
    ? accountsData.data
    : Array.isArray(accountsData?.accounts)
    ? accountsData.accounts
    : [];
  const selectedAccountId = searchParams.get('id') || accounts[0]?.id;

  const { data: statementData, isLoading: loadingStatement } = useQuery({
    queryKey: ['statement', selectedAccountId, filterType, startDate, endDate],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (filterType !== 'all') params.set('type', filterType);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      return api.get(`/api/accounts/${selectedAccountId}/statement?${params.toString()}`);
    },
    enabled: !!selectedAccountId,
  });

  const openAccountMutation = useMutation({
    mutationFn: () => api.post('/api/accounts', { type: 'CUSTOMER' }),
    onSuccess: (res) => {
      const acc = res?.data;
      addToast(
        'success',
        'New Account Requested',
        `Account ${acc?.account_number || ''} created with status PENDING until staff activation.`
      );
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
    onError: (err: any) => {
      addToast('error', 'Cannot Open Account', err?.data?.error?.message || err.message);
    },
  });

  const currentAccount = accounts.find((a: any) => a.id === selectedAccountId);
  const entries: any[] = Array.isArray(statementData?.data?.entries)
    ? statementData.data.entries
    : Array.isArray(statementData?.entries)
    ? statementData.entries
    : [];

  const handleExportCSV = async () => {
    if (!selectedAccountId) return;
    try {
      const params = new URLSearchParams();
      if (filterType !== 'all') params.set('type', filterType);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const q = params.toString() ? `?${params.toString()}` : '';
      const csvText = await api.get(`/api/accounts/${selectedAccountId}/statement/export${q}`);
      const blob = new Blob([csvText], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `statement_${currentAccount?.account_number || selectedAccountId}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      addToast('success', 'Statement downloaded');
    } catch (err: any) {
      addToast('error', 'CSV Export Failed', err.message);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-indigo-600" />
            Accounts &amp; Ledger Statements
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Running balances computed directly from immutable PostgreSQL double-entry rows
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            onClick={() => openAccountMutation.mutate()}
            loading={openAccountMutation.isPending}
            disabled={user?.kycStatus !== 'VERIFIED'}
            title={user?.kycStatus !== 'VERIFIED' ? 'KYC must be VERIFIED by staff before opening accounts' : 'Open a new bank account'}
            icon={<PlusCircle className="w-4 h-4" />}
            className="bg-indigo-600 hover:bg-indigo-700"
          >
            Open New Account
          </Button>
          {selectedAccountId && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCSV}
              icon={<Download className="w-4 h-4" />}
            >
              Export CSV
            </Button>
          )}
        </div>
      </div>

      {user?.kycStatus !== 'VERIFIED' && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>
            Your KYC status is <strong>{user?.kycStatus}</strong>. Only verified customers can open new accounts. Ask a Teller/Admin to verify your KYC from the Staff portal.
          </span>
        </div>
      )}

      {/* Account Selector Tabs */}
      {!loadingAccounts && accounts.length > 0 && (
        <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 overflow-x-auto">
          {accounts.map((acc: any) => (
            <button
              key={acc.id}
              onClick={() => setSearchParams({ id: acc.id })}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2.5 shrink-0 ${
                selectedAccountId === acc.id
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-mono">{acc.account_number}</span>
              <span className="font-mono tabular-nums">{formatPaise(acc.balance_paise)}</span>
              <Badge variant={acc.status}>{acc.status}</Badge>
            </button>
          ))}
        </div>
      )}

      {currentAccount && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-4">
            <span className="text-xs text-slate-400">Account Number</span>
            <p className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-1">
              {currentAccount.account_number}
            </p>
          </Card>
          <Card className="p-4">
            <span className="text-xs text-slate-400">Current Ledger Balance</span>
            <p className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400 text-lg mt-1">
              {formatPaise(currentAccount.balance_paise)}
            </p>
          </Card>
          <Card className="p-4">
            <span className="text-xs text-slate-400">Account Status</span>
            <div className="mt-1 flex items-center gap-2">
              <Badge variant={currentAccount.status}>{currentAccount.status}</Badge>
              <span className="text-[11px] text-slate-500 font-mono">APPEND-ONLY LEDGER</span>
            </div>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <CardTitle className="text-sm">Ledger Statement Entries</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Start date"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="End date"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
            />
            <div className="flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-slate-800">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              {(['all', 'DEBIT', 'CREDIT'] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setFilterType(type)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                    filterType === type
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {type.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingStatement ? (
            <TableSkeleton rows={6} cols={6} />
          ) : entries.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-400">No ledger entries match your filters.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Entry Type</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Running Balance</th>
                    <th className="py-3 px-4">Txn ID</th>
                    <th className="py-3 px-4 text-right">Reversal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {entries.map((e: any) => {
                    const isDebit = e.entry_type === 'DEBIT';
                    return (
                      <tr key={e.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition">
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-sans">
                          {new Date(e.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                              isDebit
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                            }`}
                          >
                            {isDebit ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownLeft className="w-3 h-3" />}
                            {e.entry_type}
                          </span>
                        </td>
                        <td className={`py-3 px-4 font-bold text-right ${isDebit ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {isDebit ? '−' : '+'}{formatPaise(e.amount_paise)}
                        </td>
                        <td className="py-3 px-4 font-bold text-right text-slate-900 dark:text-slate-100">
                          {formatPaise(e.balance_after_paise)}
                        </td>
                        <td className="py-3 px-4 text-slate-400 text-[11px]">
                          {e.transaction_id?.slice(0, 13)}...
                        </td>
                        <td className="py-3 px-4 text-right">
                          {e.is_reversal ? <Badge variant="REVERSED">REVERSAL</Badge> : <span className="text-slate-400">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
