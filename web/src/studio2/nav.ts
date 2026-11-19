// Studio v2 side rail (spec: Frame L2, Pages). One list; the rail and ⌘K both read it.
export interface NavItem { to: string; icon: string; label: string; guide: string }
export const NAV: NavItem[] = [
  { to: '/', icon: '⌂', label: 'Home', guide: 'r-home' },
  { to: '/chats', icon: '✦', label: 'Workspace', guide: 'r-workspace' },
  { to: '/products', icon: '▣', label: 'Products', guide: 'r-products' },
  { to: '/models', icon: '◈', label: 'Models', guide: 'r-models' },
  { to: '/machines', icon: '▦', label: 'Machines', guide: 'r-machines' },
  { to: '/recipes', icon: '⧉', label: 'Recipes', guide: 'r-recipes' },
  { to: '/settings', icon: '⚙', label: 'Settings', guide: 'r-settings' },
];
