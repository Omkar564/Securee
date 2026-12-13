/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  globalSetup: '<rootDir>/tests/globalSetup.ts',
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  coverageDirectory: 'coverage',
  collectCoverageFrom: [
    'src/modules/transfers/engine.ts',
    'src/modules/ledger/service.ts',
  ],
  coverageThreshold: {
    'src/modules/transfers/engine.ts': {
      lines: 80,
    },
    'src/modules/ledger/service.ts': {
      lines: 80,
    },
  },
  testTimeout: 45000,
};
