import React from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PortalShell } from '../../components/PortalShell';

export const StaffLayout: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!['TELLER', 'ADMIN', 'AUDITOR'].includes(user.role)) {
    return <Navigate to="/customer/dashboard" replace />;
  }

  return (
    <PortalShell portalType="staff">
      <Outlet />
    </PortalShell>
  );
};
