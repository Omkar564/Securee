import { pool } from '../db/pool';
import { config } from '../config';
import { completeExternalTransfer, failExternalTransfer } from '../modules/transfers/engine';

let intervalId: NodeJS.Timeout | null = null;
const checkCounts = new Map<string, number>();

export function startRecoveryJob() {
  if (intervalId) return;

  intervalId = setInterval(async () => {
    try {
      const settingRes = await pool.query(
        "SELECT value FROM app_settings WHERE key = 'pending_max_age_seconds'"
      );
      const maxAgeSec = parseInt(settingRes.rows[0]?.value || '30', 10);

      // Find stuck PENDING transfers
      const { rows } = await pool.query(
        `SELECT id, bank_reference, mode, retry_count, updated_at
           FROM transfers
          WHERE status = 'PENDING'
            AND mode IN ('IMPS', 'NEFT')
            AND updated_at < NOW() - ($1 || ' seconds')::interval
          LIMIT 10`,
        [maxAgeSec]
      );

      for (const transfer of rows) {
        const bankRef = transfer.bank_reference;
        if (!bankRef) continue;

        const checks = (checkCounts.get(transfer.id) || 0) + 1;
        checkCounts.set(transfer.id, checks);

        try {
          const resp = await fetch(`http://localhost:${config.port}/bank/status/${bankRef}`);
          if (resp.ok) {
            const json: any = await resp.json();
            const bankStatus = json.data?.status;

            if (bankStatus === 'COMPLETED') {
              console.log(`[RecoveryJob] Bank confirmed transfer ${transfer.id} COMPLETED`);
              await completeExternalTransfer(transfer.id, bankRef);
              checkCounts.delete(transfer.id);
            } else if (bankStatus === 'FAILED') {
              console.log(`[RecoveryJob] Bank confirmed transfer ${transfer.id} FAILED, posting reversal`);
              await failExternalTransfer(transfer.id, 'BANK_CONFIRMED_FAILED');
              checkCounts.delete(transfer.id);
            }
          } else if (resp.status === 404) {
            // Not found at bank yet
            if (checks >= 3) {
              console.warn(`[RecoveryJob] Transfer ${transfer.id} unresolved after ${checks} checks -> moving to REVIEW`);
              await pool.query(
                "UPDATE transfers SET status = 'REVIEW', updated_at = NOW() WHERE id = $1",
                [transfer.id]
              );
              checkCounts.delete(transfer.id);
            }
          }
        } catch (fetchErr) {
          // Bank server down / network error
          if (checks >= 3) {
            console.warn(`[RecoveryJob] Transfer ${transfer.id} failed network checks -> moving to REVIEW`);
            await pool.query(
              "UPDATE transfers SET status = 'REVIEW', updated_at = NOW() WHERE id = $1",
              [transfer.id]
            );
            checkCounts.delete(transfer.id);
          }
        }
      }
    } catch (err) {
      console.error('[RecoveryJob] Error in recovery loop:', err);
    }
  }, 10000);
}

export function stopRecoveryJob() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}
