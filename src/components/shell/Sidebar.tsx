"use client";
import { Clapperboard, Film, FolderOpen, LayoutDashboard, LayoutTemplate, Plus, Settings, Sparkles, Wand2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { createReel } from "@/lib/client/actions";
import { Button, cn, Spinner } from "@/components/ui";
import { WorkerStatus } from "./WorkerStatus";

export const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "My Projects", icon: Film },
  { href: "/library", label: "Media Library", icon: FolderOpen },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
  { href: "/transitions", label: "Transitions", icon: Wand2 },
  { href: "/effects", label: "Effects", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** The app's version (set by the Android build, e.g. 1.0.7); "dev" for local builds. */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "dev";

export function Logo({ small }: { small?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-accent to-[#ff5c9a] text-white shadow-lg shadow-accent/30">
        <Clapperboard size={17} />
      </span>
      {!small && (
        <span className="leading-tight">
          <span className="block text-sm font-bold tracking-tight">AI Reel Studio</span>
          <span className="block text-[10px] text-faint">beat-synced, automatically</span>
        </span>
      )}
    </Link>
  );
}

function useNewReel() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      router.push(await createReel());
    } finally {
      setBusy(false);
    }
  };
  return { busy, start };
}

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

export function Sidebar() {
  const path = usePathname();
  const { busy, start } = useNewReel();
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-panel md:flex">
      <div className="px-4 pb-4 pt-5">
        <Logo />
      </div>
      <div className="px-3 pb-3">
        <Button
          variant="primary"
          className="w-full"
          disabled={busy}
          icon={busy ? <Spinner /> : <Plus size={16} />}
          onClick={start}
        >
          New reel
        </Button>
      </div>
      <nav className="flex-1 space-y-0.5 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(path, href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active ? "bg-accent-soft font-medium text-fg" : "text-muted hover:bg-panel-3 hover:text-fg",
              )}
            >
              <Icon size={17} className={active ? "text-accent-2" : undefined} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-line px-4 py-3">
        <WorkerStatus />
        <p className="mt-1.5 text-[10px] text-faint">Everything runs locally · free & private · v{APP_VERSION}</p>
      </div>
    </aside>
  );
}

/** Phone header: logo, worker status and a compact "New reel" button. */
export function MobileHeader() {
  const { busy, start } = useNewReel();
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-panel px-4 pt-[env(safe-area-inset-top)] md:hidden">
      <Logo small />
      <span className="text-sm font-bold tracking-tight">AI Reel Studio</span>
      <span className="rounded-full bg-panel-3 px-2 py-0.5 text-[10px] font-medium text-muted" data-app-version>
        v{APP_VERSION}
      </span>
      <div className="ml-auto">
        <Button variant="primary" size="sm" disabled={busy} icon={busy ? <Spinner /> : <Plus size={15} />} onClick={start}>
          New
        </Button>
      </div>
    </header>
  );
}

/** Phone navigation: every sidebar destination as a scrollable bottom tab bar. */
export function MobileNav() {
  const path = usePathname();
  return (
    <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = isActive(path, href);
        return (
          <Link
            key={href}
            href={href}
            className={cn("flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-2 text-[9.5px]", active ? "text-fg" : "text-faint")}
          >
            <Icon size={19} className={active ? "text-accent-2" : undefined} />
            <span className="max-w-full truncate">{label.replace("My ", "").replace("Media ", "").replace("Dashboard", "Home")}</span>
          </Link>
        );
      })}
    </nav>
  );
}
