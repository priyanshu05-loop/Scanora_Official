import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  ExternalLink,
  Upload,
  UtensilsCrossed,
  QrCode,
  Copy,
  Store,
  Sparkles,
  CheckCircle2,
  TrendingUp,
  Eye,
  Share2,
  Smartphone,
  Calendar,
  Clock,
  ArrowRight,
  ShieldCheck,
  ShieldAlert,
  Mail,
  Users,
  Save,
  CookingPot,
  XCircle,
  AlertCircle,
  BarChart3,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { myMenuQuery, uploadImage, updateRestaurantHelper } from "@/lib/restaurant";
import { slugify, formatPrice } from "@/lib/config";
import { cn } from "@/lib/utils";

interface OrderStatsData {
  activeOrdersCount: number;
  todayOrdersCount: number;
  todaySales: number;
  pendingCount: number;
  preparingCount: number;
  servedCount: number;
  completedCount: number;
  cancelledCount: number;
  cancelledTodayCount: number;
  tablesActiveCount: number;
  dailyBreakdown: Array<{
    day: string;
    date: string;
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    revenue: number;
  }>;
  recentCancelled: Array<{
    id: string;
    orderNumber: string;
    tableNumber: string;
    customerName: string | null;
    customerPhone: string | null;
    grandTotal: number;
    cancelReason: string;
    createdAt: string;
  }>;
}

async function fetchOrderStats(): Promise<OrderStatsData | null> {
  if (typeof window === "undefined") return null;
  const token = localStorage.getItem("scanora_token");
  try {
    const res = await fetch("/api/restaurant/orders/stats", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.success ? data.stats : null;
  } catch {
    return null;
  }
}

function DashboardSkeleton() {
  return (
    <AppShell title="Dashboard & Analytics">
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl border border-border/70 bg-card p-4 space-y-3">
              <div className="flex justify-between">
                <div className="h-3 w-20 rounded bg-muted animate-pulse" />
                <div className="size-6 rounded-lg bg-muted animate-pulse" />
              </div>
              <div className="h-7 w-24 rounded-lg bg-muted animate-pulse" />
              <div className="h-3 w-32 rounded bg-muted/60 animate-pulse" />
            </div>
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="h-96 rounded-2xl border border-border/70 bg-card p-6 space-y-4">
            <div className="h-5 w-48 rounded bg-muted animate-pulse" />
            <div className="h-44 rounded-xl bg-muted/50 animate-pulse" />
            <div className="h-32 rounded-xl bg-muted/30 animate-pulse" />
          </div>
          <div className="h-96 rounded-2xl border border-border/70 bg-card p-6 space-y-4">
            <div className="h-5 w-40 rounded bg-muted animate-pulse" />
            <div className="h-24 rounded-xl bg-muted/50 animate-pulse" />
            <div className="h-24 rounded-xl bg-muted/50 animate-pulse" />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Dashboard & Analytics — Scanora" },
      { name: "description", content: "Track diner visits, QR scans, and manage your restaurant menu." },
      { property: "og:title", content: "Dashboard & Analytics — Scanora" },
    ],
  }),
  pendingComponent: DashboardSkeleton,
  component: Dashboard,
});

function Dashboard() {
  const { data, isLoading, isError, error } = useQuery(myMenuQuery);
  const qc = useQueryClient();
  const r = data?.restaurant;

  const anyErr = error as any;
  const isDeleted =
    anyErr?.code === "ACCOUNT_DELETED" ||
    anyErr?.isDeleted === true;
  const isBanned =
    anyErr?.code === "ACCOUNT_BANNED" ||
    anyErr?.isBanned === true;

  const { data: orderStats } = useQuery({
    queryKey: ["restaurant-order-stats"],
    queryFn: fetchOrderStats,
    refetchInterval: 10000,
  });

  const analytics = data?.analytics ?? {
    totalScans: 0,
    scansToday: 0,
    tableScans: 0,
    directVisits: 0,
    scansThisWeek: 0,
    weeklyScans: [
      { day: "Mon", date: "mon", scans: 0, height: "8%" },
      { day: "Tue", date: "tue", scans: 0, height: "8%" },
      { day: "Wed", date: "wed", scans: 0, height: "8%" },
      { day: "Thu", date: "thu", scans: 0, height: "8%" },
      { day: "Fri", date: "fri", scans: 0, height: "8%" },
      { day: "Sat", date: "sat", scans: 0, height: "8%" },
      { day: "Sun", date: "sun", scans: 0, height: "8%" },
    ],
  };

  const [form, setForm] = useState({
    name: "",
    slug: "",
    address: "",
    phone: "",
    whatsapp: "",
    hours: "",
  });
  const [logo, setLogo] = useState<string | null>(null);
  const [logoSummary, setLogoSummary] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isSuperAdmin = typeof window !== "undefined" && (() => {
    try {
      const u = JSON.parse(localStorage.getItem("scanora_user") || "{}");
      return u?.role === "SUPER_ADMIN" || u?.email === "scanoraofficial@gmail.com";
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    if (r) {
      setForm({
        name: r.name || "",
        slug: r.slug || "",
        address: r.address ?? "",
        phone: r.phone ?? "",
        whatsapp: r.whatsapp ?? "",
        hours: r.hours ?? "",
      });
      setLogo(r.logo_url || null);
    }
  }, [r]);

  if (isError && isDeleted) {
    return (
      <AppShell title="Account Notice — Scanora Official">
        <div className="space-y-6">
          <div className="rounded-3xl border border-destructive/25 bg-card p-8 sm:p-12 text-center space-y-4 shadow-lift">
            <div className="size-16 rounded-2xl bg-destructive/10 text-destructive border border-destructive/20 flex items-center justify-center mx-auto shadow-soft">
              <ShieldAlert className="size-8" />
            </div>
            <div className="max-w-lg mx-auto space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-destructive/10 text-destructive">
                Scanora Official Notice
              </div>
              <h2 className="text-2xl font-bold font-display text-foreground">
                Your Account Has Been Deleted
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Scanora Official: Your account and restaurant profile have been removed by platform administration.
                If you believe this was an error, please reach out to Scanora Official Support.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
              <Button asChild variant="destructive" className="gap-2 rounded-xl">
                <a href="mailto:scanoraofficial@gmail.com">
                  <Mail className="size-4" />
                  Contact Support
                </a>
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  localStorage.clear();
                  window.location.href = "/auth";
                }}
                className="gap-2 rounded-xl"
              >
                Go to Login
              </Button>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (isError && isBanned) {
    return (
      <AppShell title="Account Notice — Scanora Official">
        <div className="space-y-6">
          <div className="rounded-3xl border border-amber-500/25 bg-card p-8 sm:p-12 text-center space-y-4 shadow-lift">
            <div className="size-16 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center justify-center mx-auto shadow-soft">
              <ShieldAlert className="size-8" />
            </div>
            <div className="max-w-lg mx-auto space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                Account Suspended
              </div>
              <h2 className="text-2xl font-bold font-display text-foreground">
                Account Suspended
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Your account has been suspended by Scanora Administration.
              </p>
              {anyErr?.banReason && (
                <div className="rounded-xl border border-amber-500/30 bg-muted/40 p-3 text-xs text-foreground/90 font-mono text-left max-w-md mx-auto">
                  <span className="font-semibold block text-amber-600 dark:text-amber-400 mb-0.5">Reason:</span>
                  {anyErr.banReason}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
              <Button asChild className="gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white">
                <a href="mailto:scanoraofficial@gmail.com">
                  <Mail className="size-4" />
                  Appeal Suspension
                </a>
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  localStorage.clear();
                  window.location.href = "/auth";
                }}
                className="gap-2 rounded-xl"
              >
                Sign Out
              </Button>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (isLoading && !data && !isError) {
    return <DashboardSkeleton />;
  }

  if (!r) {
    return (
      <AppShell title={isSuperAdmin ? "Executive Command Center" : "Dashboard & Analytics"}>
        <div className="space-y-6">
          <div className="rounded-3xl border border-primary/30 bg-primary/5 p-8 sm:p-12 text-center space-y-4 shadow-lift">
            <div className="size-16 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center mx-auto shadow-soft">
              <ShieldCheck className="size-8" />
            </div>
            <div className="max-w-lg mx-auto space-y-2">
              <h2 className="text-2xl font-bold font-display text-foreground">
                {isSuperAdmin ? "Platform Super Administrator" : "No Restaurant Profile Found"}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {isSuperAdmin
                  ? "You are logged in with Platform Super Administrator privileges. Control all restaurant accounts, subscriber billing, user support tickets, and feedbacks in the Executive Console."
                  : "We could not find an active restaurant menu for your account. Please visit the menu editor or contact support."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
              {isSuperAdmin ? (
                <Button asChild size="lg" className="gap-2 font-bold shadow-soft">
                  <Link to="/admin">
                    <ShieldCheck className="size-4" /> Go to Admin Console
                  </Link>
                </Button>
              ) : (
                <Button asChild size="lg" className="gap-2 font-bold shadow-soft">
                  <Link to="/my-menu">
                    <UtensilsCrossed className="size-4" /> Go to My Menu
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  const link = typeof window !== "undefined" ? `${window.location.origin}/menu/${r.slug}` : `/menu/${r.slug}`;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function onLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const res = await uploadImage(f, "logo");
      setLogo(res.url);
      setLogoSummary(res.summary);
      toast.success(`Logo compressed & updated! (${res.summary})`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const slug = slugify(form.slug);
    if (!form.name.trim() || slug.length < 3) {
      toast.error("Name and a menu link of at least 3 characters are required");
      return;
    }
    setSaving(true);
    try {
      await updateRestaurantHelper({
        name: form.name.trim(),
        slug,
        address: form.address || null,
        phone: form.phone || null,
        whatsapp: form.whatsapp || null,
        hours: form.hours || null,
        logoUrl: logo,
      });
      toast.success("Restaurant details updated successfully");
      qc.invalidateQueries({ queryKey: myMenuQuery.queryKey });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  // Completeness Metrics
  const items = data.items;
  const total = items.length;
  const named = items.filter((i) => i.name.trim().length > 0);
  const priced = items.filter((i) => i.price > 0);
  const photographed = items.filter((i) => Boolean(i.image_url));

  const ratio = (count: number) => (total === 0 ? 0 : count / total);
  const completenessScore =
    total === 0
      ? 0
      : Math.round(
          (ratio(named.length) * 0.3 + ratio(priced.length) * 0.4 + ratio(photographed.length) * 0.3) * 100
        );

  return (
    <AppShell
      title={`Namaste, ${r.name || "Restaurant"}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <Button size="sm" asChild className="text-xs font-bold gap-1.5 bg-amber-500 hover:bg-amber-600 text-white shadow-soft">
              <Link to="/admin">
                <ShieldCheck className="size-3.5" /> Admin Console
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild className="text-xs font-semibold gap-1.5">
            <a href={`/menu/${r.slug}`} target="_blank" rel="noreferrer">
              <Eye className="size-3.5 text-primary" /> View Live Menu
            </a>
          </Button>
          <Button size="sm" asChild className="text-xs font-semibold gap-1.5">
            <Link to="/qr">
              <QrCode className="size-3.5" /> Print QR
            </Link>
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Super Administrator Access Alert Banner */}
        {isSuperAdmin && (
          <div className="rounded-2xl border-2 border-primary/40 bg-gradient-to-r from-primary/10 via-amber-500/10 to-primary/5 p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-soft">
            <div className="flex items-start sm:items-center gap-3">
              <div className="size-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold shadow-xs shrink-0">
                <ShieldCheck className="size-5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-sm text-foreground">
                    Super Administrator Console Available
                  </h3>
                  <span className="rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 text-[10px] font-extrabold uppercase">
                    Master Admin
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  You are authenticated with Platform Master Admin privileges. Manage all restaurants, owner accounts, customer feedbacks, and support tickets in the Executive Console.
                </p>
              </div>
            </div>
            <Button asChild size="sm" className="font-bold gap-1.5 shrink-0 shadow-soft bg-primary text-primary-foreground">
              <Link to="/admin">
                <ShieldCheck className="size-3.5" /> Open Executive Console
              </Link>
            </Button>
          </div>
        )}
        {/* Clean, Simple Metrics Grid (Visitors & QR Scans) */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4">
          {/* Card 1: Total QR Scans */}
          <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-xs transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Total QR Scans
              </span>
              <span className="rounded-lg bg-primary/10 p-1.5 text-primary">
                <QrCode className="size-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-foreground">
              {analytics.totalScans.toLocaleString()}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11px] text-veg font-semibold truncate">
              {analytics.scansThisWeek > 0 ? (
                <>
                  <TrendingUp className="size-3" /> +{analytics.scansThisWeek} scans this week
                </>
              ) : (
                <span className="text-muted-foreground font-normal">No scans recorded yet</span>
              )}
            </p>
          </div>

          {/* Card 2: Diners Visited Today */}
          <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-xs transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Diners Today
              </span>
              <span className="rounded-lg bg-accent/20 p-1.5 text-accent-foreground">
                <Users className="size-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-foreground">
              {analytics.scansToday.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground truncate">
              {analytics.scansToday > 0 ? `${analytics.scansToday} live menu visits today` : "Live menu views today"}
            </p>
          </div>

          {/* Card 3: Online & WhatsApp Shares */}
          <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-xs transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Direct Visits
              </span>
              <span className="rounded-lg bg-secondary p-1.5 text-foreground">
                <Share2 className="size-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-foreground">
              {analytics.directVisits.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground truncate">
              {analytics.directVisits > 0 ? `${analytics.directVisits} direct link visits` : "WhatsApp & Google shares"}
            </p>
          </div>

          {/* Card 4: Total Dishes & Quality */}
          <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-xs transition-colors hover:border-primary/40">
            <div className="flex items-center justify-between">
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Menu Quality
              </span>
              <span className="rounded-lg bg-veg/10 p-1.5 text-veg">
                <ShieldCheck className="size-4" />
              </span>
            </div>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-foreground">
              {completenessScore}%
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground truncate">
              {total} Dishes Live
            </p>
          </div>
        </div>

        {/* ============================================================= */}
        {/* INTERACTIVE GO-LIVE READINESS & OWNER QUICK HELP              */}
        {/* ============================================================= */}
        {(() => {
          const checks = [
            {
              label: "Add dishes & categories",
              done: total > 0,
              hint: total > 0 ? `${total} dishes published` : "Scan a paper menu with AI or use 1-Click Starter Packs",
              to: "/my-menu" as const,
              cta: total > 0 ? "Edit Menu" : "Setup Menu",
            },
            {
              label: "WhatsApp / Call order contact",
              done: Boolean((r.whatsapp && r.whatsapp.trim()) || (r.phone && r.phone.trim())),
              hint: r.whatsapp || r.phone ? "Diners can message & call" : "Add restaurant WhatsApp or phone below",
              to: "/profile" as const,
              cta: "Update Contact",
            },
            {
              label: "Restaurant address & timings",
              done: Boolean(r.address && r.address.trim()),
              hint: r.address ? "Visible on Explore Directory & Google" : "Helps local diners discover you",
              to: "/profile" as const,
              cta: "Add Details",
            },
            {
              label: "Print & test Table QR codes",
              done: Boolean(r.slug && total > 0),
              hint: `/menu/${r.slug} is ready to scan`,
              to: "/qr" as const,
              cta: "Open QR Studio",
            },
          ];
          const doneCount = checks.filter((c) => c.done).length;
          return (
            <div className="rounded-3xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-border/60">
                <div>
                  <h2 className="font-serif font-bold text-base sm:text-lg text-foreground flex items-center gap-2">
                    <Sparkles className="size-4 text-primary" /> Restaurant Go-Live Checklist
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {doneCount === checks.length
                      ? "All essentials look great! Your digital menu is ready for diners."
                      : `${doneCount}/${checks.length} setup checks complete for smooth live service.`}
                  </p>
                </div>
                <Button variant="ghost" size="sm" asChild className="self-start sm:self-auto text-xs font-semibold gap-1">
                  <Link to="/support">
                    Need Help? Diagnostic Hub <ArrowRight className="size-3.5" />
                  </Link>
                </Button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {checks.map((item) => (
                  <div
                    key={item.label}
                    className={cn(
                      "flex flex-col justify-between rounded-2xl border p-3.5 transition-colors",
                      item.done
                        ? "border-veg/30 bg-veg/5"
                        : "border-amber-500/30 bg-amber-500/5"
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      {item.done ? (
                        <CheckCircle2 className="size-4 text-veg shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-foreground">{item.label}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{item.hint}</p>
                      </div>
                    </div>
                    <Link
                      to={item.to}
                      className="mt-3 inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                    >
                      {item.cta} <ArrowRight className="size-3" />
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* ============================================================= */}
        {/* DEDICATED ORDER ANALYTICS & INSIGHTS SECTION                  */}
        {/* ============================================================= */}
        <div className="space-y-6 rounded-3xl border border-border/80 bg-card p-5 sm:p-7 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 border-b border-border/60 pb-5">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
                  <CookingPot className="size-5" />
                </div>
                <div>
                  <h2 className="font-serif font-black text-lg sm:text-xl text-foreground">
                    Order Performance &amp; Cancellation Audit
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Real-time dine-in volume, order fulfillment rate, and cancellation logs.
                  </p>
                </div>
              </div>
            </div>

            <Button
              asChild
              className="rounded-xl font-bold text-xs gap-1.5 bg-orange-500 hover:bg-orange-600 text-white shadow-soft shrink-0 h-9 px-4"
            >
              <Link to="/orders">
                <CookingPot className="size-4" />
                <span>Open Kitchen POS ({orderStats?.activeOrdersCount ?? 0} Active)</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>

          {/* 4 Performance Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4.5">
            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/30 p-4 sm:p-5 space-y-1.5 transition-all">
              <span className="text-[11px] font-bold text-muted-foreground flex items-center justify-between">
                <span>Today Orders</span>
                <UtensilsCrossed className="size-3.5 text-primary" />
              </span>
              <p className="font-display text-2xl sm:text-3xl font-black text-foreground">
                {orderStats?.todayOrdersCount ?? 0}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {formatPrice(orderStats?.todaySales ?? 0)} revenue today
              </p>
            </div>

            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/30 p-4 sm:p-5 space-y-1.5 transition-all">
              <span className="text-[11px] font-bold text-muted-foreground flex items-center justify-between">
                <span>Active Cooking</span>
                <CookingPot className="size-3.5 text-blue-500" />
              </span>
              <p className="font-display text-2xl sm:text-3xl font-black text-blue-600 dark:text-blue-400">
                {orderStats?.activeOrdersCount ?? 0}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {orderStats?.pendingCount ?? 0} pending • {orderStats?.preparingCount ?? 0} cooking
              </p>
            </div>

            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/30 p-4 sm:p-5 space-y-1.5 transition-all">
              <span className="text-[11px] font-bold text-muted-foreground flex items-center justify-between">
                <span>Completed Orders</span>
                <CheckCircle2 className="size-3.5 text-emerald-500" />
              </span>
              <p className="font-display text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400">
                {orderStats?.completedCount ?? 0}
              </p>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                Successfully served to tables
              </p>
            </div>

            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/30 p-4 sm:p-5 space-y-1.5 transition-all">
              <span className="text-[11px] font-bold text-muted-foreground flex items-center justify-between">
                <span>Cancelled Orders</span>
                <XCircle className="size-3.5 text-destructive" />
              </span>
              <p className="font-display text-2xl sm:text-3xl font-black text-destructive">
                {orderStats?.cancelledCount ?? 0}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {orderStats?.cancelledTodayCount ?? 0} cancelled today
              </p>
            </div>
          </div>

          {/* 2-Column: Daily Order Trends + Cancellation Log */}
          <div className="grid gap-5 lg:grid-cols-2 pt-1">
            {/* 7-Day Order Volume Chart */}
            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/20 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-foreground">7-Day Order Volume</h3>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Completed vs Cancelled orders per day</p>
                </div>
                <div className="flex items-center gap-2.5 text-[11px] font-bold">
                  <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <span className="size-2 rounded-full bg-emerald-500" /> Served
                  </span>
                  <span className="flex items-center gap-1.5 text-destructive">
                    <span className="size-2 rounded-full bg-destructive" /> Cancelled
                  </span>
                </div>
              </div>

              {/* Stacked / Dual Bar Chart */}
              <div className="h-40 sm:h-44 flex items-end justify-between gap-2.5 pt-3 px-1">
                {(orderStats?.dailyBreakdown || []).map((d) => {
                  const maxDay = Math.max(1, ...((orderStats?.dailyBreakdown || []).map((x) => x.totalOrders)));
                  const completedHeight = d.completedOrders > 0 ? Math.max(8, Math.round((d.completedOrders / maxDay) * 105)) : 0;
                  const cancelledHeight = d.cancelledOrders > 0 ? Math.max(8, Math.round((d.cancelledOrders / maxDay) * 105)) : 0;

                  return (
                    <div key={d.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
                      <span className="text-[11px] font-bold text-muted-foreground group-hover:text-foreground">
                        {d.totalOrders}
                      </span>
                      <div className="w-full max-w-[32px] flex flex-col-reverse items-center gap-1 rounded-t-lg overflow-hidden bg-muted/40 p-0.5">
                        {completedHeight > 0 && (
                          <div
                            style={{ height: `${completedHeight}px` }}
                            className="w-full rounded-xs bg-emerald-500 hover:bg-emerald-600 transition-all"
                            title={`${d.completedOrders} served (${formatPrice(d.revenue)})`}
                          />
                        )}
                        {cancelledHeight > 0 && (
                          <div
                            style={{ height: `${cancelledHeight}px` }}
                            className="w-full rounded-xs bg-destructive/85 hover:bg-destructive transition-all"
                            title={`${d.cancelledOrders} cancelled`}
                          />
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-foreground">{d.day}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Recent Cancelled Orders with Reason */}
            <div className="rounded-2xl sm:rounded-3xl border border-border/70 bg-secondary/20 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-border/50 pb-3">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
                    <AlertCircle className="size-4 text-destructive" />
                    Cancellation History
                  </h3>
                  <p className="text-[11px] text-muted-foreground mt-0.5">Audit log of why orders were cancelled</p>
                </div>
                <span className="text-[11px] font-bold font-mono rounded-full bg-destructive/10 text-destructive px-2.5 py-0.5">
                  {orderStats?.cancelledCount ?? 0} Recorded
                </span>
              </div>

              {(!orderStats?.recentCancelled || orderStats.recentCancelled.length === 0) ? (
                <div className="py-8 text-center text-xs text-muted-foreground space-y-1">
                  <CheckCircle2 className="size-7 mx-auto text-emerald-500/60" />
                  <p className="font-bold text-foreground">Zero Cancellations</p>
                  <p className="text-[11px]">All placed orders are being fulfilled cleanly.</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-52 overflow-y-auto no-scrollbar divide-y divide-border/40 text-xs">
                  {orderStats.recentCancelled.map((c) => (
                    <div key={c.id} className="pt-3 first:pt-0 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-foreground text-xs sm:text-sm">{c.orderNumber}</span>
                          <span className="rounded-md bg-secondary/90 px-2 py-0.5 text-[10px] font-bold text-foreground">
                            Table #{c.tableNumber}
                          </span>
                          {c.customerName && (
                            <span className="text-muted-foreground text-xs truncate">
                              • {c.customerName}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 text-destructive text-[11px] font-medium px-2 py-0.5">
                            <AlertCircle className="size-3 shrink-0" />
                            {c.cancelReason || "Cancelled"}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-black text-foreground text-xs sm:text-sm">{formatPrice(c.grandTotal)}</span>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          {new Date(c.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Clean 2-Column Section */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] lg:grid-cols-[minmax(0,1fr)_320px] min-w-0">
          {/* Left Column: Weekly Activity Trend + Restaurant Profile Form */}
          <div className="min-w-0 space-y-6">
            {/* Weekly Diner Visits Trend Chart (Clean & Simple) */}
            <div className="rounded-3xl border border-border/80 bg-card p-5 sm:p-7 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-border/50 pb-4">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Weekly Diner Scan Activity</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Customer menu visits over the last 7 days</p>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                    <Clock className="size-3" /> Live Telemetry
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                    {analytics.totalScans.toLocaleString()} Total Scans
                  </span>
                </div>
              </div>

              {/* Bar Chart Visualization */}
              <div className="mt-5 flex h-40 items-end justify-between gap-2 sm:gap-3 px-1 pt-2">
                {analytics.weeklyScans.map((d) => (
                  <div key={d.day + (d.date || "")} className="flex flex-1 flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[11px] font-bold text-muted-foreground">{d.scans}</span>
                    <div
                      style={{ height: d.height }}
                      className="w-full max-w-[36px] rounded-t-md bg-primary/80 hover:bg-primary transition-all duration-200"
                    />
                    <span className="text-[11px] font-semibold text-foreground">{d.day}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Restaurant Profile Form (Spacious, Responsive & Uncluttered) */}
            <form onSubmit={save} className="space-y-6 rounded-2xl border border-border/80 bg-card p-6 sm:p-7 shadow-xs">
              <div className="flex items-center justify-between border-b border-border/60 pb-4">
                <div>
                  <h3 className="text-base font-bold text-foreground">Restaurant Profile</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Basic information and branding displayed to diners</p>
                </div>
                <Button type="submit" disabled={saving} className="font-bold text-xs h-9 px-4 rounded-xl shadow-xs">
                  {saving ? "Saving…" : "Save Changes"}
                </Button>
              </div>

              {/* Logo Row with Compression Feedback */}
              <div className="rounded-xl border border-border/70 bg-background/50 p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="relative shrink-0">
                  {logo ? (
                    <img
                      src={logo}
                      alt="Logo"
                      className="size-16 rounded-xl object-cover border border-border/80 shadow-xs"
                    />
                  ) : (
                    <div className="flex size-16 items-center justify-center rounded-xl bg-secondary text-primary font-bold text-base border">
                      {r.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer">
                      <input type="file" accept="image/*" className="hidden" onChange={onLogo} />
                      <span className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/80 bg-card px-3.5 text-xs font-semibold hover:bg-secondary transition-colors shadow-xs">
                        <Upload className="size-3.5 text-primary" /> Change Logo
                      </span>
                    </label>
                    {logo && (
                      <button
                        type="button"
                        onClick={() => {
                          setLogo(null);
                          setLogoSummary(null);
                        }}
                        className="text-xs text-destructive hover:underline px-2 py-1 font-medium"
                      >
                        Remove Logo
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>Auto-compressed with WebP to ~20KB for fast offline loading</span>
                    {logoSummary && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-veg/10 px-2 py-0.5 font-bold text-veg">
                        ⚡ {logoSummary}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Form Grid - Spacious & Responsive */}
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Restaurant Name *
                  </Label>
                  <Input
                    value={form.name}
                    onChange={set("name")}
                    required
                    placeholder="e.g. Royal Spice Restaurant"
                    className="h-11 px-4 text-sm font-medium rounded-xl border-border bg-card/60 focus:bg-card focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Menu Link (Slug) *
                  </Label>
                  <div className="flex h-11 items-center rounded-xl border border-border bg-card/60 px-3 text-xs text-muted-foreground focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary">
                    <span className="font-semibold text-muted-foreground select-none">/menu/</span>
                    <Input
                      className="border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 text-xs sm:text-sm font-bold text-foreground"
                      value={form.slug}
                      onChange={set("slug")}
                      placeholder="restaurant-name"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      Contact Phone
                    </Label>
                    <Link to="/profile" className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1">
                      <Smartphone className="size-3 text-emerald-500" /> Verify on WhatsApp
                    </Link>
                  </div>
                  <Input
                    value={form.phone}
                    onChange={set("phone")}
                    placeholder="+91 98765 43210"
                    className="h-11 px-4 text-sm font-medium rounded-xl border-border bg-card/60 focus:bg-card focus:ring-2 focus:ring-primary/20"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Official WhatsApp OTP linking is managed under <Link to="/profile" className="text-primary font-bold hover:underline">Profile & Security</Link>.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    WhatsApp Orders Number
                  </Label>
                  <Input
                    value={form.whatsapp}
                    onChange={set("whatsapp")}
                    placeholder="919876543210"
                    className="h-11 px-4 text-sm font-medium rounded-xl border-border bg-card/60 focus:bg-card focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Physical Address
                  </Label>
                  <Input
                    value={form.address}
                    onChange={set("address")}
                    placeholder="12, MG Road, Indiranagar, Bengaluru"
                    className="h-11 px-4 text-sm font-medium rounded-xl border-border bg-card/60 focus:bg-card focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div className="space-y-2 sm:col-span-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    Opening Hours
                  </Label>
                  <Input
                    value={form.hours}
                    onChange={set("hours")}
                    placeholder="Mon–Sun, 10:00 AM – 11:00 PM"
                    className="h-11 px-4 text-sm font-medium rounded-xl border-border bg-card/60 focus:bg-card focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>

              {/* Bottom Save Action Bar */}
              <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground text-center sm:text-left">
                  Make sure to save changes after updating details or your restaurant logo.
                </p>
                <Button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto font-bold text-xs sm:text-sm h-11 px-6 rounded-xl shadow-soft gap-2 cursor-pointer"
                >
                  <Save className="size-4" />
                  {saving ? "Saving Changes..." : "Save Changes"}
                </Button>
              </div>
            </form>
          </div>

          {/* Right Column: Clean Live Menu Address & Direct Navigation */}
          <div className="min-w-0 space-y-4">
            {/* === PRIMARY ACTION: Create / Manage Menu === */}
            <Link
              to="/my-menu"
              className="group flex items-center justify-between rounded-2xl border-2 border-primary bg-primary text-primary-foreground p-4 sm:p-5 shadow-lift hover:bg-primary/90 transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary-foreground/15">
                  <UtensilsCrossed className="size-5" />
                </span>
                <div>
                  <p className="font-bold text-sm">Manage Your Menu</p>
                  <p className="text-[11px] opacity-75">Add dishes, set prices, upload photos</p>
                </div>
              </div>
              <ArrowRight className="size-5 opacity-70 group-hover:translate-x-0.5 transition-transform" />
            </Link>
            {/* Live Menu URL Card (Simple & Focused) */}
            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 sm:p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">Your Live Digital Menu</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-veg/10 px-2 py-0.5 text-[10px] font-bold text-veg">
                  <span className="size-1.5 rounded-full bg-veg animate-pulse" /> Active
                </span>
              </div>
              <p className="mt-2 break-all font-mono text-xs font-semibold text-foreground select-all">
                {link}
              </p>
              <div className="mt-3.5 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    navigator.clipboard.writeText(link);
                    toast.success("Live menu link copied to clipboard");
                  }}
                  className="flex-1 text-xs font-semibold gap-1.5 h-8 bg-card"
                >
                  <Copy className="size-3" /> Copy Link
                </Button>
                <Button size="sm" asChild className="flex-1 text-xs font-semibold gap-1.5 h-8">
                  <a href={`/menu/${r.slug}`} target="_blank" rel="noreferrer">
                    <ExternalLink className="size-3" /> Open Menu
                  </a>
                </Button>
              </div>
            </div>

            {/* Quick Action Navigation Tiles */}
            <div className="space-y-2.5">
              <Link
                to="/my-menu"
                className="group flex items-center justify-between rounded-xl border border-border/70 bg-card p-3.5 shadow-xs hover:border-primary/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <UtensilsCrossed className="size-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-foreground">Edit Dishes & Pricing</p>
                    <p className="text-[11px] text-muted-foreground">{data.categories.length} categories · {total} dishes</p>
                  </div>
                </div>
                <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                to="/qr"
                className="group flex items-center justify-between rounded-xl border border-border/70 bg-card p-3.5 shadow-xs hover:border-primary/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <QrCode className="size-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-foreground">QR Studio & Print</p>
                    <p className="text-[11px] text-muted-foreground">A5 table cards & A4 wall posters</p>
                  </div>
                </div>
                <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </Link>

              <Link
                to="/shop"
                className="group flex items-center justify-between rounded-xl border border-border/70 bg-card p-3.5 shadow-xs hover:border-primary/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-primary group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                    <Store className="size-4" />
                  </span>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-foreground">Merchandise Shop</p>
                      <span className="rounded-full bg-accent/20 px-1.5 py-0.2 text-[8px] font-bold text-accent-foreground uppercase">
                        Soon
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">Acrylic stands & sticker packs</p>
                  </div>
                </div>
                <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
