import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  UtensilsCrossed,
  QrCode,
  Store,
  HelpCircle,
  LifeBuoy,
  LogOut,
  Eye,
  ArrowRight,
  Sparkles,
  User,
  Shield,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { myMenuQuery, isDemoMode, setDemoMode } from "@/lib/restaurant";
import { APP_NAME } from "@/lib/config";
import { AnimatedQR } from "./AnimatedQR";
import { cn } from "@/lib/utils";
import { useOrdersSync } from "@/lib/orders-sync";

const DASHBOARD_LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/orders", label: "Orders" },
  { to: "/my-menu", label: "My Menu" },
  { to: "/qr", label: "QR Studio" },
  { to: "/profile", label: "My Profile" },
  { to: "/support", label: "Support" },
] as const;

const ticker = [
  "Scan the QR",
  "See the menu",
  "Update prices anytime",
  "Mark sold out in 1 tap",
  "Instant live updates",
  "Zero reprinting",
  "Made for India",
];

let lastAppShellNavPill: { left: number; width: number; show: boolean; to: string } | null = null;

export function AppShell({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const [blob, setBlob] = useState<{ left: number; width: number; show: boolean }>(() => {
    if (lastAppShellNavPill) {
      return { left: lastAppShellNavPill.left, width: lastAppShellNavPill.width, show: lastAppShellNavPill.show };
    }
    return { left: 0, width: 0, show: false };
  });
  const [isAnimated, setIsAnimated] = useState(false);
  const [hot, setHot] = useState<string | null>(() => lastAppShellNavPill?.to ?? null);

  const { data } = useQuery(myMenuQuery);
  const slug = data?.restaurant?.slug;
  const liveMenuUrl = slug ? `/menu/${slug}` : "/menu";

  const { pendingCount } = useOrdersSync();

  const isDemo = isDemoMode() && typeof window !== "undefined" && !localStorage.getItem("scanora_token");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const u = JSON.parse(localStorage.getItem("scanora_user") || "{}");
        setIsSuperAdmin(u?.role === "SUPER_ADMIN" || u?.email === "scanoraofficial@gmail.com");
      } catch {
        setIsSuperAdmin(false);
      }
    }
  }, []);

  const links = DASHBOARD_LINKS;

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const syncToActive = (enableTransition = false) => {
    if (!navRef.current) return;
    const activeEl = navRef.current.querySelector<HTMLElement>("[data-status=active]");
    if (activeEl) {
      const n = navRef.current.getBoundingClientRect();
      const r = activeEl.getBoundingClientRect();
      const nextLeft = r.left - n.left;
      const nextWidth = r.width;
      const to = activeEl.getAttribute("href") || "";
      lastAppShellNavPill = { left: nextLeft, width: nextWidth, show: true, to };
      setBlob({ left: nextLeft, width: nextWidth, show: true });
      setHot(to);
    } else {
      setBlob((b) => ({ ...b, show: false }));
      setHot(null);
    }
    if (enableTransition) {
      setIsAnimated(true);
    }
  };

  useEffect(() => {
    // Snap immediately without sliding across from (0,0)
    syncToActive(false);
    const t = setTimeout(() => setIsAnimated(true), 100);
    return () => clearTimeout(t);
  }, [pathname]);

  const moveTo = (el: HTMLElement | null) => {
    if (!el || !navRef.current) return setBlob((b) => ({ ...b, show: false }));
    setIsAnimated(true);
    const n = navRef.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const nextLeft = r.left - n.left;
    const nextWidth = r.width;
    const to = el.getAttribute("href") || "";
    lastAppShellNavPill = { left: nextLeft, width: nextWidth, show: true, to };
    setBlob({ left: nextLeft, width: nextWidth, show: true });
    setHot(to);
  };

  const resetBlob = () => {
    syncToActive(true);
  };

  async function signOut() {
    setDemoMode(false);
    if (typeof window !== "undefined") {
      localStorage.removeItem("scanora_token");
      localStorage.removeItem("scanora_user");
      localStorage.removeItem("scanora_demo_mode");
      localStorage.removeItem("scanora_demo_menu");
      localStorage.removeItem("scanora_cached_full_menu");
      localStorage.removeItem("scanora_cached_full_menu_ts");
      sessionStorage.removeItem("scanora_admin_auth");
      document.cookie = "scanora_token=; path=/; max-age=0";
    }
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut().catch(() => {});
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-background text-foreground pt-16 sm:pt-[70px] overflow-x-clip">
      {/* Top Header — Identical to Home (SiteHeader, Fixed & Frosted) */}
      <header
        className="fixed top-0 left-0 right-0 z-50 w-full border-b border-border/70 bg-background/95 backdrop-blur-md shadow-xs"
        style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 50 }}
      >
        <div className="px-3 sm:px-6 py-2.5 sm:py-3">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 sm:gap-3">
            {/* Logo */}
            <Link
              to="/"
              className="group flex items-center gap-2 rounded-2xl px-2 py-1.5 transition-all shrink-0"
            >
              <span className="relative size-9 overflow-hidden rounded-xl transition-transform duration-500 group-hover:scale-110">
                <AnimatedQR className="!rounded-xl !p-1 !shadow-none" />
              </span>
              <span className="font-display text-xl font-semibold">{APP_NAME}</span>
            </Link>

            {/* Pill Navigation (Responsive, No Word-Wrapping, Clean Fluid Pill) */}
            <nav
              ref={navRef}
              onMouseLeave={resetBlob}
              className="relative hidden items-center rounded-full bg-foreground p-1 sm:p-1.5 shadow-lift lg:flex shrink-0"
            >
              <span
                aria-hidden
                className={cn(
                  "absolute top-1 bottom-1 sm:top-1.5 sm:bottom-1.5 rounded-full bg-accent pointer-events-none",
                  isAnimated
                    ? "transition-all duration-300 ease-[cubic-bezier(0.25,1,0.5,1)]"
                    : "transition-none"
                )}
                style={{ left: blob.left, width: blob.width, opacity: blob.show ? 1 : 0 }}
              />
              {links.map((l) => {
                const isActive = pathname === l.to || pathname.startsWith(`${l.to}/`);
                return (
                  <Link
                    key={l.to}
                    to={l.to}
                    data-status={isActive ? "active" : undefined}
                    onMouseEnter={(e) => moveTo(e.currentTarget)}
                    onClick={(e) => moveTo(e.currentTarget)}
                    className={cn(
                      "relative z-10 flex items-center gap-1 xl:gap-1.5 rounded-full px-2.5 py-1.5 text-xs xl:px-4 xl:py-2 xl:text-sm font-bold whitespace-nowrap shrink-0 transition-colors duration-200 select-none",
                      hot === l.to && blob.show
                        ? "text-accent-foreground font-extrabold"
                        : isActive
                        ? "text-accent font-extrabold"
                        : "text-background/70 hover:text-background"
                    )}
                  >
                    <span>{l.label}</span>
                    {l.to === "/orders" && pendingCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-black leading-none shadow-xs animate-pulse">
                        {pendingCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            {/* Right Action Buttons */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {isSuperAdmin && (
                <Link
                  to="/admin"
                  className="hidden xl:inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 text-xs font-bold text-amber-600 dark:text-amber-400 shadow-xs transition-all hover:bg-amber-500/25 whitespace-nowrap shrink-0"
                >
                  <Shield className="size-3.5" />
                  <span className="hidden xs:inline">Admin</span> Console
                </Link>
              )}
              {slug && (
                <a
                  href={liveMenuUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden items-center gap-1.5 text-xs font-bold text-foreground hover:text-primary transition-colors sm:flex px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-full border border-border/80 bg-background/80 hover:bg-secondary whitespace-nowrap shrink-0"
                >
                  <Eye className="size-3.5 text-primary" />
                  <span className="hidden xl:inline">Live menu</span>
                </a>
              )}

              <Link
                to="/qr"
                className="group relative flex items-center gap-1.5 sm:gap-2 overflow-hidden rounded-full border-2 border-foreground bg-background py-1 sm:py-1.5 pl-1 sm:pl-1.5 pr-2.5 sm:pr-3.5 text-xs sm:text-sm font-bold shadow-[2px_2px_0_var(--foreground)] transition-all hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none whitespace-nowrap shrink-0"
              >
                <span className="relative flex size-6 sm:size-7 items-center justify-center overflow-hidden rounded-full bg-primary text-primary-foreground">
                  <QrCode className="size-3.5 sm:size-4" />
                  <span className="bg-scanline animate-scan absolute inset-x-0 h-0.5 opacity-0 group-hover:opacity-100" />
                </span>
                <span>Get QR</span>
              </Link>

              <Link
                to="/profile"
                title="My Profile"
                className="hidden sm:flex size-9 items-center justify-center rounded-full border border-foreground/20 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors shrink-0"
              >
                <User className="size-4" />
              </Link>

              <button
                onClick={signOut}
                title="Sign out"
                className="hidden sm:flex size-9 items-center justify-center rounded-full border border-foreground/20 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="size-4" />
              </button>

              {/* Mobile menu toggle */}
              <button
                aria-label="Menu"
                onClick={() => setOpen(!open)}
                className="flex size-9 sm:size-10 flex-col items-center justify-center gap-1.5 rounded-full bg-foreground lg:hidden cursor-pointer shrink-0"
              >
                <span
                  className={cn(
                    "h-0.5 w-4 rounded bg-background transition-all",
                    open && "translate-y-1 rotate-45"
                  )}
                />
                <span
                  className={cn(
                    "h-0.5 w-4 rounded bg-background transition-all",
                    open && "-translate-y-1 -rotate-45"
                  )}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Dropdown (Identical to SiteHeader) */}
        {open && (
          <nav className="animate-nav-drop mx-3 mt-2 overflow-hidden rounded-3xl bg-foreground p-3 text-background shadow-lift lg:hidden">
            {/* Admin Console link — only in mobile menu for super admins */}
            {isSuperAdmin && (
              <Link
                to="/admin"
                onClick={() => setOpen(false)}
                className="animate-rise flex items-center justify-between border-b border-background/10 px-3 py-4 font-display text-2xl text-amber-400 font-bold"
              >
                <span className="flex items-center gap-2">
                  <Shield className="size-5 text-amber-400" /> Admin Console
                </span>
                <ArrowRight className="size-5 opacity-60" />
              </Link>
            )}
            {links.map((l, i) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                style={{ animationDelay: `${i * 70}ms` }}
                className="animate-rise flex items-center justify-between border-b border-background/10 px-3 py-4 font-display text-2xl last:border-0 data-[status=active]:text-accent"
              >
                <span className="flex items-center gap-2">
                  <span>{l.label}</span>
                  {l.to === "/orders" && pendingCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-primary text-primary-foreground text-xs font-black leading-none shadow-xs animate-pulse">
                      {pendingCount}
                    </span>
                  )}
                </span>
                <ArrowRight className="size-5 opacity-60" />
              </Link>
            ))}
            {slug && (
              <a
                href={liveMenuUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpen(false)}
                className="animate-rise flex items-center justify-between border-b border-background/10 px-3 py-4 font-display text-2xl text-accent"
              >
                <span className="flex items-center gap-2">
                  <Eye className="size-5" /> Live menu
                </span>
                <ArrowRight className="size-5 opacity-60" />
              </a>
            )}
            <button
              onClick={() => {
                setOpen(false);
                signOut();
              }}
              className="flex w-full items-center justify-between px-3 py-4 font-display text-2xl text-destructive hover:opacity-80"
            >
              <span>Sign out</span>
              <LogOut className="size-5" />
            </button>
          </nav>
        )}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full min-w-0 overflow-x-clip">
        <div className="mx-auto w-full max-w-7xl px-3 sm:px-4 py-5 sm:py-6 md:px-6 md:py-8 min-w-0">
          {/* Page Top Bar if title or actions provided */}
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
          <div className="animate-rise">{children}</div>
        </div>
      </main>

      {/* App Footer */}
      <footer className="border-t border-border/80 bg-muted/40 py-6 text-center text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 sm:flex-row md:px-6">
          <p>© {new Date().getFullYear()} {APP_NAME}. Smart digital QR menus for restaurants & cafes.</p>
          <div className="flex items-center gap-4">
            <Link to="/how-to-use" className="hover:text-foreground transition-colors">
              How it works
            </Link>
            <Link to="/support" className="hover:text-foreground transition-colors">
              Support
            </Link>
            <Link to="/shop" className="hover:text-foreground transition-colors">
              Shop
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
