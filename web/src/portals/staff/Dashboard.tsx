import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { CardSkeleton, TableSkeleton } from '../../components/Skeleton';
import { Link } from 'react-router-dom';
import {
  DollarSign,
  Activity,
  CheckCircle2,
  Clock,
  Server,
  ExternalLink,
  TrendingUp,
  Cpu,
  AlertTriangle,
  PieChart as PieIcon,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

export const StaffDashboard: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const isAuditor = user?.role === 'AUDITOR';

  const { data: kpiData, isLoading: loadingKpis } = useQuery({
    queryKey: ['kpis'],
    queryFn: () => api.get('/api/admin/summary'),
    refetchInterval: 8000,
  });

  const { data: bankConfig } = useQuery({
    queryKey: ['bank-config'],
    queryFn: () => api.get('/bank/config'),
  });

  const { data: transfersData, isLoading: loadingTransfers } = useQuery({
    queryKey: ['transfers', 'staff-recent'],
    queryFn: () => api.get('/api/transfers?limit=10'),
  });

  const updateBankMode = useMutation({
    mutationFn: (mode: string) => api.put('/bank/config', { mode }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['bank-config'] });
      addToast('info', 'Simulated Bank Mode Updated', `Mode set to ${res?.data?.mode}`);
    },
  });

  const rawKpis = kpiData?.data?.kpis || {};
  const kpis = {
    totalVolumePaise: rawKpis.totalVolumePaise || '0',
    totalCount: rawKpis.totalCount || 0,
    successCount: rawKpis.completedCount || 0,
    pendingCount: rawKpis.pendingCount || 0,
    failedCount: rawKpis.failedCount || 0,
    reviewCount: rawKpis.reviewCount || 0,
    openMismatches: rawKpis.openMismatches || 0,
    nostroBalancePaise: rawKpis.nostroBalancePaise || '0',
    successRate: rawKpis.successRate ?? 100,
  };

  const cbState = kpiData?.data?.circuitBreaker || 'CLOSED';
  const currentBankMode = bankConfig?.data?.mode || 'NORMAL';
  const currentLatency = bankConfig?.data?.latency_ms ?? 200;

  // Real data ONLY: prefer hourlyVolume if today has activity, else real 14-day dailyVolume
  const hourlyRaw: any[] = kpiData?.data?.hourlyVolume || [];
  const dailyRaw: any[] = kpiData?.data?.dailyVolume || [];
  const useHourly = hourlyRaw.length >= 2;
  const volumeSeries = useHourly
    ? hourlyRaw.map((h: any) => ({ label: h.hour, count: Number(h.count) }))
    : dailyRaw.map((d: any) => ({ label: d.day, count: Number(d.count) }));

  const statusColors: Record<string, string> = {
    COMPLETED: '#16a34a',
    PENDING: '#d97706',
    FAILED: '#dc2626',
    REVERSED: '#9333ea',
    REVIEW: '#ea580c',
  };

  const statusDist: any[] = (kpiData?.data?.statusDistribution || []).map((s: any) => ({
    name: s.status,
    value: Number(s.count),
    color: statusColors[s.status] || '#64748b',
  }));

  const transfers: any[] = Array.isArray(transfersData?.data?.transfers) ? transfersData.data.transfers : [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Activity className="w-6 h-6 text-indigo-600" />
            Staff Operations Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live database KPIs, settlement volume, circuit breaker &amp; simulated bank controls
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/staff/demo-lab">
            <Button size="sm" className="bg-purple-600 hover:bg-purple-700 text-white gap-1.5 shadow-md shadow-purple-600/20">
              <Cpu className="w-4 h-4" />
              Open Demo Lab
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      {loadingKpis ? (
        <CardSkeleton count={4} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="p-4 border-l-4 border-l-indigo-500">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-bold uppercase">Settled Volume</span>
              <DollarSign className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
              {formatPaise(kpis.totalVolumePaise)}
            </p>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {kpis.totalCount} transfers • {kpis.failedCount} failed/rev
            </span>
          </Card>

          <Card className="p-4 border-l-4 border-l-emerald-500">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-bold uppercase">Success Rate</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-2">
              {Number(kpis.successRate).toFixed(1)}%
            </p>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {kpis.successCount} completed transfers
            </span>
          </Card>

          <Card className="p-4 border-l-4 border-l-amber-500">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-bold uppercase">Pending / Open Mismatches</span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
              {kpis.pendingCount} <span className="text-sm font-normal text-slate-400">/ {kpis.openMismatches} recon</span>
            </p>
            <span className="text-[11px] text-slate-400 mt-1 block">
              {kpis.reviewCount} in manual REVIEW
            </span>
          </Card>

          <Card className="p-4 border-l-4 border-l-purple-500">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-bold uppercase">Bank Nostro Balance</span>
              <Server className="w-4 h-4 text-purple-500" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-purple-600 dark:text-purple-400 mt-2">
              {formatPaise(kpis.nostroBalancePaise)}
            </p>
            <span className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
              Circuit Breaker: <Badge variant={cbState}>{cbState}</Badge>
            </span>
          </Card>
        </div>
      )}

      {/* Charts + Quick Bank Sim Controller */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Volume Chart */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              {useHourly ? 'Hourly Transfer Count (Last 24h)' : 'Daily Transfer Volume (Last 14 Days)'}
            </CardTitle>
          </CardHeader>
          <CardContent className="h-60">
            {volumeSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No transfer records yet in database.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={volumeSeries}>
                  <defs>
                    <linearGradient id="volumeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.2} />
                  <XAxis dataKey="label" fontSize={10} stroke="#94a3b8" />
                  <YAxis fontSize={10} stroke="#94a3b8" />
                  <Tooltip />
                  <Area type="monotone" dataKey="count" stroke="#4f46e5" strokeWidth={2} fillOpacity={1} fill="url(#volumeGrad)" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Status Distribution Donut */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-emerald-600" />
              Status Distribution
            </CardTitle>
          </CardHeader>
          <CardContent className="h-60">
            {statusDist.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No data</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusDist}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={72}
                    isAnimationActive={false}
                  >
                    {statusDist.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Simulated Bank Quick Switch */}
        <Card className="lg:col-span-3 border-purple-200 dark:border-purple-900/60">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Server className="w-4 h-4 text-purple-600" />
                Partner Bank Sim
              </CardTitle>
              <Badge variant={currentBankMode}>{currentBankMode}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-1.5">
              {['NORMAL', 'TIMEOUT', 'ALWAYS_REJECT', 'SLOW'].map((m) => (
                <button
                  key={m}
                  disabled={isAuditor || updateBankMode.isPending}
                  onClick={() => updateBankMode.mutate(m)}
                  className={`p-2 rounded-lg text-[11px] font-semibold border transition disabled:opacity-50 ${
                    currentBankMode === m
                      ? 'bg-purple-600 text-white border-purple-600'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono text-slate-500 space-y-1">
              <div className="flex justify-between">
                <span>Latency:</span>
                <span>{currentLatency}ms</span>
              </div>
              <div className="flex justify-between">
                <span>Circuit:</span>
                <span className="font-bold">{cbState}</span>
              </div>
            </div>
            <Link to="/staff/bank-sim" className="block">
              <Button variant="outline" size="sm" className="w-full text-xs">
                Full Bank Controls →
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Recent Transfers Feed */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm">Live Transfer Monitoring Stream</CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">Latest 10 across all customer accounts</p>
          </div>
          <Link to="/staff/transfers">
            <Button variant="outline" size="sm" className="text-xs">
              All &amp; Retries <ExternalLink className="w-3.5 h-3.5 ml-1" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="p-0">
          {loadingTransfers ? (
            <TableSkeleton rows={5} cols={6} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Transfer ID</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Bank Ref</th>
                    <th className="py-3 px-4 text-right">Retries</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transfers.map((t: any) => (
                    <tr key={t.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 text-slate-500 font-sans">
                        {new Date(t.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                        {t.id.slice(0, 8)}...
                      </td>
                      <td className="py-3 px-4">{t.mode}</td>
                      <td className="py-3 px-4 text-right font-bold text-slate-800 dark:text-slate-200">
                        {formatPaise(t.amount_paise)}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={t.status}>{t.status}</Badge>
                      </td>
                      <td className="py-3 px-4 text-slate-400">{t.bank_reference || '—'}</td>
                      <td className="py-3 px-4 text-right">{t.retry_count || 0} / 3</td>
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
