import React, { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { TableSkeleton } from '../../components/Skeleton';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  FileCheck2,
  Upload,
  Sparkles,
  Download,
  UserCheck,
  BarChart2,
  PieChart as PieIcon,
  Play,
  XCircle,
  Inbox,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';

export const StaffReconciliation: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isAuditor = user?.role === 'AUDITOR';
  const isAdmin = user?.role === 'ADMIN';

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedException, setSelectedException] = useState<any>(null);
  const [proposedAction, setProposedAction] = useState('REVERSE_CUSTOMER');
  const [proposalModalOpen, setProposalModalOpen] = useState(false);

  const { data: runsData } = useQuery({
    queryKey: ['reconciliation-runs'],
    queryFn: () => api.get('/api/reconciliation/runs'),
  });

  const runs: any[] = Array.isArray(runsData?.data) ? runsData.data : [];
  const activeRunId = selectedRunId || runs[0]?.id;

  const { data: runDetail, isLoading: loadingDetail } = useQuery({
    queryKey: ['reconciliation-run', activeRunId],
    queryFn: () => api.get(`/api/reconciliation/runs/${activeRunId}`),
    enabled: !!activeRunId,
  });

  const { data: exceptionsData, refetch: refetchExceptions, isLoading: loadingExceptions } = useQuery({
    queryKey: ['reconciliation-exceptions'],
    queryFn: () => api.get('/api/reconciliation/exceptions'),
  });

  const loadPaperSampleMutation = useMutation({
    mutationFn: () => api.post('/api/reconciliation/load-paper-sample'),
    onSuccess: (res) => {
      const report = res?.data || res;
      if (report?.runId) setSelectedRunId(report.runId);
      queryClient.invalidateQueries({ queryKey: ['reconciliation-runs'] });
      queryClient.invalidateQueries({ queryKey: ['reconciliation-exceptions'] });
      addToast(
        'success',
        'Paper Sample Reconciled',
        `Matched ${report.matched}/${report.totalBank} (${report.matchRate}% match rate).`
      );
    },
    onError: (err: any) => addToast('error', 'Load Paper Sample Failed', err.message),
  });

  const runNowMutation = useMutation({
    mutationFn: (payload?: { csvText?: string; filename?: string }) =>
      api.post('/api/reconciliation/run-now', payload || {}),
    onSuccess: (res) => {
      const report = res?.data || res;
      if (report?.runId) setSelectedRunId(report.runId);
      queryClient.invalidateQueries({ queryKey: ['reconciliation-runs'] });
      queryClient.invalidateQueries({ queryKey: ['reconciliation-exceptions'] });
      addToast(
        'success',
        'Reconciliation Run Complete',
        `Matched ${report.matched}/${report.totalBank} bank rows (${report.matchRate}%).`
      );
    },
    onError: (err: any) => addToast('error', 'Reconciliation Run Failed', err?.data?.error?.message || err.message),
  });

  const proposeMutation = useMutation({
    mutationFn: ({ exceptionId, action }: { exceptionId: string; action: string }) =>
      api.post(`/api/reconciliation/exceptions/${exceptionId}/propose`, { proposedAction: action }),
    onSuccess: () => {
      setProposalModalOpen(false);
      refetchExceptions();
      queryClient.invalidateQueries({ queryKey: ['reconciliation-run', activeRunId] });
      addToast('success', 'Resolution Proposed', 'Awaiting a different Admin (Checker) to approve.');
    },
    onError: (err: any) => addToast('error', 'Proposal Failed', err?.data?.error?.message || err.message),
  });

  const approveMutation = useMutation({
    mutationFn: (exceptionId: string) =>
      api.post(`/api/reconciliation/exceptions/${exceptionId}/approve`),
    onSuccess: () => {
      refetchExceptions();
      queryClient.invalidateQueries({ queryKey: ['reconciliation-run', activeRunId] });
      addToast('success', 'Exception Approved', 'Maker-Checker dual authorization satisfied.');
    },
    onError: (err: any) => addToast('error', 'Approval Rejected', err?.data?.error?.message || err.message),
  });

  const rejectMutation = useMutation({
    mutationFn: (exceptionId: string) =>
      api.post(`/api/reconciliation/exceptions/${exceptionId}/reject`),
    onSuccess: () => {
      refetchExceptions();
      queryClient.invalidateQueries({ queryKey: ['reconciliation-run', activeRunId] });
      addToast('warning', 'Exception Rejected');
    },
    onError: (err: any) => addToast('error', 'Rejection Failed', err?.data?.error?.message || err.message),
  });

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    runNowMutation.mutate({ csvText: text, filename: file.name });
    e.target.value = '';
  };

  const downloadExport = async (type: 'csv' | 'pdf') => {
    if (!activeRunId) return;
    try {
      const token = localStorage.getItem('accessToken');
      const res = await fetch(`/api/reconciliation/runs/${activeRunId}/export-${type}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reconciliation-${activeRunId.slice(0, 8)}.${type}`;
      a.click();
      window.URL.revokeObjectURL(url);
      addToast('success', `${type.toUpperCase()} Report Downloaded`);
    } catch (err: any) {
      addToast('error', `${type.toUpperCase()} Download Failed`, err.message);
    }
  };

  const exceptions: any[] = Array.isArray(exceptionsData?.data) ? exceptionsData.data : [];
  const currentRun = runDetail?.data?.run || runs[0];
  const items: any[] = Array.isArray(runDetail?.data?.items) ? runDetail.data.items : [];

  const categoryCounts: Record<string, number> = {
    MATCHED: 0,
    AMOUNT_MISMATCH: 0,
    STATUS_MISMATCH: 0,
    DUPLICATE: 0,
    MISSING_IN_BANK: 0,
    MISSING_IN_LEDGER: 0,
  };

  items.forEach((it: any) => {
    if (categoryCounts[it.class] !== undefined) {
      categoryCounts[it.class]++;
    }
  });

  const chartData = [
    { name: 'Matched', count: categoryCounts.MATCHED, color: '#16a34a' },
    { name: 'Amount Mismatch', count: categoryCounts.AMOUNT_MISMATCH, color: '#dc2626' },
    { name: 'Status Mismatch', count: categoryCounts.STATUS_MISMATCH, color: '#d97706' },
    { name: 'Duplicate', count: categoryCounts.DUPLICATE, color: '#9333ea' },
    { name: 'Missing in Bank', count: categoryCounts.MISSING_IN_BANK, color: '#ec4899' },
    { name: 'Missing in Ledger', count: categoryCounts.MISSING_IN_LEDGER, color: '#0891b2' },
  ].filter((d) => d.count > 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileCheck2 className="w-6 h-6 text-indigo-600" />
            Algorithmic Reconciliation Engine
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Paper Algorithm 1 settlement matching, Fig. 6 classification &amp; Maker-Checker exception queue
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isAuditor && (
            <>
              <Button
                size="sm"
                onClick={() => loadPaperSampleMutation.mutate()}
                loading={loadPaperSampleMutation.isPending}
                className="bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
                icon={<Sparkles className="w-4 h-4" />}
              >
                Load Paper Sample (10/11)
              </Button>
              <Button
                size="sm"
                onClick={() => runNowMutation.mutate({})}
                loading={runNowMutation.isPending}
                className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                icon={<Play className="w-3.5 h-3.5" />}
              >
                Run Now (Bank Sim)
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                className="hidden"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                icon={<Upload className="w-3.5 h-3.5" />}
              >
                Upload CSV
              </Button>
            </>
          )}

          {activeRunId && (
            <>
              <Button variant="outline" size="sm" onClick={() => downloadExport('csv')} icon={<Download className="w-3.5 h-3.5" />}>
                CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => downloadExport('pdf')} icon={<Download className="w-3.5 h-3.5" />}>
                PDF
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Run History Selector */}
      {runs.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-xs font-semibold text-slate-500 shrink-0">Run History:</span>
          {runs.slice(0, 8).map((r: any) => (
            <button
              key={r.id}
              onClick={() => setSelectedRunId(r.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono transition shrink-0 border ${
                activeRunId === r.id
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {r.id.slice(0, 8)} • {r.match_rate}%
            </button>
          ))}
        </div>
      )}

      {/* Metrics Strip */}
      {currentRun && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <Card className="p-4 border-l-4 border-l-indigo-500">
            <span className="text-xs text-slate-400 font-semibold uppercase">Run ID</span>
            <p className="font-mono font-bold text-slate-900 dark:text-slate-100 text-base mt-1">
              {currentRun.id.slice(0, 8)}...
            </p>
            <span className="text-[11px] text-slate-400">
              {new Date(currentRun.started_at).toLocaleString()} • {currentRun.triggered_by}
            </span>
          </Card>

          <Card className="p-4 border-l-4 border-l-emerald-500">
            <span className="text-xs text-slate-400 font-semibold uppercase">Match Rate</span>
            <p className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400 text-2xl mt-1">
              {Number(currentRun.match_rate || 0).toFixed(1)}%
            </p>
            <span className="text-[11px] text-slate-400">
              {currentRun.matched} matched / {currentRun.total_bank} bank rows
            </span>
          </Card>

          <Card className="p-4 border-l-4 border-l-purple-500">
            <span className="text-xs text-slate-400 font-semibold uppercase">Ledger vs Bank Count</span>
            <p className="font-mono font-bold tabular-nums text-purple-600 text-2xl mt-1">
              {currentRun.total_ledger} / {currentRun.total_bank}
            </p>
            <span className="text-[11px] text-slate-400">Ledger entries / Bank rows</span>
          </Card>

          <Card className="p-4 border-l-4 border-l-amber-500">
            <span className="text-xs text-slate-400 font-semibold uppercase">Open Exceptions</span>
            <p className="font-mono font-bold tabular-nums text-amber-600 text-2xl mt-1">
              {exceptions.filter((e: any) => e.status === 'OPEN' || e.status === 'PROPOSED').length}
            </p>
            <span className="text-[11px] text-slate-400">Dual-control resolution queue</span>
          </Card>
        </div>
      )}

      {/* Fig 6 Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-emerald-600" />
              Classification Donut (Paper Fig. 6)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-64 flex items-center justify-center">
            {loadingDetail ? (
              <p className="text-xs text-slate-400">Loading chart...</p>
            ) : chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={80}
                    innerRadius={48}
                    isAnimationActive={false}
                    label={({ name, count }) => `${name}: ${count}`}
                  >
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-400">Click "Load Paper Sample" or "Run Now" to generate findings.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-indigo-600" />
              Class Breakdown Counts
            </CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical" margin={{ left: 30, right: 20 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.2} />
                <XAxis type="number" fontSize={11} />
                <YAxis dataKey="name" type="category" fontSize={10} width={100} />
                <RechartsTooltip />
                <Bar dataKey="count" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  {chartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Maker-Checker Exception Queue */}
      <Card className="border-amber-200 dark:border-amber-900/60">
        <CardHeader className="bg-amber-50/40 dark:bg-amber-950/20 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm flex items-center gap-2 text-amber-950 dark:text-amber-200">
              <UserCheck className="w-4 h-4 text-amber-600" />
              Maker-Checker Exception Authorization Queue
            </CardTitle>
            <p className="text-xs text-slate-500 mt-0.5">
              One admin proposes (Maker); a DIFFERENT admin approves (Checker). Enforced by API 403 &amp; DB CHECK constraint.
            </p>
          </div>
          <Badge variant="PENDING">{exceptions.length} TOTAL</Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loadingExceptions ? (
            <TableSkeleton rows={4} cols={6} />
          ) : exceptions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              No exceptions in queue.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Proposed By / Action</th>
                    <th className="py-3 px-4">Approved By</th>
                    <th className="py-3 px-4 text-right">Maker-Checker Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {exceptions.map((exc: any) => {
                    const isProposed = exc.status === 'PROPOSED';
                    const isApproved = exc.status === 'APPROVED';
                    const isRejected = exc.status === 'REJECTED';
                    const isMaker = exc.proposed_by === user?.id;

                    return (
                      <tr key={exc.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-bold">{exc.reference}</td>
                        <td className="py-3 px-4"><Badge variant={exc.class}>{exc.class}</Badge></td>
                        <td className="py-3 px-4"><Badge variant={exc.status}>{exc.status}</Badge></td>
                        <td className="py-3 px-4 font-sans">
                          {exc.proposed_action ? (
                            <div>
                              <span className="font-mono font-bold text-indigo-600">{exc.proposed_action}</span>
                              <span className="text-[10px] text-slate-400 block">by {exc.proposed_by_name || 'Admin'}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">Unassigned</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-sans">
                          {exc.approved_by ? (
                            <span className="text-emerald-600 font-semibold">{exc.approved_by_name || 'Checker'}</span>
                          ) : (
                            <span className="text-slate-400">Pending</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5 font-sans">
                          {!isAuditor && exc.status === 'OPEN' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedException(exc);
                                setProposalModalOpen(true);
                              }}
                              className="text-xs py-1 h-7 border-indigo-300 text-indigo-600"
                            >
                              Propose (Maker)
                            </Button>
                          )}
                          {!isAuditor && isAdmin && isProposed && (
                            <>
                              <Button
                                size="sm"
                                disabled={isMaker}
                                onClick={() => approveMutation.mutate(exc.id)}
                                loading={approveMutation.isPending}
                                className="text-xs py-1 h-7 bg-emerald-600 hover:bg-emerald-700"
                                title={isMaker ? 'Maker cannot approve own proposal' : 'Approve as different Admin'}
                              >
                                Approve (Checker)
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => rejectMutation.mutate(exc.id)}
                                loading={rejectMutation.isPending}
                                className="text-xs py-1 h-7"
                              >
                                <XCircle className="w-3 h-3" />
                              </Button>
                            </>
                          )}
                          {isApproved && <span className="text-emerald-600 font-bold">✓ Approved</span>}
                          {isRejected && <span className="text-rose-600 font-bold">✕ Rejected</span>}
                          {isAuditor && <span className="text-slate-400">Read-only</span>}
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

      {/* Propose Modal */}
      <Modal
        isOpen={proposalModalOpen}
        onClose={() => setProposalModalOpen(false)}
        title="Propose Exception Resolution (Maker)"
        description={`Reference: ${selectedException?.reference} (${selectedException?.class})`}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Select Proposed Resolution Action
            </label>
            <select
              value={proposedAction}
              onChange={(e) => setProposedAction(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 px-3 text-xs"
            >
              <option value="REVERSE_CUSTOMER">Reverse Customer Account (Full Refund)</option>
              <option value="FORCE_SETTLE">Force Settlement (Debit Bank Nostro)</option>
              <option value="MANUAL_LEDGER_ADJUSTMENT">Manual Ledger Adjustment Entry</option>
              <option value="WRITE_OFF">Write-off Small Discrepancy</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setProposalModalOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              onClick={() => proposeMutation.mutate({ exceptionId: selectedException.id, action: proposedAction })}
              loading={proposeMutation.isPending}
              className="bg-indigo-600 hover:bg-indigo-700"
            >
              Submit Proposal
            </Button>
          </div>
        </div>
      </Modal>

      {/* Run Items Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Reconciled Items Breakdown ({items.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Classification</th>
                  <th className="py-3 px-4 text-right">Ledger Amt</th>
                  <th className="py-3 px-4 text-right">Bank Amt</th>
                  <th className="py-3 px-4">Ledger Status</th>
                  <th className="py-3 px-4">Bank Status</th>
                  <th className="py-3 px-4 text-right">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((it: any) => (
                  <tr key={it.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 font-bold">{it.reference}</td>
                    <td className="py-2.5 px-4"><Badge variant={it.class}>{it.class}</Badge></td>
                    <td className="py-2.5 px-4 text-right">{it.ledger_amount ? formatPaise(it.ledger_amount) : '—'}</td>
                    <td className="py-2.5 px-4 text-right">{it.bank_amount ? formatPaise(it.bank_amount) : '—'}</td>
                    <td className="py-2.5 px-4">{it.ledger_status || '—'}</td>
                    <td className="py-2.5 px-4">{it.bank_status || '—'}</td>
                    <td className="py-2.5 px-4 text-right">{it.resolution}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
