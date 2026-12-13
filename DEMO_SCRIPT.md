# 5-Minute Live Viva Demo Walkthrough

Use this exact order of screens and talking points during your external project presentation.

---

## Before Starting
1. Ensure the system is running (`npm run dev` or `npm run build && NODE_ENV=production npm start`).
2. Open **two browser tabs** to `http://localhost:5173/login` so you can prove live SSE updates across tabs.
3. Point out the split-layout Login page, security highlights, **Demo Credentials** chips, and **`SIMULATED BANK`** badge.

---

## Step 1: Customer Portal & Real Double-Entry Ledger (0:00 – 1:15)
1. Sign in as **Rahul Verma** (`rahul@bank.test` / `Demo@12345`) in **Tab 1**.
2. On **Dashboard** (`/customer/dashboard`):
   - Show the gradient balance card (`₹...` whole-paise `BIGINT` formatting via `Intl.NumberFormat('en-IN')`), active accounts, **7-Day Cash Flow Bar Chart** (real DB ledger sums), and live **SSE indicator** (`Live` green pulsing dot).
3. Open **Accounts & Ledger** (`/customer/accounts`):
   - Point out **Open New Account** (enforces KYC `VERIFIED`) and the **Ledger Statement** with `balance_after_paise` running balances + **Export CSV**.
4. Open **Beneficiaries** (`/customer/beneficiaries`):
   - Add a payee and point out the live `Available in 00:xx` cooldown timer protecting against instant account takeover drains.
5. Open **Security & Profile** (`/customer/security`):
   - Show the **Demo Authenticator** widget generating a live 6-digit RFC 6238 TOTP code with a 30-second countdown ring, active sessions, and Argon2 password update.

---

## Step 2: Live Cross-Tab SSE, Idempotency & TOTP Transfer (1:15 – 2:30)
1. Keep **Tab 1** open on Rahul's Dashboard.
2. In **Tab 2**, log in as **Priya Patel** (`priya@bank.test` / `Demo@12345`) and go to **Send Money** (`/customer/send`):
   - **Step 1:** Choose `INTERNAL` transfer channel.
   - **Step 2:** Select Rahul's account (`401234567890`).
   - **Step 3:** Show the **Daily Limit Usage bar**, enter `₹1,000`, point out the **Idempotency-Key** UUID, click **Review & Confirm**, show the confirmation modal (with fee-free note & key), and click **Confirm & Send**.
   - **Switch to Tab 1** without refreshing: Rahul's total balance animates up live via Outbox Relay + SSE and a Toast notification pops up!
3. Demonstrate **Idempotency Replay**: click **Confirm & Send** again with the *same* `Idempotency-Key` → returns cached response (`Idempotent Replay`), zero duplicate debit!
4. Demonstrate **High-Value TOTP**: enter `₹60,000` (> `₹50,000` threshold) → try wrong OTP (`000000`) → rejected (`403 INVALID_TOTP`); click **Auto-Fill** from the Demo Authenticator → succeeds!

---

## Step 3: Staff Portal, Bank Simulator, KYC & Governance (2:30 – 3:45)
1. Switch to **Admin One (Maker)** (`admin1@bank.test`) using the top-right switcher.
2. Open **Overview** (`/staff/dashboard`): point out real KPIs, volume/status donut charts, Nostro balance, and Circuit Breaker state.
3. Open **Simulated Bank** (`/staff/bank-sim`):
   - Show modes (`NORMAL`, `SLOW`, `TIMEOUT`, `ALWAYS_REJECT`, `FLAKY`), latency & failure sliders, bank-side transactions table, **Download Bank Settlement CSV**, and the **"Limits of the Simulation"** disclosure.
4. Open **Customers & KYC** (`/staff/kyc`): verify `newuser@bank.test` KYC or demonstrate freezing/unfreezing an account.
5. Open **Ledger Explorer** (`/staff/ledger`):
   - Show the **Per-Account Balance Check Table** (`Opening + Credits − Debits == Stored Balance`), Integrity Banner (`Sum = 0 ✔`), and click **"Try to Edit a Row"** → shows PostgreSQL rejecting the `UPDATE` with `append-only table`.
6. Open **Reconciliation** (`/staff/reconciliation`):
   - Click **"Load Paper Sample (10/11)"** → shows **54.5% match rate** (`6 matched, 1 amount, 2 status, 1 duplicate, 1 missing in ledger, 1 missing in bank`) matching Fig. 6!
   - Click **Propose (Maker)** on an exception, notice Admin 1 cannot approve own proposal; switch to **Admin Two (Checker)** (`admin2@bank.test`) and click **Approve (Checker)**.
   - Click **CSV** and **PDF** to download the audit reports.
7. Briefly switch to **Auditor Sharma** (`auditor@bank.test`) to prove write buttons disappear and API writes return `403`.

---

## Step 4: Demo Lab & Naive vs Safe Comparison (3:45 – 5:00)
1. Switch back to **Admin One** and open **Demo Lab** (`/staff/demo-lab`).
2. Run **#4 (200–1,000 Parallel Transfers)** using the slider → **0 negative balances, 0 deadlocks**, integrity check stays balanced (`Δ = ₹0.00`).
3. Run **#6 (Mock Bank Timeout)** & **#7 (Mock Bank Rejects Payment)** → shows Table II L1–L4 ledger postings restoring the customer balance.
4. Click **Compare Side-by-Side** on the **Naive (Unsafe) vs Safe Engine** card → exposes how the Naive read-modify-write overdraws the account while the Safe engine enforces ordered locks and idempotency cleanly.
5. Point out the live green **Integrity Check** banner at the top confirming zero discrepancy across the whole database.
