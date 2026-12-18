// Sections of the console: one route each, shown as tiles on the home page and
// in the header menu.
export interface ConsoleSection {
  href: string;
  label: string;
  icon: string;
  description: string;
}

export const SECTIONS: ConsoleSection[] = [
  { href: '/deliveries', label: 'Deliveries', icon: '🚚', description: 'Orders by date: collect payments, mark delivered, add cash or Venmo orders' },
  { href: '/pos', label: 'Point of Sale', icon: '💳', description: 'Sell at the stand with the card reader' },
  { href: '/customers', label: 'Customers', icon: '👥', description: 'Customer list' },
  { href: '/revenue', label: 'Revenue', icon: '📈', description: 'Sales and payouts over time' },
  { href: '/web-analytics', label: 'Web Analytics', icon: '📊', description: 'Website traffic' },
  { href: '/settings', label: 'Settings', icon: '⚙️', description: 'Breads, prices, holiday mode and site content' },
];
