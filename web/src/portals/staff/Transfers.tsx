import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { TableSkeleton } from '../../components/Skeleton';
import { ArrowRightLeft, RotateCw, Filter, Info, FileText, Play, Inbox } from 'lucide-react';

export const StaffTransfers: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const isAuditor = user?.role === 'AUDITOR';

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const [selectedTransfer, setSelectedTransfer] = useState<any>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);

  const { data: transfersData, isLoading } = useQuery({
    queryKey: ['transfers', 'staff-all', statusFilter, modeFilter],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '100' });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (modeFilter !== 'ALL') params.set('mode', modeFilter);
      return api.get(`/api/transfers?${params.toString()}`);
    },
    refetchInterval: 5000,
  });

  const transfers: any[] = Array.isArray(transfersData?.data?.transfers)
    ? transfersData.data.transfers
    : [];

  const retryMutation = useMutation({
    mutationFn: (id: string) => api.post(`/api/transfers/${id}/retry`),
    onSuccess: (res) => {
      const newId = res?.data?.transferId || res?.transferId;
      addToast('success', 'Retry Submitted', `New linked transfer created: ${newId?.slice(0, 8)}`);
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      setDetailModalOpen(false);
    },
    onError: (err: any) => {
      addToast('error', 'Retry Rejected', err?.data?.error?.message || err.message);
    },
  });

  const runNeftBatchMutation = useMutation({
    mutationFn: () => api.post('/api/transfers/neft-batch/run'),
    onSuccess: (res) => {
      const processed = res?.data?.processedCount ?? 0;
      addToast('success', 'NEFT Batch Complete', `Processed ${processed} queued NEFT transfer(s).`);
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
    },
    onError: (err: any) => {
      addToast('error', 'NEFT Batch Failed', err?.data?.error?.message || err.message);
    },
  });

  const openDetail = async (transfer: any) => {
    try {
      const res = await api.get(`/api/transfers/${transfer.id}`);
      setSelectedTransfer(res?.data || res);
      setDetailModalOpen(true);
    } catch {
      setSelectedTransfer({ transfer, ledgerEntries: [], retries: [] });
      setDetailModalOpen(true);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ArrowRightLeft className="w-6 h-6 text-indigo-600" />
            Transactions, Failed &amp; Reversed Queue
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor all transfers, inspect reason codes, trigger NEFT batch runs, and retry failures (max 3 attempts)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isAuditor && (
            <Button
              size="sm"
              onClick={() => runNeftBatchMutation.mutate()}
              loading={runNeftBatchMutation.isPending}
              icon={<Play className="w-3.5 h-3.5" />}
              className="bg-indigo-600 hover:bg-indigo-700"
            >
              Run NEFT Batch Now
            </Button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <Filter className="w-3.5 h-3.5 text-slate-400 mr-1" />
          {['ALL', 'COMPLETED', 'PENDING', 'FAILED', 'REVERSED', 'REVIEW'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                statusFilter === st
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {['ALL', 'INTERNAL', 'IMPS', 'NEFT'].map((m) => (
            <button
              key={m}
              onClick={() => setModeFilter(m)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                modeFilter === m
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={8} cols={7} />
          ) : transfers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-400">No transfers match the selected filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Created Time</th>
                    <th className="py-3 px-4">Customer / A/C</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Reason / Bank Ref</th>
                    <th className="py-3 px-4">Retries</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {transfers.map((t: any) => {
                    const retryCount = t.retry_count || 0;
                    const isRetryable = t.status === 'FAILED' || t.status === 'REVERSED';
                    const maxReached = retryCount >= 3;

                    return (
                      <tr key={t.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition">
                        <td className="py-3 px-4 font-sans text-slate-500">
                          {new Date(t.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-sans">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                            {t.user_name || 'System'}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">{t.source_account_number}</span>
                        </td>
                        <td className="py-3 px-4">{t.mode}</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-800 dark:text-slate-200">
                          {formatPaise(t.amount_paise)}
                        </td>
                        <td className="py-3 px-4">
                          <Badge variant={t.status}>{t.status}</Badge>
                        </td>
                        <td className="py-3 px-4 text-slate-500 text-[11px]">
                          {t.reason_code ? (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">{t.reason_code}</span>
                          ) : (
                            t.bank_reference || '—'
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className={maxReached ? 'text-rose-500 font-bold' : ''}>{retryCount} / 3</span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openDetail(t)}
                            className="text-xs p-1.5 h-7"
                            title="Inspect transfer & ledger"
                          >
                            <Info className="w-3.5 h-3.5" />
                          </Button>
                          {!isAuditor && isRetryable && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={maxReached}
                              onClick={() => retryMutation.mutate(t.id)}
                              loading={retryMutation.isPending}
                              className="text-xs text-indigo-600 border-indigo-200 hover:bg-indigo-50 h-7 px-2"
                              title={maxReached ? 'Maximum 3 retries reached' : 'Retry transfer as linked child'}
                            >
                              <RotateCw className="w-3 h-3 mr-1" /> {maxReached ? 'Max Retries' : 'Retry'}
                            </Button>
                          )}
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

      {/* Transfer Detail Modal */}
      <Modal
        isOpen={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        title="Transfer Detail & Ledger Entries"
        description={`ID: ${selectedTransfer?.transfer?.id || ''}`}
        maxWidth="lg"
      >
        {selectedTransfer?.transfer && (
          <div className="space-y-4 font-mono text-xs">
            <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <div>Status:</div>
              <div><Badge variant={selectedTransfer.transfer.status}>{selectedTransfer.transfer.status}</Badge></div>
              <div>Mode:</div>
              <div className="font-bold">{selectedTransfer.transfer.mode}</div>
              <div>Amount:</div>
              <div className="font-bold text-emerald-600">{formatPaise(selectedTransfer.transfer.amount_paise)}</div>
              <div>Bank Reference:</div>
              <div>{selectedTransfer.transfer.bank_reference || 'N/A'}</div>
              <div>Reason Code:</div>
              <div>{selectedTransfer.transfer.reason_code || 'None'}</div>
              <div>Parent Transfer:</div>
              <div>{selectedTransfer.transfer.parent_transfer_id || 'Original'}</div>
              <div>Retry Count:</div>
              <div>{selectedTransfer.transfer.retry_count || 0} / 3</div>
            </div>

            {selectedTransfer.ledgerEntries?.length > 0 && (
              <div>
                <h4 className="font-bold text-slate-800 dark:text-slate-200 mb-2 flex items-center gap-1.5 font-sans">
                  <FileText className="w-3.5 h-3.5 text-indigo-500" />
                  Ledger Entries ({selectedTransfer.ledgerEntries.length})
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Account</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                        <th className="py-2 px-3 text-right">Balance After</th>
                        <th className="py-2 px-3">Reversal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {selectedTransfer.ledgerEntries.map((l: any) => (
                        <tr key={l.id}>
                          <td className="py-2 px-3 font-bold">{l.entry_type}</td>
                          <td className="py-2 px-3">{l.account_number}</td>
                          <td className={`py-2 px-3 text-right font-bold ${l.entry_type === 'DEBIT' ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {formatPaise(l.amount_paise)}
                          </td>
                          <td className="py-2 px-3 text-right">{formatPaise(l.balance_after_paise)}</td>
                          <td className="py-2 px-3">{l.is_reversal ? 'YES' : 'NO'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setDetailModalOpen(false)}>Close</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
