import request from 'supertest';
import { authenticator } from 'otplib';
import { app } from '../src/index';
import { pool } from '../src/db/pool';

describe('Security & Access Controls', () => {
  let customerToken: string;
  let priyaToken: string;
  let auditorToken: string;
  let rahulAccId: string;
  let priyaAccId: string;

  beforeAll(async () => {
    // Unlock users first
    await pool.query("UPDATE users SET failed_attempts = 0, locked_until = NULL");

    // Log in Rahul
    const rLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'rahul@bank.test', password: 'Demo@12345' });
    customerToken = rLogin.body.data.accessToken;

    // Log in Priya
    const pLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'priya@bank.test', password: 'Demo@12345' });
    priyaToken = pLogin.body.data.accessToken;

    // Log in Auditor
    const aLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'auditor@bank.test', password: 'Demo@12345' });
    auditorToken = aLogin.body.data.accessToken;

    const rAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '401234567890'")).rows[0];
    const pAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '402345678901'")).rows[0];

    rahulAccId = rAcc.id;
    priyaAccId = pAcc.id;
  });

  test('Customer cannot touch another customer account (Authorization check)', async () => {
    // Priya tries to transfer from Rahul's account
    const res = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${priyaToken}`)
      .set('Idempotency-Key', 'a0000000-0000-0000-0000-000000000001')
      .send({
        sourceAccountId: rahulAccId, // Not Priya's account!
        destinationAccountId: priyaAccId,
        amountPaise: 50000,
        mode: 'INTERNAL',
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('Auditor cannot execute write operations (RBAC enforced)', async () => {
    // Auditor tries to freeze an account
    const res = await request(app)
      .patch(`/api/accounts/${rahulAccId}/status`)
      .set('Authorization', `Bearer ${auditorToken}`)
      .send({ status: 'FROZEN' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('Lockout after 5 wrong password attempts', async () => {
    // Test on newuser@bank.test
    const email = 'newuser@bank.test';

    // 5 wrong attempts
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'WrongPassword123!' });
    }

    // 6th attempt should be locked
    const lockedRes = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'WrongPassword123!' });

    expect(lockedRes.status).toBe(403);
    expect(lockedRes.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(lockedRes.body.error.details.remainingSeconds).toBeGreaterThan(0);

    // Clean up
    await pool.query("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE email = $1", [email]);
  });

  test('High-value transfer (> INR 50,000) rejects invalid TOTP (403) and accepts valid TOTP', async () => {
    // Attempt with invalid OTP
    const badRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'b0000000-0000-0000-0000-000000000001')
      .send({
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 6000000, // INR 60,000
        mode: 'INTERNAL',
        otp: '000000',
      });

    expect(badRes.status).toBe(403);
    expect(badRes.body.error.code).toBe('INVALID_TOTP');

    // Fetch secret from TOTP endpoint and sign valid OTP
    const totpRes = await request(app)
      .get('/api/auth/totp-secret')
      .set('Authorization', `Bearer ${customerToken}`);
    const validOtp = authenticator.generate(totpRes.body.data.secret);

    const okRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('Idempotency-Key', 'b0000000-0000-0000-0000-000000000002')
      .send({
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 6000000,
        mode: 'INTERNAL',
        otp: validOtp,
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('COMPLETED');
  });

  test('Beneficiary cooldown enforced on newly added beneficiary', async () => {
    // Priya adds a fresh external beneficiary (active_from = NOW + 60s)
    const addRes = await request(app)
      .post('/api/accounts/beneficiaries')
      .set('Authorization', `Bearer ${priyaToken}`)
      .send({
        name: 'Cooldown Test Payee',
        accountNumber: '887766554433',
        bankName: 'ICICI Bank',
        ifsc: 'ICIC0001234',
      });

    expect(addRes.status).toBe(201);

    const txRes = await request(app)
      .post('/api/transfers')
      .set('Authorization', `Bearer ${priyaToken}`)
      .set('Idempotency-Key', 'c0000000-0000-0000-0000-000000000001')
      .send({
        sourceAccountId: priyaAccId,
        externalAccountNumber: '887766554433',
        externalIfsc: 'ICIC0001234',
        amountPaise: 50000,
        mode: 'IMPS',
      });

    expect(txRes.status).toBe(400);
    expect(txRes.body.error.code).toBe('BENEFICIARY_COOLDOWN');
  });
});
