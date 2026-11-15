import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { ThemeProvider, useTheme } from 'next-themes';
import { Toaster } from 'sonner';
import { Activity, Boxes, ClipboardList, Cpu, Handshake, Library as LibraryIcon, MessagesSquare, Moon, Plug, Server, Settings as SettingsIcon, Sun, Sunrise, TriangleAlert } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useStudio } from './lib/data';
import { StudioDataProvider } from './lib/StudioDataProvider';
import { SignInDialog } from './components/dialogs';

// D2 (fast first paint): each page is its own download, fetched the first time it is opened.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const Today = page(() => import('./pages/Today'), 'Today');
const Runs = page(() => import('./pages/Runs'), 'Runs');
const RunDetail = page(() => import('./pages/RunDetail'), 'RunDetail');
const Library = page(() => import('./pages/Library'), 'Library');
const Fleet = page(() => import('./pages/Fleet'), 'Fleet');
const Models = page(() => import('./pages/Models'), 'Models');
const Services = page(() => import('./pages/Services'), 'Services');
const Live = page(() => import('./pages/Live'), 'Live');
const Apis = page(() => import('./pages/Apis'), 'Apis');
const Settings = page(() => import('./pages/Settings'), 'Settings');
const TokenPlanDesk = page(() => import('./pages/TokenPlanDesk'), 'TokenPlanDesk');

// W7: Studio is the app at / (old /studio links redirect). One entry per line, so parallel additions merge cleanly.
const NAV = [
  { to: '/', label: 'Today', icon: Sunrise, end: true },
  { to: '/runs', label: 'Debates', icon: MessagesSquare },
  { to: '/library', label: 'Panels', icon: LibraryIcon },
  { to: '/apis', label: 'APIs', icon: Plug },
  { to: '/live', label: 'Live', icon: Activity },
  { to: '/services', label: 'Services', icon: Handshake },
  { to: '/models', label: 'Models', icon: Cpu },
  { to: '/fleet', label: 'Fleet', icon: Server },
  { to: '/token-plan', label: 'Token Plan desk', icon: ClipboardList },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

/**
 * NexusHub Studio — the Claude-designed UI (docs/STUDIO-DESIGN.md), the app at / since W7 (15 Nov 2026).
 * The old Control Room lives at /legacy until the owner retires it.
 */
export default function StudioApp() {
  // Studio's colour tokens are scoped to html.studio (index.html sets it before any script runs, so there is no
  // dark flash); kept here too in case the old Control Room at /legacy removed it.
  useEffect(() => { document.documentElement.classList.add('studio'); }, []);

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey="nexushub-studio-theme" disableTransitionOnChange>
      <TooltipProvider delayDuration={200}>
        <StudioDataProvider>
          <SidebarProvider>
            <StudioSidebar />
            <SidebarInset className="min-w-0">
              <TopBar />
              <main id="studio-main" className="flex-1 min-w-0 p-4 md:p-8 max-w-6xl w-full mx-auto">
                <Suspense fallback={<PageLoading />}>
                  <Routes>
                    <Route index element={<Today />} />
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
                </Suspense>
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
        <Link to="/" className="flex items-center gap-2 rounded-md px-2 py-1.5 font-semibold">
          <span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground text-xs">NX</span>
          <span className="group-data-[collapsible=icon]:hidden">NexusHub</span>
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
                  {n.to === '/runs' && needsYou > 0 && (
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
            <SidebarMenuButton asChild tooltip="The old Control Room (kept until you retire it)">
              <a href="/legacy"><Boxes /><span>Old Control Room</span></a>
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
  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label ?? 'NexusHub';
  // The tab says where you are (D2: it used to say "Control Room" until the page appeared).
  useEffect(() => { document.title = current === 'Today' || current === 'NexusHub' ? 'NexusHub · Today' : `${current} · NexusHub`; }, [current]);
  const allDown = loaded && failures.length >= 6;
  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur">
      <SidebarTrigger aria-label="Toggle navigation" />
      <Separator orientation="vertical" className="h-5" />
      <span className="text-sm font-medium">{current}</span>
      <div className="ml-auto flex min-w-0 items-center gap-2 text-sm" role="status" aria-live="polite">
        {allDown ? (
          <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4" /> Can't reach the NexusHub server</span>
        ) : failures.length > 0 ? (
          <span className="truncate text-amber-700 dark:text-amber-300">Some data couldn't load ({failures.join(', ')}) — retrying</span>
        ) : health?.status === 'degraded' ? (
          <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4" /> Saving is failing — recent changes may be lost on restart</span>
        ) : null}
      </div>
      <ThemeToggle />
    </header>
  );
}

/** Light / dark in one click (Settings also offers "follow system"). */
function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <Button variant="ghost" size="icon" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </Button>
  );
}

function PageLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the page">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-5 w-96 max-w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

function NotFound() {
  return (
    <div className="py-24 text-center">
      <h1 className="text-2xl font-semibold">Nothing here</h1>
      <p className="mt-2 text-muted-foreground">That page doesn't exist. <Link className="underline" to="/">Go to Today</Link>.</p>
    </div>
  );
}
