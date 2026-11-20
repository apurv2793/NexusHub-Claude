// Studio v2 side rail (spec: Frame L2, Pages). One list; the rail and ⌘K both read it.
// Icons are line drawings (24×24, SVG path data), each a different shape so pages are told apart at a glance
// (owner, 20 Nov); the name shows on hover.
export interface NavItem { to: string; icon: string; label: string; guide: string }
export const NAV: NavItem[] = [
  { to: '/', icon: 'M3 11 12 3l9 8M5 9.5V21h5v-6h4v6h5V9.5', label: 'Home', guide: 'r-home' },
  { to: '/chats', icon: 'M4 4h16v12H10l-6 5z M8 9h8 M8 12h5', label: 'Workspace', guide: 'r-workspace' },
  { to: '/products', icon: 'M12 2.5 20.5 7v10L12 21.5 3.5 17V7z M3.5 7 12 11.5 20.5 7 M12 11.5v10', label: 'Products', guide: 'r-products' },
  { to: '/models', icon: 'M7 7h10v10H7z M10 10h4v4h-4z M9.5 3v4 M14.5 3v4 M9.5 17v4 M14.5 17v4 M3 9.5h4 M3 14.5h4 M17 9.5h4 M17 14.5h4', label: 'Models', guide: 'r-models' },
  { to: '/machines', icon: 'M3 4h18v6H3z M3 14h18v6H3z M6.5 7h2 M6.5 17h2 M15 7h3 M15 17h3', label: 'Machines', guide: 'r-machines' },
  { to: '/recipes', icon: 'M9 2.5h6 M10 2.5v6.5L4.5 19a1.5 1.5 0 0 0 1.3 2.5h12.4a1.5 1.5 0 0 0 1.3-2.5L14 9V2.5 M7 15h10', label: 'Recipes', guide: 'r-recipes' },
  { to: '/settings', icon: 'M4 6h9 M17 6h3 M4 12h3 M11 12h9 M4 18h11 M19 18h1 M13 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M7 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M15 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0', label: 'Settings', guide: 'r-settings' },
];
