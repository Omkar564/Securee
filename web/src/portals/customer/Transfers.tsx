import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { TableSkeleton } from '../../components/Skeleton';
import { History, ArrowRight, CheckCircle2, Clock, AlertTriangle, FileText, Inbox, Filter } from 'lucide-react';

export const CustomerTransfers: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(searchParams.get('highlight'));

  const { data: transfersData, isLoading } = useQuery({
    queryKey: ['transfers', 'customer-all', statusFilter],
    queryFn: () => {
      const q = statusFilter !== 'ALL' ? `?status=${statusFilter}&limit=50` : '?limit=50';
      return api.get(`/api/transfers${q}`);
    },
    refetchInterval: 5000,
  });

  const { data: detailData, isLoading: loadingDetail } = useQuery({
    queryKey: ['transfer-detail', selectedTransferId],
    queryFn: () => api.get(`/api/transfers/${selectedTransferId}`),
    enabled: !!selectedTransferId,
  });

  const transfers: any[] = Array.isArray(transfersData?.data?.transfers) ? transfersData.data.transfers : [];
  const detail = detailData?.data;

  const getTimelineSteps = (t: any) => {
    const steps = [
      { label: 'INITIATED', done: true, desc: 'Request accepted & idempotency key registered' },
      { label: 'VALIDATED', done: true, desc: 'Limits, account status & balance verified' },
    ];
    if (t.mode !== 'INTERNAL') {
      steps.push({
        label: 'PENDING',
        done: ['PENDING', 'COMPLETED', 'FAILED', 'REVERSED', 'REVIEW'].includes(t.status),
        desc: 'Debited to SUSPENSE • Partner bank called',
      });
    }
    if (t.status === 'COMPLETED') {
      steps.push({ label: 'COMPLETED', done: true, desc: t.mode === 'INTERNAL' ? 'Settled atomically' : 'Suspense moved to Settlement' });
    } else if (t.status === 'FAILED' || t.status === 'REVERSED') {
      steps.push({ label: t.status, done: true, desc: `Compensating reversal posted (${t.reason_code || 'REFUNDED'})` });
    } else if (t.status === 'REVIEW') {
      steps.push({ label: 'REVIEW', done: true, desc: 'Unresolved after checks • Escalated to staff review' });
    } else {
      steps.push({ label: 'AWAITING BANK', done: false, desc: 'Waiting for bank confirmation or recovery worker' });
    }
    return steps;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <History className="w-6 h-6 text-indigo-600" />
            Transfer History &amp; Saga Timeline
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any transfer to inspect step-by-step lifecycle, ledger postings, and retry history
          </p>
        </div>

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
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : transfers.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-400">No transfers found for this filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Mode</th>
                    <th className="py-3 px-4">From → To</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {transfers.map((t: any) => (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTransferId(t.id)}
                      className="cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="py-3 px-4 font-sans text-slate-500">
                        {new Date(t.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-bold">{t.mode}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {t.source_account_number} → {t.destination_account_number || t.external_account_number || 'SUSPENSE'}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-slate-100">
                        {formatPaise(t.amount_paise)}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={t.status}>{t.status}</Badge>
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px]">
                        {t.bank_reference || t.id.slice(0, 8)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Transfer Timeline Modal */}
      <Modal
        isOpen={!!selectedTransferId}
        onClose={() => setSelectedTransferId(null)}
        title="Transfer Lifecycle & Ledger Proof"
        description={selectedTransferId ? `ID: ${selectedTransferId}` : ''}
        maxWidth="xl"
      >
        {loadingDetail || !detail ? (
          <TableSkeleton rows={4} cols={3} />
        ) : (
          <div className="space-y-5 text-xs">
            {/* Timeline */}
            <div className="space-y-3">
              <h4 className="font-bold text-slate-800 dark:text-slate-200">Status Timeline</h4>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {getTimelineSteps(detail.transfer).map((step, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl border ${
                      step.done
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800'
                        : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {step.done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                      )}
                      <span>{step.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">{step.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 font-mono">
              <div className="text-slate-500">Bank Reference:</div>
              <div>{detail.transfer.bank_reference || 'N/A'}</div>
              <div className="text-slate-500">Reason Code:</div>
              <div>{detail.transfer.reason_code || 'None'}</div>
              <div className="text-slate-500">Retry Count:</div>
              <div>{detail.transfer.retry_count || 0} / 3</div>
            </div>

            {/* Ledger Rows */}
            <div>
              <h4 className="font-bold text-slate-800 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                Ledger Entries Created ({detail.ledgerEntries?.length || 0})
              </h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                      <th className="py-2 px-3 text-right">Balance After</th>
                      <th className="py-2 px-3">Reversal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(detail.ledgerEntries || []).map((le: any) => (
                      <tr key={le.id}>
                        <td className="py-2 px-3">{le.account_number}</td>
                        <td className="py-2 px-3 font-bold">{le.entry_type}</td>
                        <td className={`py-2 px-3 text-right font-bold ${le.entry_type === 'DEBIT' ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {formatPaise(le.amount_paise)}
                        </td>
                        <td className="py-2 px-3 text-right">{formatPaise(le.balance_after_paise)}</td>
                        <td className="py-2 px-3">{le.is_reversal ? <Badge variant="REVERSED">YES</Badge> : 'NO'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {detail.retries?.length > 0 && (
              <div>
                <h4 className="font-bold text-slate-800 dark:text-slate-200 mb-1.5">Retry History</h4>
                <div className="space-y-1 font-mono text-[11px]">
                  {detail.retries.map((r: any) => (
                    <div key={r.id} className="flex items-center justify-between p-2 rounded bg-slate-50 dark:bg-slate-800">
                      <span>Attempt #{r.retry_count} ({r.id.slice(0, 8)})</span>
                      <Badge variant={r.status}>{r.status}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setSelectedTransferId(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
