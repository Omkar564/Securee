import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useSSE } from '../lib/sse';
import { Badge } from './Badge';
import {
  Building2,
  WifiOff,
  Bell,
  LogOut,
  UserCheck,
  ChevronDown,
  Sun,
  Moon,
  ArrowRightLeft,
  LayoutDashboard,
  Wallet,
  Users,
  FileCheck2,
  Cpu,
  BookOpen,
  Shield,
  Sliders,
  Server,
  ScrollText,
  History,
  Menu,
  X,
  UserCog,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  accent?: boolean;
}

interface PortalShellProps {
  children: React.ReactNode;
  portalType: 'customer' | 'staff';
}

export const PortalShell: React.FC<PortalShellProps> = ({ children, portalType }) => {
  const { user, logout, switchUser } = useAuth();
  const { addToast } = useToast();
  const { isConnected, lastEvent } = useSSE();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [showSwitchMenu, setShowSwitchMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [darkMode, setDarkMode] = useState(() => document.documentElement.classList.contains('dark'));

  // Surface live SSE transfer updates via Toast
  useEffect(() => {
    if (!lastEvent || !lastEvent.type || lastEvent.type === 'CONNECTED') return;
    if (lastEvent.subject) {
      addToast(
        lastEvent.type.includes('reversed') || lastEvent.type.includes('failed') ? 'warning' : 'success',
        lastEvent.subject,
        lastEvent.body
      );
    }
  }, [lastEvent, addToast]);

  const toggleDarkMode = () => {
    if (darkMode) {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
      setDarkMode(false);
    } else {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
      setDarkMode(true);
    }
  };

  const { data: notificationsData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/api/events/notifications?limit=5'),
    enabled: !!user,
    refetchInterval: 10000,
  });

  const { data: unreadCountData } = useQuery({
    queryKey: ['notifications-count'],
    queryFn: () => api.get('/api/events/notifications/count'),
    enabled: !!user,
    refetchInterval: 10000,
  });

  const notifList: any[] = Array.isArray(notificationsData?.data?.notifications)
    ? notificationsData.data.notifications
    : [];

  const unreadCount = unreadCountData?.data?.unreadCount ?? notifList.filter((n: any) => !n.read).length;

  const customerNav: NavItem[] = [
    { to: '/customer/dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { to: '/customer/send', label: 'Send Money', icon: <ArrowRightLeft className="w-4 h-4" /> },
    { to: '/customer/accounts', label: 'Accounts & Ledger', icon: <Wallet className="w-4 h-4" /> },
    { to: '/customer/beneficiaries', label: 'Beneficiaries', icon: <Users className="w-4 h-4" /> },
    { to: '/customer/transfers', label: 'Transfers Timeline', icon: <History className="w-4 h-4" /> },
    { to: '/customer/notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" /> },
    { to: '/customer/security', label: 'Security & Profile', icon: <Shield className="w-4 h-4" /> },
  ];

  const staffNav: NavItem[] = [
    { to: '/staff/dashboard', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { to: '/staff/transfers', label: 'Transactions & Retry', icon: <ArrowRightLeft className="w-4 h-4" /> },
    { to: '/staff/kyc', label: 'Customers & KYC', icon: <UserCog className="w-4 h-4" /> },
    { to: '/staff/ledger', label: 'Ledger Explorer', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/staff/reconciliation', label: 'Reconciliation', icon: <FileCheck2 className="w-4 h-4" /> },
    { to: '/staff/bank-sim', label: 'Simulated Bank', icon: <Server className="w-4 h-4" /> },
    { to: '/staff/settings', label: 'Limits & Settings', icon: <Sliders className="w-4 h-4" /> },
    { to: '/staff/audit', label: 'Audit Log', icon: <ScrollText className="w-4 h-4" /> },
    { to: '/staff/demo-lab', label: 'Demo Lab', icon: <Cpu className="w-4 h-4" />, accent: true },
  ];

  const navItems = portalType === 'staff' ? staffNav : customerNav;

  const demoPersonas = [
    { name: 'Rahul Verma', email: 'rahul@bank.test', role: 'CUSTOMER', desc: 'Verified customer (2 accounts)' },
    { name: 'Priya Patel', email: 'priya@bank.test', role: 'CUSTOMER', desc: 'Verified customer (Target account)' },
    { name: 'New User Gupta', email: 'newuser@bank.test', role: 'CUSTOMER', desc: 'KYC Pending user' },
    { name: 'Teller Singh', email: 'teller@bank.test', role: 'TELLER', desc: 'Operations & KYC verifier' },
    { name: 'Admin One (Maker)', email: 'admin1@bank.test', role: 'ADMIN', desc: 'Maker • Proposes exceptions' },
    { name: 'Admin Two (Checker)', email: 'admin2@bank.test', role: 'ADMIN', desc: 'Checker • Approves exceptions' },
    { name: 'Auditor Sharma', email: 'auditor@bank.test', role: 'AUDITOR', desc: 'Strictly Read-Only' },
  ];

  const handlePersonaSwitch = async (email: string, role: string) => {
    setShowSwitchMenu(false);
    await switchUser(email);
    if (['ADMIN', 'TELLER', 'AUDITOR'].includes(role)) {
      navigate('/staff/dashboard');
    } else {
      navigate('/customer/dashboard');
    }
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <Link to={portalType === 'staff' ? '/staff/dashboard' : '/customer/dashboard'} className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-emerald-500 flex items-center justify-center text-white shadow-md">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <span className="font-bold text-slate-900 dark:text-slate-100 tracking-tight text-base block leading-none">
              Secuuure<span className="text-indigo-600 dark:text-indigo-400">Core</span>
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
              {portalType === 'staff' ? 'Staff Console' : 'NetBanking'}
            </span>
          </div>
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Portal Navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const active = location.pathname === item.to || (item.to !== '/customer/dashboard' && item.to !== '/staff/dashboard' && location.pathname.startsWith(item.to));
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                item.accent
                  ? active
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                    : 'bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-950/50'
                  : active
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
        {user?.role === 'AUDITOR' && (
          <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 font-semibold text-center">
            AUDITOR • Read-Only Access
          </div>
        )}
        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
          <span>Environment</span>
          <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            SIMULATED BANK
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[80vw] bg-white dark:bg-slate-900 h-full shadow-2xl z-10">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Global Top Bar */}
        <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800">
              SIMULATION
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Live SSE Indicator */}
            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                isConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/60'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60'
              }`}
              title={isConnected ? 'Real-time SSE active' : 'SSE disconnected'}
            >
              {isConnected ? (
                <>
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                  </span>
                  <span className="font-mono">Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3 h-3 text-rose-500" />
                  <span className="font-mono">Offline</span>
                </>
              )}
            </div>

            {/* User / Persona Switcher */}
            <div className="relative">
              <button
                onClick={() => setShowSwitchMenu(!showSwitchMenu)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                <UserCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline font-semibold max-w-[110px] truncate">{user?.name}</span>
                <Badge variant={user?.role || 'neutral'}>{user?.role}</Badge>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {showSwitchMenu && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-2 z-50">
                  <div className="px-3 py-1.5 text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                    Switch Role / Account
                  </div>
                  {demoPersonas.map((p) => (
                    <button
                      key={p.email}
                      onClick={() => handlePersonaSwitch(p.email, p.role)}
                      className={`w-full text-left px-3 py-2 text-xs flex flex-col hover:bg-slate-50 dark:hover:bg-slate-800 transition ${
                        user?.email === p.email ? 'bg-indigo-50/50 dark:bg-indigo-950/30' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</span>
                        <Badge variant={p.role}>{p.role}</Badge>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{p.desc}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                aria-label="Notifications"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 relative"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-2 z-50">
                  <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">Notifications</span>
                    <Link
                      to={portalType === 'customer' ? '/customer/notifications' : '/staff/transfers'}
                      onClick={() => setShowNotifications(false)}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold"
                    >
                      View all
                    </Link>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifList.length ? (
                      notifList.map((n: any) => (
                        <div key={n.id} className="p-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">{n.subject}</p>
                          <p className="text-slate-500 text-[11px] mt-0.5">{n.body}</p>
                          <span className="text-[10px] text-slate-400 mt-1 block font-mono">
                            {new Date(n.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="p-4 text-center text-xs text-slate-400">No recent notifications</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <button
              onClick={toggleDarkMode}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Toggle Light / Dark theme"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Logout */}
            <button
              onClick={logout}
              aria-label="Sign out"
              className="p-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-20 lg:pb-8">
          {children}
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile Quick Navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 flex items-center justify-around py-1.5 px-2"
        >
          {navItems.slice(0, 4).map((item) => {
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-semibold ${
                  active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.icon}
                <span className="truncate max-w-[68px]">{item.label.split(' ')[0]}</span>
              </Link>
            );
          })}
          <button
            onClick={() => setMobileOpen(true)}
            className="flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-semibold text-slate-500 dark:text-slate-400"
          >
            <Menu className="w-4 h-4" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
};
