import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { TableSkeleton } from '../../components/Skeleton';
import { Users, UserPlus, Trash2, Clock, CheckCircle2, Inbox } from 'lucide-react';

export const CustomerBeneficiaries: React.FC = () => {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [name, setName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankName, setBankName] = useState('HDFC Bank');
  const [ifsc, setIfsc] = useState('HDFC0001234');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: beneficiariesData, isLoading } = useQuery({
    queryKey: ['beneficiaries'],
    queryFn: () => api.get('/api/accounts/beneficiaries'),
    refetchInterval: 1000, // live 1s countdown updates
  });

  const beneficiaries: any[] = Array.isArray(beneficiariesData?.data)
    ? beneficiariesData.data
    : Array.isArray(beneficiariesData?.beneficiaries)
    ? beneficiariesData.beneficiaries
    : [];

  const handleAddBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await api.post('/api/accounts/beneficiaries', {
        name,
        accountNumber,
        bankName,
        ifsc: ifsc.toUpperCase(),
      });
      setName('');
      setAccountNumber('');
      addToast('success', 'Payee added', 'Cooldown timer started before first transfer.');
      queryClient.invalidateQueries({ queryKey: ['beneficiaries'] });
    } catch (err: any) {
      const msg = err?.data?.error?.details?.[0]?.message || err?.data?.error?.message || err.message;
      setErrorMsg(msg);
      addToast('error', 'Failed to add payee', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/api/accounts/beneficiaries/${id}`);
      addToast('success', 'Payee removed');
      queryClient.invalidateQueries({ queryKey: ['beneficiaries'] });
    } catch (err: any) {
      addToast('error', 'Delete failed', err.message);
    }
  };

  const formatCountdown = (seconds: number) => {
    const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
    const secs = (seconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Users className="w-6 h-6 text-indigo-600" />
          Beneficiary Management
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Newly added payees require the configured cooling-off period before receiving funds
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Add Beneficiary Form */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <UserPlus className="w-4 h-4 text-indigo-600" />
              Add New Payee
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddBeneficiary} className="space-y-3.5">
              <Input
                label="Beneficiary Full Name"
                placeholder="e.g. Ramesh Kulkarni"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                label="Account Number"
                placeholder="e.g. 50100234567890"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                required
              />
              <Input
                label="Bank Name"
                placeholder="e.g. HDFC Bank, SBI, ICICI"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                required
              />
              <Input
                label="IFSC Code"
                placeholder="e.g. HDFC0001234"
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                required
              />

              {errorMsg && (
                <p className="text-xs text-rose-600 font-medium">{errorMsg}</p>
              )}

              <Button type="submit" loading={submitting} className="w-full bg-indigo-600 hover:bg-indigo-700">
                Register Beneficiary
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Saved Beneficiaries List */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm">Registered Payees ({beneficiaries.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <TableSkeleton rows={3} cols={3} />
            ) : beneficiaries.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Inbox className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-400">No beneficiaries registered yet.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {beneficiaries.map((b: any) => {
                  const cooldownLeft = b.cooldownRemaining || 0;
                  const isCoolingDown = cooldownLeft > 0;

                  return (
                    <div
                      key={b.id}
                      className="p-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                            {b.name}
                          </span>
                          {isCoolingDown ? (
                            <Badge variant="PENDING" className="gap-1 font-mono">
                              <Clock className="w-3 h-3" /> Available in {formatCountdown(cooldownLeft)}
                            </Badge>
                          ) : (
                            <Badge variant="ACTIVE" className="gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Active
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono flex flex-wrap items-center gap-2">
                          <span>A/C: {b.accountNumber || b.account_number}</span>
                          <span>•</span>
                          <span>{b.bankName || b.bank_name}</span>
                          <span>•</span>
                          <span>IFSC: {b.ifsc}</span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleDelete(b.id)}
                        aria-label={`Remove beneficiary ${b.name}`}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition"
                        title="Remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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
