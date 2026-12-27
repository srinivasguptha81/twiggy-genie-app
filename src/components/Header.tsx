import { ShoppingBag } from "lucide-react";
import type { ActiveTab } from "../types.ts";

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  cartCount: number;
  onOpenCart: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: "genie", label: "Genie" },
  { id: "restaurants", label: "Restaurants" },
  { id: "orders", label: "Orders" },
  { id: "mcp", label: "MCP & Evals" },
  { id: "profile", label: "Profile" },
];

export function Header({ activeTab, onSelectTab, cartCount, onOpenCart }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-16 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-[#E6E3DD]">
      <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab("genie")}
          className="font-display text-xl font-bold tracking-tight text-[#171614] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D94826]"
        >
          Twiggy Genie
        </button>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D94826] ${
                  active ? "text-[#171614]" : "text-[#5D5852] hover:text-[#171614]"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#D94826]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <button
          type="button"
          onClick={onOpenCart}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D94826]"
        >
          <ShoppingBag className="w-4 h-4" aria-hidden="true" />
          <span>Cart{cartCount > 0 ? ` · ${cartCount}` : ""}</span>
        </button>
      </div>
    </header>
  );
}
