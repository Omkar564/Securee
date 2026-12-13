import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { formatPaise, rupeesToPaise } from '../../lib/money';
import { generateUuid } from '../../lib/utils';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import {
  ArrowRightLeft,
  ShieldCheck,
  KeyRound,
  RotateCcw,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Zap,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';

export const CustomerSendMoney: React.FC = () => {
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<'INTERNAL' | 'IMPS' | 'NEFT'>('INTERNAL');
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [externalAccount, setExternalAccount] = useState('');
  const [externalIfsc, setExternalIfsc] = useState('HDFC0001234');
  const [recipientLabel, setRecipientLabel] = useState('');
  const [amountRupees, setAmountRupees] = useState('1000');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateUuid());
  const [otp, setOtp] = useState('');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: beneficiariesData } = useQuery({
    queryKey: ['beneficiaries'],
    queryFn: () => api.get('/api/accounts/beneficiaries'),
    refetchInterval: 2000,
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get('/api/accounts'),
  });

  const { data: limitsData } = useQuery({
    queryKey: ['transfer-limits'],
    queryFn: () => api.get('/api/transfers/limits'),
  });

  const { data: usageData } = useQuery({
    queryKey: ['daily-usage', sourceAccountId],
    queryFn: () => api.get(`/api/transfers/daily-usage/${sourceAccountId}`),
    enabled: !!sourceAccountId,
  });

  const { data: totpData } = useQuery({
    queryKey: ['totp-demo'],
    queryFn: () => api.get('/api/auth/totp-secret'),
    refetchInterval: 5000,
  });

  const accounts: any[] = Array.isArray(accountsData?.data) ? accountsData.data : [];
  const beneficiaries: any[] = Array.isArray(beneficiariesData?.data) ? beneficiariesData.data : [];

  useEffect(() => {
    if (accounts.length > 0 && !sourceAccountId) {
      setSourceAccountId(accounts[0].id);
    }
  }, [accounts, sourceAccountId]);

  const limitsList: any[] = limitsData?.data?.limits || [];
  const modeLimit = limitsList.find((l: any) => l.mode === mode);
  const dailyLimitPaise = BigInt(modeLimit?.daily_paise || '50000000');
  const perTxnLimitPaise = BigInt(modeLimit?.per_txn_paise || '20000000');
  const dailyUsedPaise = BigInt(usageData?.data?.dailyUsagePaise || '0');
  const usagePct = dailyLimitPaise > 0n ? Math.min(100, Number((dailyUsedPaise * 100n) / dailyLimitPaise)) : 0;

  const otpThresholdPaise = BigInt(limitsData?.data?.otpThresholdPaise || '5000000');
  const currentTotp = totpData?.data?.code || totpData?.code;

  const amountPaise = rupeesToPaise(amountRupees);
  const requiresOtp = amountPaise > otpThresholdPaise;

  // Check if selected recipient matches a beneficiary still in cooldown
  const targetAccNum = mode === 'INTERNAL' ? destinationAccountId : externalAccount;
  const matchedBeneficiary = beneficiaries.find(
    (b: any) => (b.accountNumber || b.account_number) === targetAccNum
  );
  const cooldownSeconds = matchedBeneficiary?.cooldownRemaining || 0;

  const handleOpenConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!sourceAccountId) return setErrorMsg('Please select a source account.');
    if (amountPaise <= 0n) return setErrorMsg('Amount must be greater than ₹0.00.');
    if (amountPaise > perTxnLimitPaise) {
      return setErrorMsg(`Amount exceeds ${mode} per-transaction limit (${formatPaise(perTxnLimitPaise)}).`);
    }
    if (mode === 'INTERNAL' && !destinationAccountId) {
      return setErrorMsg('Enter a destination internal account.');
    }
    if (mode !== 'INTERNAL' && (!externalAccount || !externalIfsc)) {
      return setErrorMsg('Enter external account number and valid IFSC.');
    }
    if (requiresOtp && otp.length !== 6) {
      return setErrorMsg(`Transfers above ${formatPaise(otpThresholdPaise)} require a 6-digit TOTP code.`);
    }
    setShowConfirmModal(true);
  };

  const handleExecuteTransfer = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    setResult(null);

    const payload: any = {
      sourceAccountId,
      mode,
      amountPaise: Number(amountPaise),
    };

    if (mode === 'INTERNAL') {
      payload.destinationAccountId = destinationAccountId;
    } else {
      payload.externalAccountNumber = externalAccount;
      payload.externalIfsc = externalIfsc.toUpperCase();
    }

    if (requiresOtp && otp) {
      payload.otp = otp;
    }

    try {
      const res = await api.post('/api/transfers', payload, {
        'Idempotency-Key': idempotencyKey,
      });
      const transferData = res?.data || res;
      setResult(transferData);
      setShowConfirmModal(false);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      queryClient.invalidateQueries({ queryKey: ['transfers'] });
      queryClient.invalidateQueries({ queryKey: ['daily-usage', sourceAccountId] });
      addToast('success', `Transfer ${transferData.status}`, `Amount ${formatPaise(amountPaise)} processed.`);
      setOtp('');
    } catch (err: any) {
      setShowConfirmModal(false);
      const detailStr = Array.isArray(err?.data?.error?.details)
        ? err.data.error.details.map((d: any) => `${d.field ? d.field + ': ' : ''}${d.message}`).join(', ')
        : '';
      const msg = detailStr || err?.data?.error?.message || err.message || 'Transfer failed';
      setErrorMsg(msg);
      addToast('error', 'Transfer Rejected', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <ArrowRightLeft className="w-6 h-6 text-indigo-600" />
          Send Money (3-Step Wizard)
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Protected by SHA-256 Idempotency Keys, ordered row locks, and Saga orchestration
        </p>
      </div>

      {/* Stepper Indicator */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { num: 1, label: '① Source & Mode' },
          { num: 2, label: '② Recipient Details' },
          { num: 3, label: '③ Amount & Auth' },
        ].map((s) => (
          <button
            key={s.num}
            type="button"
            onClick={() => setStep(s.num as 1 | 2 | 3)}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition text-center ${
              step === s.num
                ? 'bg-indigo-600 text-white border-indigo-600 shadow'
                : step > s.num
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-800'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm">
            {step === 1 && 'Step 1: Choose Source Account & Channel'}
            {step === 2 && 'Step 2: Select Payee or Enter Destination'}
            {step === 3 && 'Step 3: Amount, Limits & Verification'}
          </CardTitle>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
            <Zap className="w-3.5 h-3.5" /> Zero-Loss Ledger
          </span>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleOpenConfirm} className="space-y-5">
            {step === 1 && (
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Source Account</label>
                  <select
                    value={sourceAccountId}
                    onChange={(e) => setSourceAccountId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 px-3 text-sm font-mono"
                  >
                    {accounts.map((a: any) => (
                      <option key={a.id} value={a.id}>
                        A/C {a.account_number} ({a.status}) — {formatPaise(a.balance_paise)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Transfer Channel</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {[
                      { id: 'INTERNAL', name: 'Internal Transfer', desc: 'Instant • Single ACID Txn' },
                      { id: 'IMPS', name: 'IMPS Outward', desc: 'Realtime • Saga + Suspense' },
                      { id: 'NEFT', name: 'NEFT Outward', desc: 'Batched • 60s Worker Cycle' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMode(m.id as any)}
                        className={`p-3 rounded-xl border text-left transition ${
                          mode === m.id
                            ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-100 shadow-sm'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="font-bold text-xs">{m.name}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{m.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="button" onClick={() => setStep(2)} className="bg-indigo-600 hover:bg-indigo-700">
                    Next: Recipient <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                {mode === 'INTERNAL' ? (
                  <div className="space-y-2">
                    <Input
                      label="Destination Internal Account Number"
                      placeholder="12-digit Account Number (e.g. 402345678901)"
                      value={destinationAccountId}
                      onChange={(e) => {
                        setDestinationAccountId(e.target.value);
                        setRecipientLabel(`Internal A/C ${e.target.value}`);
                      }}
                      required
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDestinationAccountId('402345678901');
                          setRecipientLabel('Priya Patel (402345678901)');
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono"
                      >
                        Priya Patel (402345678901)
                      </button>
                      {accounts
                        .filter((a: any) => a.id !== sourceAccountId)
                        .map((other: any) => (
                          <button
                            key={other.id}
                            type="button"
                            onClick={() => {
                              setDestinationAccountId(other.account_number);
                              setRecipientLabel(`Self A/C (${other.account_number})`);
                            }}
                            className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono"
                          >
                            Self A/C ({other.account_number})
                          </button>
                        ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {beneficiaries.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Choose Saved Beneficiary
                        </label>
                        <select
                          onChange={(e) => {
                            const b = beneficiaries.find((x: any) => x.id === e.target.value);
                            if (b) {
                              setExternalAccount(b.accountNumber || b.account_number);
                              setExternalIfsc(b.ifsc);
                              setRecipientLabel(`${b.name} (${b.bankName || b.bank_name})`);
                            }
                          }}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 px-3 text-xs"
                        >
                          <option value="">-- Select a registered payee --</option>
                          {beneficiaries.map((b: any) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.bankName || b.bank_name}) — {b.accountNumber || b.account_number}
                              {b.cooldownRemaining > 0 ? ` [Cooldown ${b.cooldownRemaining}s]` : ' [Active]'}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input
                        label="External Account Number"
                        placeholder="9-18 digits"
                        value={externalAccount}
                        onChange={(e) => {
                          setExternalAccount(e.target.value);
                          setRecipientLabel(`${e.target.value} (${externalIfsc})`);
                        }}
                        required
                      />
                      <Input
                        label="Destination IFSC"
                        placeholder="HDFC0001234"
                        value={externalIfsc}
                        onChange={(e) => setExternalIfsc(e.target.value.toUpperCase())}
                        required
                      />
                    </div>
                  </div>
                )}

                {cooldownSeconds > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 font-mono">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>
                      Beneficiary cooldown active: transfers blocked for {cooldownSeconds}s to prevent rapid drain.
                    </span>
                  </div>
                )}

                <div className="flex justify-between pt-2">
                  <Button type="button" variant="outline" onClick={() => setStep(1)}>
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button type="button" onClick={() => setStep(3)} className="bg-indigo-600 hover:bg-indigo-700">
                    Next: Amount &amp; Review <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                {/* Daily Limit Usage Bar */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {mode} Daily Limit Usage
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {formatPaise(dailyUsedPaise)} / {formatPaise(dailyLimitPaise)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full transition-all ${usagePct > 85 ? 'bg-rose-500' : 'bg-indigo-600'}`}
                      style={{ width: `${usagePct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Per-transaction max: {formatPaise(perTxnLimitPaise)}
                  </div>
                </div>

                {/* Amount Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Amount (₹ INR)</label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 font-bold text-slate-400">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={amountRupees}
                      onChange={(e) => setAmountRupees(e.target.value)}
                      className="w-full pl-8 pr-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-mono text-base font-bold bg-white dark:bg-slate-900"
                      required
                    />
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 font-mono">
                    <span>Paise: {amountPaise.toString()}</span>
                    {requiresOtp && (
                      <span className="text-amber-600 font-semibold flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> TOTP Required (&gt; {formatPaise(otpThresholdPaise)})
                      </span>
                    )}
                  </div>
                </div>

                {/* Inline TOTP Section when required */}
                {requiresOtp && (
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-3">
                    <Input
                      label="6-Digit Authenticator TOTP Code"
                      placeholder="123456"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      className="font-mono text-lg tracking-widest"
                    />
                    {currentTotp && (
                      <div className="flex items-center justify-between text-xs bg-white/70 dark:bg-slate-900/70 p-2 rounded-lg">
                        <span className="text-amber-900 dark:text-amber-300 font-semibold">
                          Demo Authenticator Code: <strong className="font-mono text-sm">{currentTotp}</strong>
                        </span>
                        <Button size="sm" type="button" variant="outline" onClick={() => setOtp(currentTotp)}>
                          Auto-Fill
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* Idempotency Key */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                      Idempotency-Key (UUID)
                    </span>
                    <button
                      type="button"
                      onClick={() => setIdempotencyKey(generateUuid())}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> New Key
                    </button>
                  </div>
                  <input
                    type="text"
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    className="w-full text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2.5 py-1.5 text-slate-600 dark:text-slate-300"
                  />
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-400 font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="flex justify-between pt-2">
                  <Button type="button" variant="outline" onClick={() => setStep(2)}>
                    <ChevronLeft className="w-4 h-4 mr-1" /> Back
                  </Button>
                  <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700">
                    Review &amp; Confirm {formatPaise(amountPaise)}
                  </Button>
                </div>
              </div>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Pre-Send Confirmation Modal */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        title="Confirm Fund Transfer"
        description="Verify details before committing to the append-only ledger"
      >
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Transfer Amount</span>
              <span className="font-mono font-bold text-base text-slate-900 dark:text-slate-100">
                {formatPaise(amountPaise)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Channel</span>
              <Badge variant="primary">{mode}</Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Recipient</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {recipientLabel || targetAccNum}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Fee</span>
              <span className="text-emerald-600 font-semibold">₹0.00 (Fee-free)</span>
            </div>
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
              <span className="text-[10px] text-slate-400 block">Idempotency-Key</span>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all">
                {idempotencyKey}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowConfirmModal(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleExecuteTransfer}
              loading={submitting}
              className="bg-indigo-600 hover:bg-indigo-700"
            >
              Confirm &amp; Send
            </Button>
          </div>
        </div>
      </Modal>

      {/* Server-Confirmed Result */}
      {result && (
        <Card className="border-emerald-400 bg-emerald-50/20 dark:bg-emerald-950/20 animate-in zoom-in-95">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <CardTitle className="text-sm">
                {result._replayed ? 'Idempotent Replay Returned' : 'Transfer Confirmed by Server'}
              </CardTitle>
            </div>
            <Badge variant={result.status}>{result.status}</Badge>
          </CardHeader>
          <CardContent className="space-y-2 font-mono text-xs">
            <div className="grid grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
              <div>Transfer ID:</div>
              <div className="font-bold text-slate-900 dark:text-slate-100 break-all">{result.transferId}</div>
              <div>Amount:</div>
              <div className="font-bold text-emerald-600">{formatPaise(result.amountPaise || amountPaise)}</div>
              <div>Status:</div>
              <div>{result.status}</div>
            </div>
            {result.status === 'PENDING' && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 font-sans pt-1">
                External {mode} saga started. Balance debited to SUSPENSE and updates live via SSE as the bank responds.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};
