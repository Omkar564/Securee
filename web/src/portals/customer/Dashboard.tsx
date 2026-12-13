import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { CardSkeleton, TableSkeleton } from '../../components/Skeleton';
import { CountUpAmount } from '../../components/CountUpAmount';
import { Link } from 'react-router-dom';
import {
  ArrowRightLeft,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  ShieldCheck,
  ChevronRight,
  UserPlus,
  BarChart3,
  Inbox,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';

export const CustomerDashboard: React.FC = () => {
  const { data: accountsData, isLoading: loadingAccounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get('/api/accounts'),
  });

  const { data: transfersData, isLoading: loadingTransfers } = useQuery({
    queryKey: ['transfers', 'recent'],
    queryFn: () => api.get('/api/transfers?limit=10'),
  });

  const { data: spendingData, isLoading: loadingSpending } = useQuery({
    queryKey: ['spending-7d'],
    queryFn: () => api.get('/api/accounts/summary/spending-7d'),
  });

  const accounts: any[] = Array.isArray(accountsData?.data)
    ? accountsData.data
    : Array.isArray(accountsData?.accounts)
    ? accountsData.accounts
    : [];

  const transfers: any[] = Array.isArray(transfersData?.data?.transfers)
    ? transfersData.data.transfers
    : Array.isArray(transfersData?.transfers)
    ? transfersData.transfers
    : [];

  const spending7d: any[] = Array.isArray(spendingData?.data) ? spendingData.data : [];

  const totalBalancePaise = accounts.reduce((acc: bigint, curr: any) => {
    try {
      return acc + BigInt(curr?.balance_paise || 0);
    } catch {
      return acc;
    }
  }, 0n);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Gradient Total Balance Banner */}
      <div className="bg-gradient-to-r from-indigo-700 via-indigo-800 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-white/5 skew-x-12 pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-indigo-100 text-xs font-semibold mb-3 border border-white/15">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Append-Only Double-Entry Protected</span>
            </div>
            <h1 className="text-sm uppercase tracking-wider text-indigo-200 font-semibold">
              Total Available Balance
            </h1>
            <p className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums mt-1 tracking-tight">
              <CountUpAmount paise={totalBalancePaise} />
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/customer/send">
              <Button size="lg" className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-lg">
                <ArrowRightLeft className="w-4 h-4 mr-1.5" />
                Send Money
              </Button>
            </Link>
            <Link to="/customer/beneficiaries">
              <Button size="lg" variant="outline" className="text-white border-white/25 hover:bg-white/10">
                <UserPlus className="w-4 h-4 mr-1.5" />
                Add Payee
              </Button>
            </Link>
          </div>
        </div>
      </div>

      {/* Active Accounts */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Wallet className="w-4 h-4 text-indigo-600" />
            <span>Your Accounts</span>
            <span className="text-xs font-normal text-slate-500">({accounts.length})</span>
          </h2>
          <Link to="/customer/accounts" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
            Manage &amp; Statements →
          </Link>
        </div>

        {loadingAccounts ? (
          <CardSkeleton count={2} />
        ) : accounts.length === 0 ? (
          <Card className="p-8 text-center space-y-3">
            <Inbox className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No bank accounts opened yet</p>
            <Link to="/customer/accounts">
              <Button size="sm">Open an Account</Button>
            </Link>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {accounts.map((acc: any) => (
              <Card key={acc.id} className="hover:border-indigo-300 dark:hover:border-indigo-700 transition">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {acc.type} ACCOUNT
                    </span>
                    <p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      •••• •••• {acc.account_number.slice(-4)}
                    </p>
                  </div>
                  <Badge variant={acc.status}>{acc.status}</Badge>
                </CardHeader>
                <CardContent className="pt-2">
                  <span className="text-xs text-slate-400">Available Balance</span>
                  <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    <CountUpAmount paise={acc.balance_paise} />
                  </p>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-xs">
                    <span className="text-slate-500 font-mono">{acc.account_number}</span>
                    <Link
                      to={`/customer/accounts?id=${acc.id}`}
                      className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      Statement <ChevronRight className="w-3 h-3" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Real 7-Day Cashflow Chart + Last 10 Live Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-indigo-600" />
              7-Day Cash Flow (Money In vs Out)
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">Computed live from your PostgreSQL ledger entries</p>
          </CardHeader>
          <CardContent className="h-72">
            {loadingSpending ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">Loading chart...</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={spending7d}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.2} />
                  <XAxis dataKey="label" fontSize={10} stroke="#94a3b8" />
                  <YAxis fontSize={10} stroke="#94a3b8" />
                  <Tooltip
                    formatter={(val: any) => `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="creditInr" name="Money In (₹)" fill="#16a34a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="debitInr" name="Money Out (₹)" fill="#dc2626" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm">Last 10 Transactions (Live)</CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">Updated automatically via Outbox Relay &amp; SSE</p>
            </div>
            <Link to="/customer/transfers">
              <Button variant="ghost" size="sm" className="text-xs">
                Timeline <ChevronRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {loadingTransfers ? (
              <TableSkeleton rows={5} cols={3} />
            ) : transfers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-400">No transfers recorded yet.</p>
                <Link to="/customer/send">
                  <Button size="sm" variant="outline">Make First Transfer</Button>
                </Link>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {transfers.map((tx: any) => {
                  const isDebit = accounts.some((a: any) => a.id === tx.source_account_id);
                  return (
                    <Link
                      to={`/customer/transfers?highlight=${tx.id}`}
                      key={tx.id}
                      className="p-3.5 sm:px-5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isDebit
                              ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                              : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                          }`}
                        >
                          {isDebit ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              {tx.mode}
                            </span>
                            <Badge variant={tx.status}>{tx.status}</Badge>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                            {tx.bank_reference || tx.id.slice(0, 8)} • {new Date(tx.created_at).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <span
                          className={`text-xs font-bold font-mono tabular-nums ${
                            isDebit ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isDebit ? '−' : '+'}{formatPaise(tx.amount_paise)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
