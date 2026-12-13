import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { TableSkeleton } from '../../components/Skeleton';
import { Server, Download, RotateCcw, AlertCircle, ShieldAlert } from 'lucide-react';

export const StaffBankSim: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const isAuditor = user?.role === 'AUDITOR';

  const { data: configData } = useQuery({
    queryKey: ['bank-config'],
    queryFn: () => api.get('/bank/config'),
  });

  const { data: summaryData } = useQuery({
    queryKey: ['kpis'],
    queryFn: () => api.get('/api/admin/summary'),
    refetchInterval: 5000,
  });

  const { data: txnsData, isLoading: loadingTxns } = useQuery({
    queryKey: ['bank-txns'],
    queryFn: () => api.get('/bank/transactions'),
    refetchInterval: 5000,
  });

  const cfg = configData?.data || { mode: 'NORMAL', latency_ms: 200, failure_percent: 0 };
  const [latencyMs, setLatencyMs] = useState<number>(cfg.latency_ms);
  const [failurePct, setFailurePct] = useState<number>(cfg.failure_percent);

  useEffect(() => {
    if (configData?.data) {
      setLatencyMs(configData.data.latency_ms);
      setFailurePct(configData.data.failure_percent);
    }
  }, [configData]);

  const updateConfig = useMutation({
    mutationFn: (body: { mode?: string; latency_ms?: number; failure_percent?: number }) =>
      api.put('/bank/config', body),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['bank-config'] });
      addToast('success', 'Bank Simulator Updated', `Mode: ${res?.data?.mode}, Latency: ${res?.data?.latency_ms}ms`);
    },
    onError: (err: any) => addToast('error', 'Update Failed', err.message),
  });

  const resetCb = useMutation({
    mutationFn: () => api.post('/api/admin/circuit-breaker/reset'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['kpis'] });
      addToast('success', 'Circuit Breaker Reset to CLOSED');
    },
    onError: (err: any) => addToast('error', 'Reset Failed', err.message),
  });

  const handleDownloadSettlement = async () => {
    try {
      const res = await fetch('/bank/settlement-file');
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bank-settlement.csv';
      a.click();
      window.URL.revokeObjectURL(url);
      addToast('success', 'Bank settlement CSV downloaded');
    } catch (err: any) {
      addToast('error', 'Download Failed', err.message);
    }
  };

  const cbState = summaryData?.data?.circuitBreaker || 'CLOSED';
  const txns: any[] = Array.isArray(txnsData?.data) ? txnsData.data : [];

  const modes = [
    { id: 'NORMAL', desc: 'Responds 200 COMPLETED after configured latency' },
    { id: 'SLOW', desc: 'Adds high delay to test client timeout boundaries' },
    { id: 'TIMEOUT', desc: 'Holds HTTP socket open 45s to trigger saga PENDING' },
    { id: 'ALWAYS_REJECT', desc: 'Returns 400 BANK_REJECTED to trigger reversals' },
    { id: 'FLAKY', desc: 'Randomly fails at the configured failure %' },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Server className="w-6 h-6 text-purple-600" />
            Simulated Outside Bank &amp; Circuit Breaker
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real HTTP service mounted at <code className="text-purple-600">/bank</code> called over localhost TCP
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleDownloadSettlement}
          icon={<Download className="w-4 h-4" />}
        >
          Download Bank Settlement CSV
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Mode & Sliders */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Bank Failure &amp; Latency Injection</CardTitle>
            <Badge variant={cfg.mode}>{cfg.mode}</Badge>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {modes.map((m) => (
                <button
                  key={m.id}
                  disabled={isAuditor || updateConfig.isPending}
                  onClick={() => updateConfig.mutate({ mode: m.id })}
                  className={`p-3 rounded-xl border text-left transition disabled:opacity-50 ${
                    cfg.mode === m.id
                      ? 'bg-purple-600 text-white border-purple-600 shadow'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="font-bold text-xs">{m.id}</div>
                  <div className={`text-[10px] mt-1 ${cfg.mode === m.id ? 'text-purple-100' : 'text-slate-400'}`}>
                    {m.desc}
                  </div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-semibold">
                  <span>Simulated Latency</span>
                  <span className="font-mono">{latencyMs} ms</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={5000}
                  step={100}
                  disabled={isAuditor}
                  value={latencyMs}
                  onChange={(e) => setLatencyMs(Number(e.target.value))}
                  className="w-full accent-purple-600"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs font-semibold">
                  <span>FLAKY Failure Percentage</span>
                  <span className="font-mono">{failurePct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={isAuditor}
                  value={failurePct}
                  onChange={(e) => setFailurePct(Number(e.target.value))}
                  className="w-full accent-purple-600"
                />
              </div>
            </div>

            {!isAuditor && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => updateConfig.mutate({ latency_ms: latencyMs, failure_percent: failurePct })}
                  loading={updateConfig.isPending}
                  className="bg-purple-600 hover:bg-purple-700"
                >
                  Apply Latency &amp; Failure %
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Circuit Breaker & Limits of Simulation */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm">Circuit Breaker State</CardTitle>
              <Badge variant={cbState}>{cbState}</Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="text-slate-500">
                Opens automatically after consecutive bank failures to stop cascading timeouts, transitioning to HALF_OPEN after cooldown.
              </p>
              {!isAuditor && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => resetCb.mutate()}
                  loading={resetCb.isPending}
                  icon={<RotateCcw className="w-3.5 h-3.5" />}
                  className="w-full"
                >
                  Force Reset to CLOSED
                </Button>
              )}
            </CardContent>
          </Card>

          <Card className="bg-amber-50/40 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs flex items-center gap-1.5 text-amber-900 dark:text-amber-300">
                <AlertCircle className="w-4 h-4" /> Limits of the Simulation
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0 text-[11px] text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
              This is an HTTP simulator inside the local server for reproducible fault injection. Unlike live NPCI/RBI rails, it has{' '}
              <strong>no partial settlement, no clearing cut-off windows, and no chargebacks</strong>.
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Bank-side Transactions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Partner Bank Ledger ("What the Outside Bank Saw": {txns.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loadingTxns ? (
            <TableSkeleton rows={5} cols={5} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Destination A/C</th>
                    <th className="py-3 px-4">IFSC</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {txns.map((t: any) => (
                    <tr key={t.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-bold">{t.reference}</td>
                      <td className="py-2.5 px-4">{t.destination_account || '—'}</td>
                      <td className="py-2.5 px-4">{t.destination_ifsc || '—'}</td>
                      <td className="py-2.5 px-4 text-right font-bold">{formatPaise(t.amount_paise)}</td>
                      <td className="py-2.5 px-4"><Badge variant={t.status}>{t.status}</Badge></td>
                      <td className="py-2.5 px-4 font-sans text-slate-500">{new Date(t.created_at).toLocaleString()}</td>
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
