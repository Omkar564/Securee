import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '5s', target: 10 },  // Ramp-up
    { duration: '15s', target: 50 }, // Sustained concurrent load
    { duration: '5s', target: 0 },   // Ramp-down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // 95% of requests must complete below 500ms
    http_req_failed: ['rate<0.01'],    // Error rate must be under 1%
  },
};

const BASE_URL = __ENV.API_URL || 'http://localhost:4000';

// Helper to generate UUID v4
function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function setup() {
  // Login as Rahul (Customer) to obtain JWT
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({
      email: 'rahul@bank.test',
      password: 'Demo@12345',
    }),
    {
      headers: { 'Content-Type': 'application/json' },
    }
  );

  const token = loginRes.json().data.accessToken;

  // Fetch Rahul's account IDs
  const accRes = http.get(`${BASE_URL}/api/accounts`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  const accounts = accRes.json().data;
  return {
    token,
    sourceAccountId: accounts[0]?.id,
    destinationAccountId: '402345678901', // Priya's account
  };
}

export default function (data) {
  const idempotencyKey = uuidv4();

  const payload = JSON.stringify({
    sourceAccountId: data.sourceAccountId,
    destinationAccountId: data.destinationAccountId,
    mode: 'INTERNAL',
    amountPaise: 10000, // ₹100.00
  });

  const params = {
    headers: {
      Authorization: `Bearer ${data.token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
  };

  const res = http.post(`${BASE_URL}/api/transfers`, payload, params);

  check(res, {
    'status is 200 or 202': (r) => r.status === 200 || r.status === 202,
    'transfer has valid status': (r) => {
      const body = r.json().data;
      return body?.status === 'COMPLETED' || body?.status === 'PENDING';
    },
    'no deadlock error': (r) => !r.body.includes('deadlock detected'),
  });

  sleep(0.1);
}

export function teardown() {
  const adminLogin = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({
      email: 'auditor@bank.test',
      password: 'Demo@12345',
    }),
    {
      headers: { 'Content-Type': 'application/json' },
    }
  );
  const auditorToken = adminLogin.json().data.accessToken;

  const checkRes = http.get(`${BASE_URL}/api/admin/integrity-check`, {
    headers: {
      Authorization: `Bearer ${auditorToken}`,
    },
  });

  console.log('Post-Load Test Double-Entry Integrity Check:', checkRes.body);
}
