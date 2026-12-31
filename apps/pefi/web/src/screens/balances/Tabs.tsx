import { Link, navigate, usePath } from "platform/ui/router.tsx";

const views = [
  { href: "/balances", name: "Check-in" },
  { href: "/balances/table", name: "Table" },
  { href: "/balances/accounts", name: "Accounts" },
];

/** The three views of Balances: recording a day, all days at once, and the accounts themselves. */
export function Tabs() {
  const path = usePath();
  return (
    <nav class="tabs" aria-label="Balances">
      {views.map((view) => (
        // Going from one to the other isn't a step to go back through.
        <Link key={view.href} href={view.href} aria-current={path === view.href ? "page" : undefined} onFollow={(href) => navigate(href, { replace: true })}>
          {view.name}
        </Link>
      ))}
    </nav>
  );
}
