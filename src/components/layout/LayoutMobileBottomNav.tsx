import React from 'react';
import { NavLink } from 'react-router-dom';
import { Compass, Layers, LayoutDashboard, Menu, Sparkles } from 'lucide-react';

export interface LayoutMobileBottomNavProps {
  bottomNavRef: React.RefObject<HTMLElement | null>;
  mobileMenuTriggerRef: React.RefObject<HTMLButtonElement | null>;
  isSidebarOpen: boolean;
  pathname: string;
  crowdfundingOverdueCount: number;
  onCloseSidebar: () => void;
  onToggleSidebar: () => void;
}

export function LayoutMobileBottomNav({
  bottomNavRef,
  mobileMenuTriggerRef,
  isSidebarOpen,
  pathname,
  crowdfundingOverdueCount,
  onCloseSidebar,
  onToggleSidebar,
}: LayoutMobileBottomNavProps) {
  return (
    <nav
      ref={bottomNavRef}
      className="fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/90 grid grid-cols-5 items-center md:hidden"
      aria-label="Navigation principale mobile"
    >
      <NavLink
        to="/"
        end
        onClick={onCloseSidebar}
        className={({ isActive }) =>
          `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
          }`
        }
      >
        <LayoutDashboard className="w-5 h-5" />
        <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Synthèse</span>
      </NavLink>

      <NavLink
        to="/actions-globales"
        onClick={onCloseSidebar}
        className={({ isActive }) =>
          `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
          }`
        }
      >
        <Layers className="w-5 h-5" />
        <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Actions</span>
      </NavLink>

      <NavLink
        to="/ai-analysis?focus=versement"
        onClick={onCloseSidebar}
        className={({ isActive }) =>
          `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
          }`
        }
      >
        <Sparkles className="w-5 h-5" />
        <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Versement</span>
      </NavLink>

      <NavLink
        to="/trajectoire"
        onClick={onCloseSidebar}
        className={({ isActive }) =>
          `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
            isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
          }`
        }
      >
        <Compass className="w-5 h-5" />
        <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Retraite</span>
      </NavLink>

      <button
        ref={mobileMenuTriggerRef}
        type="button"
        onClick={onToggleSidebar}
        aria-expanded={isSidebarOpen}
        aria-controls="navigation-sidebar"
        className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
          isSidebarOpen ||
          (pathname !== '/' &&
            pathname !== '/actions-globales' &&
            pathname !== '/ai-analysis' &&
            pathname !== '/trajectoire')
            ? 'text-emerald-400'
            : 'text-zinc-400 hover:text-zinc-200'
        }`}
      >
        <Menu className="w-5 h-5" />
        <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Menu</span>
        {crowdfundingOverdueCount > 0 && (
          <span className="absolute top-1 right-3 text-[9px] font-mono font-bold text-rose-400">
            {crowdfundingOverdueCount}
          </span>
        )}
      </button>
    </nav>
  );
}
