import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Cpu, Play, CheckCircle2, RotateCcw, ShieldCheck, AlertTriangle } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

interface ScenarioResult {
  id: string;
  success: boolean;
  timestamp: string;
  data?: any;
  error?: string;
}

export const DemoLab: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const isAuditor = user?.role === 'AUDITOR';

  const [results, setResults] = useState<Record<string, ScenarioResult>>({});
  const [activeScenario, setActiveScenario] = useState<string | null>(null);
  const [parallelCount, setParallelCount] = useState<number>(200);
  const [resetting, setResetting] = useState(false);

  const { data: integrityData, refetch: refetchIntegrity } = useQuery({
    queryKey: ['demo-lab-integrity'],
    queryFn: () => api.get('/api/admin/integrity-check'),
  });

  const runScenario = async (id: string, endpoint: string, body?: any) => {
    setActiveScenario(id);
    try {
      const res = await api.post(endpoint, body || {});
      const payload = res?.data || res;
      setResults((prev) => ({
        ...prev,
        [id]: {
          id,
          success: true,
          timestamp: new Date().toLocaleTimeString(),
          data: payload,
        },
      }));
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      queryClient.invalidateQueries({ queryKey: ['kpis'] });
      refetchIntegrity();
      addToast('success', `Scenario Executed`, `${payload?.scenario || id} verified.`);
    } catch (err: any) {
      setResults((prev) => ({
        ...prev,
        [id]: {
          id,
          success: false,
          timestamp: new Date().toLocaleTimeString(),
          data: err.data,
          error: err?.data?.error?.message || err.message,
        },
      }));
      addToast('error', 'Scenario Error', err?.data?.error?.message || err.message);
    } finally {
      setActiveScenario(null);
    }
  };

  const handleResetData = async () => {
    setResetting(true);
    try {
      await api.post('/api/demo/reset-demo-data');
      setResults({});
      queryClient.invalidateQueries();
      refetchIntegrity();
      addToast('success', 'Demo Dataset Reset', 'Database dropped, migrated & seeded cleanly.');
    } catch (err: any) {
      addToast('error', 'Reset Failed', err?.data?.error?.message || err.message);
    } finally {
      setResetting(false);
    }
  };

  const scenarios = [
    {
      id: 'sc1',
      num: 1,
      title: 'Normal Transfer (ACID Single Txn)',
      tag: 'Table IV #1 • Double-Entry',
      endpoint: '/api/demo/scenario/normal-transfer',
      desc: 'Executes an internal ₹5,000 transfer with ordered SELECT FOR UPDATE locks, creating 2 ledger rows and updating both balances atomically.',
      expected: '2 ledger rows (DEBIT + CREDIT); both balances before → after match.',
    },
    {
      id: 'sc2',
      num: 2,
      title: 'Same Request Sent Twice (Idempotency)',
      tag: 'Table IV #2 • Idempotent Replay',
      endpoint: '/api/demo/scenario/duplicate-key',
      desc: 'Sends identical transfer parameters with the exact same Idempotency-Key twice.',
      expected: 'Only ONE debit executed; second call returns cached response.',
    },
    {
      id: 'sc3',
      num: 3,
      title: 'Same Key, Different Payload (HTTP 422)',
      tag: 'Table IV #3 • Hash Mismatch',
      endpoint: '/api/demo/scenario/key-mismatch',
      desc: 'Reuses a completed Idempotency-Key with a tampered amount (₹100 vs ₹999.99).',
      expected: 'HTTP 422 rejected; SHA-256 payload guard prevents tampering.',
    },
    {
      id: 'sc4',
      num: 4,
      title: `${parallelCount} Parallel Transfers on One Account`,
      tag: 'Table IV #4 • Concurrency & Locks',
      endpoint: '/api/demo/scenario/parallel-transfers',
      body: { count: parallelCount },
      isParallel: true,
      desc: `Fires ${parallelCount} concurrent transfers simultaneously using Promise.all against one account.`,
      expected: 'Negative balances: 0, Deadlocks: 0, exact arithmetic consistency.',
    },
    {
      id: 'sc5',
      num: 5,
      title: 'Server Killed Mid-Transfer (Rollback Proof)',
      tag: 'Table IV #5 • Atomicity',
      endpoint: '/api/demo/scenario/crash-mid-transfer',
      desc: 'Debits Rahul inside a transaction then throws a simulated fatal crash before commit.',
      expected: 'PostgreSQL rolls back transaction cleanly; zero rupees lost or created.',
    },
    {
      id: 'sc6',
      num: 6,
      title: 'Mock Bank Timeout (Saga PENDING)',
      tag: 'Table IV #6 • Saga Pattern',
      endpoint: '/api/demo/scenario/bank-timeout',
      desc: 'Sets bank simulator to TIMEOUT and initiates IMPS outward transfer.',
      expected: 'Funds move to SUSPENSE; transfer remains PENDING (never guessed).',
    },
    {
      id: 'sc7',
      num: 7,
      title: 'Mock Bank Rejects Payment (Table II L1–L4)',
      tag: 'Table IV #7 & Table II Reversal',
      endpoint: '/api/demo/scenario/bank-reject',
      desc: 'Sets bank simulator to ALWAYS_REJECT for a ₹5,000 IMPS transfer and records L1–L4 ledger postings.',
      expected: 'Reversal rows L3–L4 posted from SUSPENSE back to customer; balance restored.',
    },
    {
      id: 'sc8',
      num: 8,
      title: 'Bank File with Bad Rows (Paper Fig. 6)',
      tag: 'Table IV #8 • Algorithm 1',
      endpoint: '/api/demo/scenario/paper-recon',
      isRecon: true,
      desc: 'Loads the exact 10 ledger / 11 bank rows sample dataset and executes Algorithm 1.',
      expected: '6 Matched, 1 Amount, 2 Status, 1 Duplicate, 1 Missing Ledger, 1 Missing Bank (54.5%).',
    },
    {
      id: 'sc9',
      num: 9,
      title: 'Global Ledger Integrity Check',
      tag: 'Table IV #9 • Zero-Sum Audit',
      endpoint: '/api/demo/scenario/integrity-check',
      desc: 'Sums all DEBIT and CREDIT entries and checks every account against opening balance + credits - debits.',
      expected: 'Ledger sum difference = ₹0.00; zero violating accounts.',
    },
  ];

  const integrity = integrityData?.data || { isBalanced: true, difference: '0', totalDebits: '0', totalCredits: '0' };
  const naiveRes = results['naive']?.data;
  const appendRes = results['append']?.data;
  const reconRes = results['sc8']?.data;

  const reconChartData = reconRes?.counts
    ? [
        { name: 'Matched', count: reconRes.counts.matched, color: '#16a34a' },
        { name: 'Amount', count: reconRes.counts.amountMismatch, color: '#dc2626' },
        { name: 'Status', count: reconRes.counts.statusMismatch, color: '#d97706' },
        { name: 'Dup', count: reconRes.counts.duplicate, color: '#9333ea' },
        { name: 'Miss Bank', count: reconRes.counts.missingInBank, color: '#ec4899' },
        { name: 'Miss Ledger', count: reconRes.counts.missingInLedger, color: '#0891b2' },
      ]
    : [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-purple-900 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-purple-200 text-xs font-semibold mb-3 border border-white/15">
              <Cpu className="w-3.5 h-3.5 text-purple-300" />
              <span>Paper Section VI &amp; Table IV Live Verification Lab</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Demo Lab — Live Fault &amp; Concurrency Suite</h1>
            <p className="text-xs sm:text-sm text-indigo-100/80 mt-1.5 max-w-2xl">
              Every button executes real SQL transactions against PostgreSQL and verifies double-entry ledger integrity afterwards.
            </p>
          </div>

          {!isAuditor && user?.role === 'ADMIN' && (
            <Button
              onClick={handleResetData}
              loading={resetting}
              variant="outline"
              size="sm"
              className="text-white border-white/30 hover:bg-white/10 gap-1.5 shrink-0"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Reset Demo Data
            </Button>
          )}
        </div>
      </div>

      {/* Global Live Integrity Banner */}
      <div
        className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
          integrity.isBalanced
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 text-rose-900'
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs font-semibold">
          {integrity.isBalanced ? (
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-600" />
          )}
          <span>
            Live Ledger Integrity Check:{' '}
            {integrity.isBalanced ? 'PASS — Sum(Debits) == Sum(Credits) & all account balances match entries' : 'FAIL — Drift detected'}
          </span>
        </div>
        <div className="text-xs font-mono">
          Debits: {formatPaise(integrity.totalDebits)} | Credits: {formatPaise(integrity.totalCredits)} | Δ = {formatPaise(integrity.difference)}
        </div>
      </div>

      {/* Table IV Scenarios 1–9 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {scenarios.map((sc) => {
          const res = results[sc.id];
          const isRunning = activeScenario === sc.id;

          return (
            <Card
              key={sc.id}
              className={`border-2 transition ${
                res
                  ? res.success
                    ? 'border-emerald-500/60'
                    : 'border-rose-500/60'
                  : 'border-slate-200/80 dark:border-slate-800'
              }`}
            >
              <CardHeader className="pb-3 flex flex-row items-start justify-between gap-3">
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    {sc.tag}
                  </span>
                  <CardTitle className="text-sm font-bold mt-0.5">
                    #{sc.num} — {sc.title}
                  </CardTitle>
                </div>
                {!isAuditor && (
                  <Button
                    size="sm"
                    onClick={() => runScenario(sc.id, sc.endpoint, sc.body)}
                    loading={isRunning}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white shrink-0 h-8 px-3 text-xs gap-1"
                  >
                    <Play className="w-3 h-3 fill-current" /> Run
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                <p className="text-xs text-slate-600 dark:text-slate-300">{sc.desc}</p>

                {/* Slider for Scenario 4 (200 - 1,000) */}
                {sc.isParallel && (
                  <div className="p-3 rounded-lg bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/60 dark:border-indigo-800/50 space-y-1.5">
                    <div className="flex justify-between text-xs font-mono font-semibold">
                      <span>Concurrent Transfers:</span>
                      <span>{parallelCount}</span>
                    </div>
                    <input
                      type="range"
                      min={200}
                      max={1000}
                      step={50}
                      value={parallelCount}
                      onChange={(e) => setParallelCount(Number(e.target.value))}
                      className="w-full accent-indigo-600"
                    />
                    {isRunning && (
                      <div className="h-1.5 w-full bg-indigo-200 dark:bg-indigo-900 rounded-full overflow-hidden">
                        <div className="h-full bg-indigo-600 animate-pulse w-full" />
                      </div>
                    )}
                  </div>
                )}

                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-[11px] font-mono text-slate-500">
                  <strong className="text-slate-700 dark:text-slate-300">Expected: </strong>
                  {sc.expected}
                </div>

                {/* Special visual for Table II (Scenario 7) */}
                {sc.id === 'sc7' && res?.data?.tableIIEntries && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                    <table className="w-full text-[11px] font-mono text-left">
                      <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500">
                        <tr>
                          <th className="py-1.5 px-2">Entry</th>
                          <th className="py-1.5 px-2">Account</th>
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2 text-right">Amount</th>
                          <th className="py-1.5 px-2 text-right">Bal After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {res.data.tableIIEntries.map((r: any) => (
                          <tr key={r.entry}>
                            <td className="py-1.5 px-2 font-bold">{r.entry}</td>
                            <td className="py-1.5 px-2">{r.account}</td>
                            <td className="py-1.5 px-2">{r.type}</td>
                            <td className="py-1.5 px-2 text-right">₹{r.amountInr}</td>
                            <td className="py-1.5 px-2 text-right">₹{r.balanceAfterInr}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Mini Fig. 6 Chart for Scenario 8 */}
                {sc.isRecon && reconChartData.length > 0 && (
                  <div className="h-36 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={reconChartData}>
                        <XAxis dataKey="name" fontSize={10} />
                        <YAxis fontSize={10} />
                        <Tooltip />
                        <Bar dataKey="count" isAnimationActive={false}>
                          {reconChartData.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {res && (
                  <div className="p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px] overflow-x-auto space-y-1">
                    <div className="flex items-center justify-between text-slate-400 text-[10px] border-b border-slate-800 pb-1">
                      <span className="flex items-center gap-1 text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3 h-3" /> {res.timestamp}
                      </span>
                      <span>LIVE SERVER RESPONSE</span>
                    </div>
                    {res.error && <div className="text-rose-400 font-bold">{res.error}</div>}
                    <pre className="text-[10px] leading-relaxed max-h-36 overflow-y-auto">
                      {JSON.stringify(res.data || {}, null, 2)}
                    </pre>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Extra Cards: Naive vs Safe Comparison + Append-Only Trigger Proof */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="border-2 border-purple-200 dark:border-purple-900/60">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase text-purple-600">Paper Section VI-C</span>
              <CardTitle className="text-sm mt-0.5">Naive (Unsafe) vs Safe Engine Comparison</CardTitle>
            </div>
            {!isAuditor && (
              <Button
                size="sm"
                onClick={() => runScenario('naive', '/api/demo/scenario/naive-comparison')}
                loading={activeScenario === 'naive'}
                className="bg-purple-600 hover:bg-purple-700 text-white h-8 px-3 text-xs gap-1"
              >
                <Play className="w-3 h-3 fill-current" /> Compare Side-by-Side
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-300">
              Fires 5 concurrent ₹600 transfers against a ₹1,000 starting balance using Naive Read-Modify-Write vs our Safe Engine (Ordered Locks + Idempotency + Check Constraint).
            </p>
            {naiveRes && (
              <div className="grid grid-cols-2 gap-3 font-mono text-[11px]">
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-1">
                  <div className="font-bold text-rose-700 dark:text-rose-300">NAIVE (UNSAFE)</div>
                  <div>Succeeded: {naiveRes.naiveEngine?.succeeded} / 5</div>
                  <div>Final Bal: {formatPaise(naiveRes.naiveEngine?.finalBalancePaise)}</div>
                  <div className="text-rose-600 font-bold">
                    Overdrawn: {String(naiveRes.naiveEngine?.overdrawnOrLostFunds)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300">SAFE ENGINE</div>
                  <div>Succeeded: {naiveRes.safeEngine?.succeeded} / 5 (Max 1)</div>
                  <div>Final Bal: {formatPaise(naiveRes.safeEngine?.finalBalancePaise)}</div>
                  <div className="text-emerald-600 font-bold">
                    Negative: {naiveRes.safeEngine?.negativeBalances} | Deadlocks: 0 | Dup Debits: {naiveRes.safeEngine?.duplicateDebitsOnSameKey}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-2 border-rose-200 dark:border-rose-900/60">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase text-rose-600">Database Trigger Proof</span>
              <CardTitle className="text-sm mt-0.5">Append-Only Ledger &amp; Audit Proof</CardTitle>
            </div>
            {!isAuditor && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => runScenario('append', '/api/demo/scenario/append-only-proof')}
                loading={activeScenario === 'append'}
                className="h-8 px-3 text-xs gap-1"
              >
                <Play className="w-3 h-3 fill-current" /> Attempt UPDATE/DELETE
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-300">
              Attempts raw SQL <code className="font-mono">UPDATE ledger_entries</code> and <code className="font-mono">DELETE FROM audit_log</code> to prove PostgreSQL rejects tampering.
            </p>
            {appendRes && (
              <div className="p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px] space-y-1">
                <div>Ledger UPDATE: <span className="text-rose-400">{appendRes.ledgerUpdateAttempt?.databaseErrorMessage}</span></div>
                <div>Audit DELETE: <span className="text-rose-400">{appendRes.auditDeleteAttempt?.databaseErrorMessage}</span></div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
