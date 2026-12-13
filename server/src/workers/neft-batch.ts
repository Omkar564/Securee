import { pool } from '../db/pool';
import { config } from '../config';
import { processExternalWithBank } from '../modules/transfers/engine';

let intervalId: NodeJS.Timeout | null = null;

export async function runNeftBatchNow(): Promise<{ processedCount: number }> {
  console.log('[NeftBatch] Processing queued NEFT transfers...');

  const { rows } = await pool.query(
    `SELECT id, bank_reference, mode
       FROM transfers
      WHERE mode = 'NEFT' AND status = 'PENDING'
      ORDER BY created_at ASC`
  );

  for (const transfer of rows) {
    if (transfer.bank_reference) {
      await processExternalWithBank(transfer.id, transfer.bank_reference, transfer.mode);
    }
  }

  console.log(`[NeftBatch] Completed batch run: ${rows.length} transfers processed`);
  return { processedCount: rows.length };
}

export function startNeftBatch() {
  if (intervalId) return;

  const intervalSec = config.neftBatchIntervalSeconds || 60;
  intervalId = setInterval(async () => {
    try {
      await runNeftBatchNow();
    } catch (err) {
      console.error('[NeftBatch] Batch run error:', err);
    }
  }, intervalSec * 1000);
}

export function stopNeftBatch() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}
