import { useEffect } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { Activity, Boxes, ClipboardList, Cpu, Handshake, Home as HomeIcon, Library as LibraryIcon, MessagesSquare, Plug, Server, Settings as SettingsIcon, TriangleAlert } from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Separator } from '@/components/ui/separator';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useStudio } from './lib/data';
import { StudioDataProvider } from './lib/StudioDataProvider';
import { SignInDialog } from './components/dialogs';
import { Home } from './pages/Home';
import { Runs } from './pages/Runs';
import { RunDetail } from './pages/RunDetail';
import { Library } from './pages/Library';
import { Fleet } from './pages/Fleet';
import { Models } from './pages/Models';
import { Services } from './pages/Services';
import { Live } from './pages/Live';
import { Apis } from './pages/Apis';
import { Settings } from './pages/Settings';
import { TokenPlanDesk } from './pages/TokenPlanDesk';

const NAV = [
  { to: '/studio', label: 'Home', icon: HomeIcon, end: true },
  { to: '/studio/runs', label: 'Debates', icon: MessagesSquare },
  { to: '/studio/library', label: 'Panels', icon: LibraryIcon },
  { to: '/studio/apis', label: 'APIs', icon: Plug },
  { to: '/studio/live', label: 'Live', icon: Activity },
  { to: '/studio/services', label: 'Services', icon: Handshake },
  { to: '/studio/models', label: 'Models', icon: Cpu },
  { to: '/studio/fleet', label: 'Fleet', icon: Server },
  { to: '/studio/token-plan', label: 'Token Plan desk', icon: ClipboardList },
  { to: '/studio/settings', label: 'Settings', icon: SettingsIcon },
];

/**
 * NexusHub Studio — the Claude-designed UI (docs/STUDIO-DESIGN.md).
 * Mounted at /studio; the Control Room at / is untouched.
 */
export default function StudioApp() {
  // Studio's colour tokens are scoped to html.studio so they never leak into
  // the Control Room (and so dialogs, which render in <body>, pick them up).
  useEffect(() => {
    document.documentElement.classList.add('studio');
    const prevTitle = document.title;
    document.title = 'NexusHub Studio';
    return () => {
      document.documentElement.classList.remove('studio', 'dark', 'light');
      document.title = prevTitle;
    };
  }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey="nexushub-studio-theme" disableTransitionOnChange>
      <TooltipProvider delayDuration={200}>
        <StudioDataProvider>
          <SidebarProvider>
            <StudioSidebar />
            <SidebarInset className="min-w-0">
              <TopBar />
              <main id="studio-main" className="flex-1 min-w-0 p-4 md:p-8 max-w-6xl w-full mx-auto">
                <Routes>
                  <Route index element={<Home />} />
                  <Route path="runs" element={<Runs />} />
                  <Route path="runs/:id" element={<RunDetail />} />
                  <Route path="library" element={<Library />} />
                  <Route path="apis" element={<Apis />} />
                  <Route path="models" element={<Models />} />
            <Route path="services" element={<Services />} />
                  <Route path="live" element={<Live />} />
                  <Route path="fleet" element={<Fleet />} />
                  <Route path="token-plan" element={<TokenPlanDesk />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </main>
            </SidebarInset>
          </SidebarProvider>
          <SignInDialog />
          <Toaster
            position="bottom-right"
            richColors
            closeButton
            toastOptions={{ classNames: { toast: 'border border-border bg-popover text-popover-foreground' } }}
          />
        </StudioDataProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}

function StudioSidebar() {
  const { workflows } = useStudio();
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  // On phones the menu is an overlay: close it once a page is picked.
  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);
  const needsYou = workflows.filter((w) => w.status === 'awaiting_input').length;
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <Link to="/studio" className="flex items-center gap-2 px-2 py-1.5 font-semibold">
          <span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground text-xs">NX</span>
          <span className="group-data-[collapsible=icon]:hidden">NexusHub <span className="font-normal text-muted-foreground">Studio</span></span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((n) => (
                <SidebarMenuItem key={n.to}>
                  <SidebarMenuButton asChild isActive={n.end ? pathname === n.to : pathname.startsWith(n.to)} tooltip={n.label}>
                    {/* NavLink sets aria-current="page" on the active item */}
                    <NavLink to={n.to} end={n.end}>
                      <n.icon />
                      <span>{n.label}</span>
                    </NavLink>
                  </SidebarMenuButton>
                  {n.to === '/studio/runs' && needsYou > 0 && (
                    <SidebarMenuBadge aria-label={`${needsYou} need your answer`} className="bg-amber-500 text-white rounded-full">{needsYou}</SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Open the Control Room">
              <a href="/"><Boxes /><span>Control Room</span></a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

function TopBar() {
  const { failures, loaded, health } = useStudio();
  const location = useLocation();
  const current = NAV.slice().reverse().find((n) => location.pathname.startsWith(n.to))?.label ?? 'Studio';
  const allDown = loaded && failures.length >= 6;
  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur">
      <SidebarTrigger aria-label="Toggle navigation" />
      <Separator orientation="vertical" className="h-5" />
      <span className="text-sm font-medium">{current}</span>
      <div className="ml-auto flex items-center gap-2 text-sm" role="status" aria-live="polite">
        {allDown ? (
          <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4" /> Can't reach the NexusHub server</span>
        ) : failures.length > 0 ? (
          <span className="text-amber-700 dark:text-amber-300">Some data couldn't load ({failures.join(', ')}) — retrying</span>
        ) : health?.status === 'degraded' ? (
          <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4" /> Saving is failing — recent changes may be lost on restart</span>
        ) : null}
      </div>
    </header>
  );
}

function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-2xl font-semibold">Nothing here</h1>
      <p className="mt-2 text-muted-foreground">That page doesn't exist. <Link className="underline" to="/studio">Go home</Link>.</p>
    </div>
  );
}
