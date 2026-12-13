import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { Login } from './portals/auth/Login';
import { Register } from './portals/auth/Register';
import { CustomerLayout } from './portals/customer/CustomerLayout';
import { CustomerDashboard } from './portals/customer/Dashboard';
import { CustomerSendMoney } from './portals/customer/SendMoney';
import { CustomerAccounts } from './portals/customer/Accounts';
import { CustomerBeneficiaries } from './portals/customer/Beneficiaries';
import { CustomerTransfers } from './portals/customer/Transfers';
import { CustomerNotifications } from './portals/customer/Notifications';
import { CustomerSecurity } from './portals/customer/Security';
import { StaffLayout } from './portals/staff/StaffLayout';
import { StaffDashboard } from './portals/staff/Dashboard';
import { StaffTransfers } from './portals/staff/Transfers';
import { StaffCustomersKyc } from './portals/staff/CustomersKyc';
import { StaffLedgerExplorer } from './portals/staff/LedgerExplorer';
import { StaffReconciliation } from './portals/staff/Reconciliation';
import { StaffBankSim } from './portals/staff/BankSim';
import { StaffSettings } from './portals/staff/Settings';
import { StaffAuditLog } from './portals/staff/AuditLog';
import { DemoLab } from './portals/staff/DemoLab';

export const App: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  const getDefaultRoute = () => {
    if (!user) return '/login';
    if (['TELLER', 'ADMIN', 'AUDITOR'].includes(user.role)) {
      return '/staff/dashboard';
    }
    return '/customer/dashboard';
  };

  return (
    <Routes>
      <Route path="/" element={<Navigate to={getDefaultRoute()} replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      {/* Customer Portal (7 screens) */}
      <Route path="/customer" element={<CustomerLayout />}>
        <Route index element={<Navigate to="/customer/dashboard" replace />} />
        <Route path="dashboard" element={<CustomerDashboard />} />
        <Route path="send" element={<CustomerSendMoney />} />
        <Route path="accounts" element={<CustomerAccounts />} />
        <Route path="beneficiaries" element={<CustomerBeneficiaries />} />
        <Route path="transfers" element={<CustomerTransfers />} />
        <Route path="notifications" element={<CustomerNotifications />} />
        <Route path="security" element={<CustomerSecurity />} />
      </Route>

      {/* Staff & Admin Portal (Overview, Transactions, KYC, Ledger, Recon, Bank Sim, Settings, Audit, Demo Lab) */}
      <Route path="/staff" element={<StaffLayout />}>
        <Route index element={<Navigate to="/staff/dashboard" replace />} />
        <Route path="dashboard" element={<StaffDashboard />} />
        <Route path="transfers" element={<StaffTransfers />} />
        <Route path="kyc" element={<StaffCustomersKyc />} />
        <Route path="ledger" element={<StaffLedgerExplorer />} />
        <Route path="reconciliation" element={<StaffReconciliation />} />
        <Route path="bank-sim" element={<StaffBankSim />} />
        <Route path="settings" element={<StaffSettings />} />
        <Route path="audit" element={<StaffAuditLog />} />
        <Route path="demo-lab" element={<DemoLab />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};
