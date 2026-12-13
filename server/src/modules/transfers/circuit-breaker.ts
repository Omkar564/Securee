/**
 * Simple in-memory circuit breaker for external bank calls.
 *
 * States:
 *   CLOSED    — normal operation, all calls pass through.
 *   OPEN      — all calls fail-fast without executing.
 *   HALF_OPEN — one test call is allowed; success → CLOSED, failure → OPEN.
 */

import { pool } from '../../db/pool';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface CircuitBreakerOptions {
  /** Number of consecutive failures before the circuit opens (default 5). */
  threshold: number;
  /** Seconds to stay OPEN before moving to HALF_OPEN (default 30). */
  cooldownSeconds: number;
}

class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private lastFailureTime: number | null = null;
  private threshold = 5;
  private cooldownMs = 30_000;
  private initialised = false;

  /**
   * Load threshold / cooldown from app_settings once.
   * Safe to call multiple times — only the first call hits the DB.
   */
  async init(): Promise<void> {
    if (this.initialised) return;
    try {
      const { rows } = await pool.query<{ key: string; value: string }>(
        `SELECT key, value FROM app_settings
         WHERE key IN ('circuit_breaker_threshold', 'circuit_breaker_cooldown_seconds')`
      );
      for (const row of rows) {
        if (row.key === 'circuit_breaker_threshold') {
          const parsed = parseInt(row.value, 10);
          if (!Number.isNaN(parsed) && parsed > 0) this.threshold = parsed;
        }
        if (row.key === 'circuit_breaker_cooldown_seconds') {
          const parsed = parseInt(row.value, 10);
          if (!Number.isNaN(parsed) && parsed > 0) this.cooldownMs = parsed * 1000;
        }
      }
    } catch {
      // Use defaults if the table doesn't exist yet.
    }
    this.initialised = true;
  }

  /**
   * Execute `fn` through the circuit breaker.
   * Throws an error with `code = 'CIRCUIT_OPEN'` when the circuit is open.
   */
  async call<T>(fn: () => Promise<T>): Promise<T> {
    await this.init();
    this.evaluateState();

    if (this.state === 'OPEN') {
      const err: any = new Error('Circuit breaker is OPEN — failing fast');
      err.code = 'CIRCUIT_OPEN';
      throw err;
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    }
  }

  getState(): CircuitState {
    this.evaluateState();
    return this.state;
  }

  /** Force-reset to CLOSED (e.g. after manual intervention). */
  reset(): void {
    this.state = 'CLOSED';
    this.consecutiveFailures = 0;
    this.lastFailureTime = null;
  }

  // ── Internal helpers ──────────────────────────────────────────────────────

  private evaluateState(): void {
    if (
      this.state === 'OPEN' &&
      this.lastFailureTime !== null &&
      Date.now() - this.lastFailureTime >= this.cooldownMs
    ) {
      this.state = 'HALF_OPEN';
    }
  }

  private onSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = 'CLOSED';
  }

  private onFailure(): void {
    this.consecutiveFailures++;
    this.lastFailureTime = Date.now();

    if (this.state === 'HALF_OPEN') {
      // Test call failed — go back to OPEN.
      this.state = 'OPEN';
      return;
    }

    if (this.consecutiveFailures >= this.threshold) {
      this.state = 'OPEN';
    }
  }
}

/** Singleton circuit breaker for external bank calls. */
export const circuitBreaker = new CircuitBreaker();
