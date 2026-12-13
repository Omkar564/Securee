import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { TableSkeleton } from '../../components/Skeleton';
import { ScrollText, Search, Inbox } from 'lucide-react';

export const StaffAuditLog: React.FC = () => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['audit-log', search, actionFilter],
    queryFn: () => {
      const p = new URLSearchParams({ limit: '100' });
      if (search) p.set('search', search);
      if (actionFilter) p.set('action', actionFilter);
      return api.get(`/api/admin/audit-log?${p.toString()}`);
    },
    refetchInterval: 10000,
  });

  const logs: any[] = data?.data?.logs || [];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <ScrollText className="w-6 h-6 text-indigo-600" />
          Append-Only Security Audit Log
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Immutable log secured by <code className="text-indigo-600">trg_audit_append_only</code> trigger (no edits or deletes allowed)
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-sm">Audit Trail ({logs.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                placeholder="Search actor or action..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
            >
              <option value="">All Actions</option>
              <option value="LOGIN_SUCCESS">LOGIN_SUCCESS</option>
              <option value="LOGIN_FAILURE">LOGIN_FAILURE</option>
              <option value="REGISTER">REGISTER</option>
              <option value="KYC_STATUS_UPDATED">KYC_STATUS_UPDATED</option>
              <option value="ACCOUNT_OPENED">ACCOUNT_OPENED</option>
              <option value="ACCOUNT_STATUS_CHANGE">ACCOUNT_STATUS_CHANGE</option>
              <option value="TRANSFER_RETRY">TRANSFER_RETRY</option>
              <option value="EXCEPTION_APPROVED">EXCEPTION_APPROVED</option>
              <option value="LIMITS_UPDATED">LIMITS_UPDATED</option>
            </select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <TableSkeleton rows={6} cols={5} />
          ) : logs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-400">No audit entries match your search.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 font-semibold border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Entity</th>
                    <th className="py-3 px-4">IP</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                  {logs.map((l: any) => (
                    <tr key={l.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-sans text-slate-500 whitespace-nowrap">
                        {new Date(l.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-sans">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                          {l.actor_name || 'System'}
                        </span>
                        <span className="text-[10px] text-slate-400">{l.actor_email || '—'}</span>
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant={l.action.includes('FAIL') ? 'FAILED' : 'primary'}>{l.action}</Badge>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{l.entity || '—'}</td>
                      <td className="py-2.5 px-4 text-slate-400">{l.ip || '—'}</td>
                      <td className="py-2.5 px-4 text-[11px] text-slate-500 max-w-xs truncate">
                        {l.details ? JSON.stringify(l.details) : '—'}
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
