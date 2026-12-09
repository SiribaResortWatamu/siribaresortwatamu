"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BedDouble,
  CalendarDays,
  Car,
  Compass,
  ExternalLink,
  BarChart3,
  FileText,
  LayoutDashboard,
  LogOut,
  Mail,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { NotificationCenter } from "@/components/admin/notification-center";
import { cn } from "@/lib/utils";

interface Badges {
  bookings: number;
  enquiries: number;
  transfers: number;
  messages: number;
}

const COLLAPSE_KEY = "siriba:nav:collapsed";

const GROUPS = [
  {
    title: "Overview",
    items: [
      {
        href: "/admin",
        label: "Dashboard",
        icon: LayoutDashboard,
        exact: true,
      },
      { href: "/admin/calendar", label: "Calendar", icon: CalendarDays },
    ],
  },
  {
    title: "Bookings",
    items: [
      {
        href: "/admin/bookings",
        label: "Bookings",
        icon: BedDouble,
        badge: "bookings",
      },
      { href: "/admin/guests", label: "Guests", icon: Users },
      { href: "/admin/documents", label: "Documents", icon: FileText },
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    title: "Content",
    items: [
      { href: "/admin/accommodation", label: "Accommodation", icon: BedDouble },
      { href: "/admin/safaris", label: "Safaris & Excursions", icon: Compass },
      { href: "/admin/transfers", label: "Transfers", icon: Car },
      { href: "/admin/amenities", label: "Amenities", icon: Sparkles },
    ],
  },
  {
    title: "Requests",
    items: [
      {
        href: "/admin/safaris/enquiries",
        label: "Enquiries",
        icon: Compass,
        badge: "enquiries",
      },
      {
        href: "/admin/transfers/requests",
        label: "Transfer requests",
        icon: Car,
        badge: "transfers",
      },
      {
        href: "/admin/messages",
        label: "Messages",
        icon: Mail,
        badge: "messages",
      },
    ],
  },
  {
    title: "Operations",
    items: [
      { href: "/admin/drivers", label: "Drivers & vehicles", icon: UserRound },
      { href: "/admin/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

/** The four places used all day; everything else lives under "More". */
const TAB_HREFS = [
  "/admin",
  "/admin/calendar",
  "/admin/bookings",
  "/admin/reports",
];
type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  exact?: boolean;
  badge?: keyof Badges;
};
const ALL_GROUPS: { title: string; items: readonly NavItem[] }[] = GROUPS.map(
  (g) => ({ title: g.title, items: g.items as readonly NavItem[] }),
);
const TABS = ALL_GROUPS.flatMap((g) => g.items).filter((i) =>
  TAB_HREFS.includes(i.href),
);
const MORE_GROUPS = ALL_GROUPS.map((g) => ({
  title: g.title,
  items: g.items.filter((i) => !TAB_HREFS.includes(i.href)),
})).filter((g) => g.items.length > 0);

function isActive(pathname: string, href: string, exact?: boolean): boolean {
  // `/admin/safaris` must not light up while you are on `/admin/safaris/enquiries`.
  return exact
    ? pathname === href
    : pathname === href ||
        (pathname.startsWith(`${href}/`) && !isSiblingSection(pathname, href));
}

export function AdminNav({
  user,
  badges,
}: {
  user: { email: string; fullName: string | null; role: string };
  badges: Badges;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const pathname = usePathname();

  // Desktop only: the menu can shrink to a rail of icons. The choice is kept
  // in this browser, and read after mount so the first paint matches the server.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      // Storage blocked: the menu simply starts expanded.
    }
  }, []);
  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // Not persisted; still works for this visit.
      }
      return next;
    });
  }

  return (
    <>
      {/* Mobile bar */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-line bg-sand px-4 py-3 lg:hidden">
        <Link href="/admin" className="font-display text-base font-semibold">
          Siriba Dashboard
        </Link>
      </div>

      {/* Mobile: bottom tab bar + "More" sheet */}
      {moreOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMoreOpen(false)}
          className="fixed inset-0 z-40 bg-ink/40 lg:hidden"
        />
      )}
      {moreOpen && (
        <div
          role="dialog"
          aria-label="More"
          className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 max-h-[75vh] overflow-y-auto rounded-t-2xl border border-line bg-white px-4 pt-4 pb-5 shadow-2xl lg:hidden"
        >
          {MORE_GROUPS.map((group) => (
            <div key={group.title} className="mb-4">
              <p className="px-1 pb-2 text-[0.62rem] font-medium tracking-[0.14em] text-ink-muted uppercase">
                {group.title}
              </p>
              <ul className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const count = item.badge ? badges[item.badge] : 0;
                  const active = isActive(pathname, item.href, item.exact);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setMoreOpen(false)}
                        className={cn(
                          "flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm",
                          active
                            ? "border-ocean bg-ocean-soft font-medium text-ocean-dark"
                            : "border-line text-ink",
                        )}
                      >
                        <Icon size={17} strokeWidth={1.5} />
                        <span className="flex-1 leading-tight">{item.label}</span>
                        {count > 0 && (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-terracotta px-1.5 text-[0.65rem] font-medium text-white tabular-nums">
                            {count > 99 ? "99+" : count}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <NotificationCenter />
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 flex min-h-11 items-center gap-3 rounded-lg px-1 text-sm text-ink-muted"
          >
            <ExternalLink size={16} strokeWidth={1.5} />
            View website
          </a>
          <div className="mt-2 flex items-center gap-3 rounded-xl bg-sand px-3 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ocean text-xs font-medium text-white">
              {initials(user.fullName ?? user.email)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {user.fullName ?? user.email}
              </p>
              <p className="truncate text-[0.65rem] text-ink-muted capitalize">
                {user.role}
              </p>
            </div>
            <SignOutButton />
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-50 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const count = item.badge ? badges[item.badge] : 0;
          const active = !moreOpen && isActive(pathname, item.href, item.exact);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMoreOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[0.65rem]",
                active ? "font-medium text-ocean-dark" : "text-ink-muted",
              )}
            >
              <span className="relative">
                <Icon size={21} strokeWidth={active ? 1.9 : 1.5} />
                {count > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-terracotta px-1 text-[0.55rem] font-medium text-white tabular-nums">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              {item.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          className={cn(
            "relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[0.65rem]",
            moreOpen ? "font-medium text-ocean-dark" : "text-ink-muted",
          )}
        >
          <span className="relative">
            <MoreHorizontal size={21} strokeWidth={moreOpen ? 1.9 : 1.5} />
            {badges.enquiries + badges.transfers + badges.messages > 0 && (
              <span className="absolute -top-0.5 -right-1.5 h-2.5 w-2.5 rounded-full bg-terracotta" />
            )}
          </span>
          More
        </button>
      </nav>

      <aside
        className={cn(
          "hidden w-72 flex-col border-r border-line bg-white transition-[width] duration-300 lg:sticky lg:top-0 lg:flex lg:h-screen",
          collapsed && "lg:w-[4.5rem]",
        )}
      >
        <div
          className={cn(
            "flex items-center justify-between border-b border-line px-5 py-5",
            collapsed && "lg:flex-col lg:gap-3 lg:px-2",
          )}
        >
          <Link href="/admin" title="Dashboard">
            <span className={cn(collapsed && "lg:hidden")}>
              <p className="font-display text-base leading-tight font-semibold">
                Siriba Resort
              </p>
              <p className="mt-0.5 text-[0.6rem] tracking-[0.2em] text-ink-muted uppercase">
                Watamu · Dashboard
              </p>
            </span>
            {collapsed && (
              <span className="hidden h-9 w-9 items-center justify-center rounded-lg bg-ocean font-display text-base font-semibold text-white lg:flex">
                S
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand menu" : "Collapse menu"}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-sand-deep lg:flex"
          >
            {collapsed ? (
              <PanelLeftOpen size={18} strokeWidth={1.5} />
            ) : (
              <PanelLeftClose size={18} strokeWidth={1.5} />
            )}
          </button>
        </div>

        <nav
          className={cn(
            "flex-1 overflow-y-auto px-3 py-4",
            collapsed && "lg:px-2",
          )}
        >
          {GROUPS.map((group) => (
            <div key={group.title} className="mb-5">
              <p
                className={cn(
                  "px-3 pb-2 text-[0.62rem] font-medium tracking-[0.14em] text-ink-muted uppercase",
                  collapsed && "lg:hidden",
                )}
              >
                {group.title}
              </p>
              {collapsed && (
                <div className="mx-2 mb-2 hidden border-t border-line lg:block" />
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <NavLink
                      href={item.href}
                      label={item.label}
                      icon={item.icon}
                      exact={"exact" in item ? item.exact : false}
                      count={
                        "badge" in item
                          ? badges[item.badge as keyof Badges]
                          : undefined
                      }
                      collapsed={collapsed}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div
          className={cn(
            "border-t border-line px-3 py-4",
            collapsed && "lg:px-2",
          )}
        >
          {/* Still mounted when collapsed so notifications keep arriving. */}
          <div className={cn(collapsed && "lg:hidden")}>
            <NotificationCenter />
          </div>
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            title="View website"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink-muted transition-colors hover:bg-sand-deep hover:text-ink",
              collapsed && "lg:justify-center lg:px-0",
            )}
          >
            <ExternalLink size={16} strokeWidth={1.5} />
            <span className={cn(collapsed && "lg:hidden")}>View website</span>
          </a>

          <div
            className={cn(
              "mt-3 flex items-center gap-3 rounded-lg bg-sand px-3 py-2.5",
              collapsed && "lg:flex-col lg:gap-2 lg:px-1 lg:py-2",
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ocean text-xs font-medium text-white">
              {initials(user.fullName ?? user.email)}
            </span>
            <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
              <p className="truncate text-xs font-medium">
                {user.fullName ?? user.email}
              </p>
              <p className="truncate text-[0.65rem] text-ink-muted capitalize">
                {user.role}
              </p>
            </div>
            <SignOutButton />
          </div>
        </div>
      </aside>
    </>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  exact,
  count,
  collapsed,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  exact?: boolean;
  count?: number;
  collapsed: boolean;
}) {
  const pathname = usePathname();

  const active = isActive(pathname, href, exact);

  return (
    <Link
      href={href}
      title={label}
      className={cn(
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        collapsed && "lg:justify-center lg:px-0 lg:py-2.5",
        active
          ? "bg-ocean-soft font-medium text-ocean-dark"
          : "text-ink-muted hover:bg-sand-deep hover:text-ink",
      )}
    >
      <Icon size={16} strokeWidth={1.5} />
      <span className={cn("flex-1 truncate", collapsed && "lg:hidden")}>
        {label}
      </span>
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            "flex h-5 min-w-5 items-center justify-center rounded-full bg-terracotta px-1.5 text-[0.65rem] font-medium text-white tabular-nums",
            collapsed &&
              "lg:absolute lg:top-0 lg:right-1 lg:h-4 lg:min-w-4 lg:px-1 lg:text-[0.55rem]",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

/** True when the path belongs to a nested section with its own nav entry. */
function isSiblingSection(pathname: string, href: string): boolean {
  const nested = ["/enquiries", "/requests"];
  return nested.some((segment) => pathname.startsWith(`${href}${segment}`));
}

function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      aria-label="Sign out"
      title="Sign out"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await createSupabaseBrowserClient().auth.signOut();
        router.replace("/admin/login");
        router.refresh();
      }}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-white hover:text-[#a3402c] disabled:opacity-50"
    >
      <LogOut size={15} strokeWidth={1.5} />
    </button>
  );
}

function initials(value: string): string {
  const parts = value
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  return (
    (parts[0]?.[0] ?? "?").toUpperCase() + (parts[1]?.[0]?.toUpperCase() ?? "")
  );
}
