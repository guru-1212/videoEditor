import { MobileHeader, MobileNav, Sidebar } from "@/components/shell/Sidebar";
import { UpdateBanner } from "@/components/shell/UpdateBanner";
import { TipProvider } from "@/components/ui";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <TipProvider>
      <div className="flex h-full flex-col md:flex-row">
        <MobileHeader />
        <Sidebar />
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <UpdateBanner />
          {children}
        </main>
        <MobileNav />
      </div>
    </TipProvider>
  );
}
