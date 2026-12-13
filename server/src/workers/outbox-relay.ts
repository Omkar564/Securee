import { pool } from '../db/pool';
import { broadcastToUser, broadcastToAll } from '../modules/events/routes';
import { v4 as uuidv4 } from 'uuid';

let intervalId: NodeJS.Timeout | null = null;

export function startOutboxRelay() {
  if (intervalId) return;

  intervalId = setInterval(async () => {
    try {
      // Fetch unpublished outbox events
      const { rows } = await pool.query(
        `SELECT id, topic, payload, created_at
           FROM outbox_events
          WHERE published_at IS NULL
          ORDER BY created_at ASC
          LIMIT 20`
      );

      for (const event of rows) {
        const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;

        // If it's a transfer event, find the user to notify
        if (payload.transferId) {
          const tRes = await pool.query(
            'SELECT user_id, amount_paise, mode, status, source_account_id, destination_account_id FROM transfers WHERE id = $1',
            [payload.transferId]
          );

          if (tRes.rows.length > 0) {
            const transfer = tRes.rows[0];
            const amtInr = (Number(transfer.amount_paise) / 100).toFixed(2);

            let subject = 'Transfer Update';
            let body = `Transfer ${payload.transferId} status is ${transfer.status}.`;

            if (event.topic === 'transfer.completed') {
              subject = 'Transfer Completed';
              body = `INR ${amtInr} has been transferred successfully via ${transfer.mode}.`;
            } else if (event.topic === 'transfer.reversed') {
              subject = 'Transfer Reversed';
              body = `INR ${amtInr} has been reversed back to your account.`;
            } else if (event.topic === 'transfer.initiated') {
              subject = 'Transfer Processing';
              body = `INR ${amtInr} transfer initiated via ${transfer.mode}.`;
            }

            // Create notification row
            await pool.query(
              `INSERT INTO notifications (id, user_id, channel, subject, body)
               VALUES ($1, $2, 'INAPP', $3, $4)`,
              [uuidv4(), transfer.user_id, subject, body]
            );

            // Push SSE to the user
            broadcastToUser(transfer.user_id, {
              type: event.topic,
              transferId: payload.transferId,
              status: transfer.status,
              subject,
              body,
            });

            // If there's an internal destination account with a different user, notify them too
            if (transfer.destination_account_id) {
              const destAcc = await pool.query(
                'SELECT user_id FROM accounts WHERE id = $1',
                [transfer.destination_account_id]
              );
              if (destAcc.rows[0]?.user_id && destAcc.rows[0].user_id !== transfer.user_id) {
                const credUserId = destAcc.rows[0].user_id;
                const credSub = 'Account Credited';
                const credBody = `INR ${amtInr} has been credited to your account.`;

                await pool.query(
                  `INSERT INTO notifications (id, user_id, channel, subject, body)
                   VALUES ($1, $2, 'INAPP', $3, $4)`,
                  [uuidv4(), credUserId, credSub, credBody]
                );

                broadcastToUser(credUserId, {
                  type: 'transfer.credited',
                  transferId: payload.transferId,
                  amountPaise: transfer.amount_paise,
                  subject: credSub,
                  body: credBody,
                });
              }
            }
          }
        }

        // Also broadcast staff/global updates
        broadcastToAll({
          type: 'OUTBOX_EVENT',
          topic: event.topic,
          payload,
        });

        // Mark published
        await pool.query(
          'UPDATE outbox_events SET published_at = NOW() WHERE id = $1',
          [event.id]
        );
      }
    } catch (err) {
      console.error('[OutboxRelay] Error processing events:', err);
    }
  }, 2000);
}

export function stopOutboxRelay() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}
