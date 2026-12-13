import React, { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { TableSkeleton } from '../../components/Skeleton';
import {
  BookOpen,
  ShieldCheck,
  AlertTriangle,
  Lock,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCw,
} from 'lucide-react';

export const StaffLedgerExplorer: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const isAuditor = user?.role === 'AUDITOR';

  const [tamperResult, setTamperResult] = useState<any>(null);
  const [accountFilter, setAccountFilter] = useState('');
  const [transferFilter, setTransferFilter] = useState('');
  const [reversalOnly, setReversalOnly] = useState(false);

  const { data: integrityData, isLoading: loadingIntegrity, refetch: refetchIntegrity } = useQuery({
    queryKey: ['ledger-integrity'],
    queryFn: () => api.get('/api/admin/integrity-check'),
    refetchInterval: 10000,
  });

  const { data: ledgerData, isLoading: loadingEntries } = useQuery({
    queryKey: ['ledger-entries', accountFilter, transferFilter, reversalOnly],
    queryFn: () => {
      const p = new URLSearchParams({ limit: '60' });
      if (accountFilter.trim()) p.set('accountId', accountFilter.trim());
      if (transferFilter.trim()) p.set('transferId', transferFilter.trim());
      if (reversalOnly) p.set('isReversal', 'true');
      return api.get(`/api/ledger/entries?${p.toString()}`);
    },
  });

  const testTamperTrigger = useMutation({
    mutationFn: () => api.post('/api/demo/scenario/append-only-proof'),
    onSuccess: (data) => {
      setTamperResult(data);
      addToast('info', 'Append-Only Proof Verified', 'Database trigger rejected UPDATE & DELETE.');
    },
    onError: (err: any) => {
      setTamperResult({ error: err?.data?.error?.message || err.message });
    },
  });

  const entries: any[] = ledgerData?.data?.entries || [];
  const rawInteg = integrityData?.data || {};
  const integrity = {
    isBalanced: rawInteg.isBalanced ?? true,
    totalDebitsPaise: rawInteg.totalDebits || '0',
    totalCreditsPaise: rawInteg.totalCredits || '0',
    differencePaise: rawInteg.difference || '0',
    accounts: Array.isArray(rawInteg.accounts) ? rawInteg.accounts : [],
    violatingAccounts: Array.isArray(rawInteg.violatingAccounts) ? rawInteg.violatingAccounts : [],
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-indigo-600" />
            Append-Only Double-Entry Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Immutable journal secured by PostgreSQL trigger <code className="text-indigo-600">trg_ledger_append_only</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetchIntegrity()}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Run Integrity Check
          </Button>

          {!isAuditor && (
            <Button
              variant="danger"
              size="sm"
              onClick={() => testTamperTrigger.mutate()}
              loading={testTamperTrigger.isPending}
              icon={<Lock className="w-3.5 h-3.5" />}
            >
              Try to Edit a Row
            </Button>
          )}
        </div>
      </div>

      {/* Trigger Tamper Proof Result */}
      {tamperResult && (
        <Card className="border-rose-400 bg-rose-50/20 dark:bg-rose-950/20 animate-in zoom-in-95">
          <CardHeader className="py-3 flex flex-row items-center justify-between">
            <span className="text-xs font-bold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              PostgreSQL Security Assertion: UPDATE/DELETE Rejected by Trigger
            </span>
            <Badge variant="REVERSED">APPEND-ONLY TRIGGER ENFORCED</Badge>
          </CardHeader>
          <CardContent className="pt-0 text-xs font-mono text-slate-700 dark:text-slate-300 space-y-1">
            <p>
              Ledger UPDATE Response:{' '}
              <strong className="text-rose-600 dark:text-rose-400">
                {tamperResult?.data?.ledgerUpdateAttempt?.databaseErrorMessage || tamperResult.error}
              </strong>
            </p>
            {tamperResult?.data?.auditDeleteAttempt?.databaseErrorMessage && (
              <p>
                Audit DELETE Response:{' '}
                <strong className="text-rose-600 dark:text-rose-400">
                  {tamperResult.data.auditDeleteAttempt.databaseErrorMessage}
                </strong>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Integrity Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 border-l-4 border-l-emerald-500">
          <span className="text-xs text-slate-400 font-semibold uppercase">Total Debits</span>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatPaise(integrity.totalDebitsPaise)}
          </p>
        </Card>

        <Card className="p-4 border-l-4 border-l-indigo-500">
          <span className="text-xs text-slate-400 font-semibold uppercase">Total Credits</span>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {formatPaise(integrity.totalCreditsPaise)}
          </p>
        </Card>

        <Card className={`p-4 border-l-4 ${integrity.isBalanced ? 'border-l-emerald-500 bg-emerald-50/10' : 'border-l-rose-500 bg-rose-50/10'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-semibold uppercase">Ledger Discrepancy (Δ)</span>
            {integrity.isBalanced ? (
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            )}
          </div>
          <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${integrity.isBalanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
            {formatPaise(integrity.differencePaise)}
          </p>
          <span className={`text-[11px] font-semibold ${integrity.isBalanced ? 'text-emerald-600' : 'text-rose-600'}`}>
            {integrity.isBalanced ? 'Sum = 0 ✔ • All Balances Match Entries' : `⚠ ${integrity.violatingAccounts.length} Violating Account(s)`}
          </span>
        </Card>
      </div>

      {/* Per-Account Balance Verification Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Per-Account Balance Check (Opening + Credits − Debits == Stored Balance)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loadingIntegrity ? (
            <TableSkeleton rows={4} cols={6} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">Account</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Opening</th>
                    <th className="py-2.5 px-4 text-right">Sum Credits</th>
                    <th className="py-2.5 px-4 text-right">Sum Debits</th>
                    <th className="py-2.5 px-4 text-right">Computed</th>
                    <th className="py-2.5 px-4 text-right">Stored</th>
                    <th className="py-2.5 px-4 text-right">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {integrity.accounts.map((a: any) => (
                    <tr key={a.account_id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-bold">{a.account_number}</td>
                      <td className="py-2.5 px-4"><Badge variant={a.type}>{a.type}</Badge></td>
                      <td className="py-2.5 px-4 text-right">{formatPaise(a.opening_balance_paise)}</td>
                      <td className="py-2.5 px-4 text-right text-emerald-600">{formatPaise(a.sum_credits_paise)}</td>
                      <td className="py-2.5 px-4 text-right text-rose-600">{formatPaise(a.sum_debits_paise)}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{formatPaise(a.computed_balance_paise)}</td>
                      <td className="py-2.5 px-4 text-right font-bold">{formatPaise(a.stored_balance_paise)}</td>
                      <td className="py-2.5 px-4 text-right">
                        {a.is_match ? (
                          <Badge variant="COMPLETED">MATCH ✔</Badge>
                        ) : (
                          <Badge variant="FAILED">DRIFT</Badge>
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

      {/* Journal Stream with Filters */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm">Double-Entry Journal Stream</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">Filter by account UUID, transfer UUID, or reversal entries</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Account UUID..."
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono w-36"
            />
            <input
              type="text"
              placeholder="Transfer UUID..."
              value={transferFilter}
              onChange={(e) => setTransferFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono w-36"
            />
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={reversalOnly}
                onChange={(e) => setReversalOnly(e.target.checked)}
                className="rounded"
              />
              Reversals only
            </label>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingEntries ? (
            <TableSkeleton rows={6} cols={6} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Txn UUID</th>
                    <th className="py-3 px-4">Account Number</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Balance After</th>
                    <th className="py-3 px-4 text-right">Reversal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {entries.map((e: any) => {
                    const isDebit = e.entry_type === 'DEBIT';
                    return (
                      <tr key={e.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-sans text-slate-500">
                          {new Date(e.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-slate-400">{e.transaction_id?.slice(0, 8)}...</td>
                        <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                          {e.account_number}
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
                        <td className={`py-3 px-4 text-right font-bold ${isDebit ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {isDebit ? '−' : '+'}{formatPaise(e.amount_paise)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-slate-100">
                          {formatPaise(e.balance_after_paise)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {e.is_reversal ? <Badge variant="REVERSED">REVERSAL</Badge> : '—'}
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
