import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatPaise } from '../../lib/money';
import { Card, CardHeader, CardTitle, CardContent } from '../../components/Card';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { CardSkeleton } from '../../components/Skeleton';
import { Sliders, Save } from 'lucide-react';

export const StaffSettings: React.FC = () => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const canEdit = user?.role === 'ADMIN';

  const { data: limitsData, isLoading: loadingLimits } = useQuery({
    queryKey: ['admin-limits'],
    queryFn: () => api.get('/api/admin/limits'),
  });

  const { data: settingsData, isLoading: loadingSettings } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.get('/api/admin/settings'),
  });

  const [limitsDraft, setLimitsDraft] = useState<Record<string, { perTxn: string; daily: string }>>({});
  const [settingsDraft, setSettingsDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const rows: any[] = limitsData?.data || [];
    const map: Record<string, { perTxn: string; daily: string }> = {};
    rows.forEach((r) => {
      map[r.mode] = {
        perTxn: String(Number(r.per_txn_paise) / 100),
        daily: String(Number(r.daily_paise) / 100),
      };
    });
    setLimitsDraft(map);
  }, [limitsData]);

  useEffect(() => {
    if (settingsData?.data) {
      setSettingsDraft(settingsData.data);
    }
  }, [settingsData]);

  const saveLimitMutation = useMutation({
    mutationFn: ({ mode, perTxnRupees, dailyRupees }: { mode: string; perTxnRupees: string; dailyRupees: string }) =>
      api.put(`/api/admin/limits/${mode}`, {
        perTxnPaise: Math.round(Number(perTxnRupees) * 100),
        dailyPaise: Math.round(Number(dailyRupees) * 100),
      }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['admin-limits'] });
      queryClient.invalidateQueries({ queryKey: ['transfer-limits'] });
      addToast('success', `${vars.mode} Limits Updated`);
    },
    onError: (err: any) => addToast('error', 'Failed to update limits', err?.data?.error?.message || err.message),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: () => api.put('/api/admin/settings', settingsDraft),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      queryClient.invalidateQueries({ queryKey: ['transfer-limits'] });
      addToast('success', 'System Settings Saved');
    },
    onError: (err: any) => addToast('error', 'Failed to save settings', err?.data?.error?.message || err.message),
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Sliders className="w-6 h-6 text-indigo-600" />
          Transfer Limits &amp; Security Settings
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Admin-editable channel thresholds, beneficiary cooldown seconds, and TOTP enforcement limit
        </p>
      </div>

      {!canEdit && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
          Viewing in read-only mode. Only <strong>ADMIN</strong> can modify limits or settings.
        </div>
      )}

      {loadingLimits ? (
        <CardSkeleton count={3} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {Object.entries(limitsDraft).map(([mode, vals]) => (
            <Card key={mode}>
              <CardHeader>
                <CardTitle className="text-sm font-mono">{mode} Channel Limits</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Input
                  label="Per-Transaction Max (₹)"
                  type="number"
                  disabled={!canEdit}
                  value={vals.perTxn}
                  onChange={(e) =>
                    setLimitsDraft((prev) => ({
                      ...prev,
                      [mode]: { ...prev[mode], perTxn: e.target.value },
                    }))
                  }
                />
                <Input
                  label="Daily Max (₹)"
                  type="number"
                  disabled={!canEdit}
                  value={vals.daily}
                  onChange={(e) =>
                    setLimitsDraft((prev) => ({
                      ...prev,
                      [mode]: { ...prev[mode], daily: e.target.value },
                    }))
                  }
                />
                {canEdit && (
                  <Button
                    size="sm"
                    onClick={() =>
                      saveLimitMutation.mutate({
                        mode,
                        perTxnRupees: vals.perTxn,
                        dailyRupees: vals.daily,
                      })
                    }
                    loading={saveLimitMutation.isPending}
                    icon={<Save className="w-3.5 h-3.5" />}
                    className="w-full bg-indigo-600 hover:bg-indigo-700"
                  >
                    Save {mode}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Application Security &amp; Worker Parameters</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loadingSettings ? (
            <p className="text-xs text-slate-400">Loading settings...</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {Object.entries(settingsDraft).map(([key, value]) => (
                  <Input
                    key={key}
                    label={key}
                    disabled={!canEdit}
                    value={value}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        [key]: e.target.value,
                      }))
                    }
                    helperText={
                      key === 'otp_threshold_paise'
                        ? `Current: ${formatPaise(value)}`
                        : key === 'beneficiary_cooldown_seconds'
                        ? 'Real prod: 86400s (24h); Demo: 60s'
                        : undefined
                    }
                  />
                ))}
              </div>
              {canEdit && (
                <div className="flex justify-end">
                  <Button
                    onClick={() => saveSettingsMutation.mutate()}
                    loading={saveSettingsMutation.isPending}
                    icon={<Save className="w-4 h-4" />}
                    className="bg-indigo-600 hover:bg-indigo-700"
                  >
                    Save All Settings
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
