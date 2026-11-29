import React, { useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  FileText,
  Home,
  LayoutGrid,
  MessageSquareText,
  Mic,
  Package,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { NavSection } from '../types';

export interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'voice', label: 'Voice Assistant', shortLabel: 'Voice', icon: Mic },
  { id: 'sales', label: 'Sales', shortLabel: 'Sales', icon: ShoppingBag },
  { id: 'bills', label: 'Bills', shortLabel: 'Bills', icon: FileText },
  { id: 'udhaar', label: 'Udhaar', shortLabel: 'Udhaar', icon: BookOpenCheck },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Stock', icon: Package },
  { id: 'purchases', label: 'Purchases', shortLabel: 'Buy', icon: Truck },
  { id: 'expenses', label: 'Expenses', shortLabel: 'Expenses', icon: Wallet },
  { id: 'reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart3 },
  { id: 'ask', label: 'Ask My Shop', shortLabel: 'Ask Shop', icon: MessageSquareText },
];

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  shopName: string;
  toastMessage: string | null;
  onDismissToast: () => void;
  onRequestResetDemo: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  onNavigate,
  shopName,
  toastMessage,
  onDismissToast,
  onRequestResetDemo,
  children,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const currentItem = NAV_ITEMS.find((i) => i.id === activeSection) || NAV_ITEMS[0];

  const handleMobileNav = (section: NavSection) => {
    setMoreOpen(false);
    onNavigate(section);
  };

  const secondarySections: NavSection[] = ['sales', 'bills', 'purchases', 'expenses', 'reports', 'ask'];
  const isMoreActive = secondarySections.includes(activeSection);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30 no-print">
        <div className="px-5 py-5 border-b border-slate-200">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded-lg"
          >
            <div className="text-xl font-extrabold tracking-tight text-blue-950 whitespace-nowrap">
              DukaanSaathi AI
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Speak Once. Update Everything.</p>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <div className="text-xs text-slate-500 px-1 truncate">{shopName}</div>
          <button
            type="button"
            onClick={onRequestResetDemo}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Compact Sticky Top Bar (<= 56px on mobile) */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="lg:hidden text-base font-extrabold tracking-tight text-blue-950 whitespace-nowrap shrink-0"
            >
              DukaanSaathi
            </button>
            <span className="lg:hidden text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {currentItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection !== 'voice' && (
              <button
                type="button"
                onClick={() => onNavigate('voice')}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Mic className="w-4 h-4" />
                <span>Speak Entry</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRequestResetDemo}
              title="Reset Demo Data"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
              aria-label="Reset Demo Data"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Global Toast Feedback */}
        {toastMessage && (
          <div className="px-4 sm:px-6 pt-3 no-print">
            <div
              role="status"
              className="max-w-6xl mx-auto bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm font-medium">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                <span>{toastMessage}</span>
              </div>
              <button
                type="button"
                onClick={onDismissToast}
                aria-label="Dismiss notification"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (<= 64px height) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {[
            { id: 'home' as NavSection, label: 'Home', icon: Home },
            { id: 'voice' as NavSection, label: 'Voice', icon: Mic },
            { id: 'udhaar' as NavSection, label: 'Udhaar', icon: BookOpenCheck },
            { id: 'inventory' as NavSection, label: 'Stock', icon: Package },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleMobileNav(tab.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-blue-900 font-semibold' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-blue-900' : 'text-slate-500'}`} />
                <span className="text-[11px] leading-none">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
              isMoreActive || moreOpen
                ? 'text-blue-900 font-semibold'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[11px] leading-none">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Sheet for all 10 sections */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end no-print"
          role="dialog"
          aria-modal="true"
          aria-label="All shop sections"
        >
          <div className="w-full bg-white rounded-t-3xl border-t border-slate-200 p-5 pb-8 max-h-[82vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">All Shop Sections</h2>
                <p className="text-xs text-slate-500">{shopName}</p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleMobileNav(item.id)}
                    className={`min-h-[52px] flex items-center gap-3 px-3.5 py-3 rounded-2xl border text-left transition-colors ${
                      active
                        ? 'bg-blue-900 border-blue-900 text-white font-semibold'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-white' : 'text-blue-900'}`} />
                    <span className="text-sm truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onRequestResetDemo();
                }}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reset Demo Data</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export { Receipt };
