import Link from "next/link";
import { requireAdmin } from "@/lib/db/admin-auth";
import { signOut } from "../login/actions";

const NAV = [
  { href: "/admin/questions", label: "Questions asked" },
  { href: "/admin/followups", label: "Expert follow-up" },
  { href: "/admin/complaints", label: "Complaints" },
  { href: "/admin/cards", label: "All cards" },
  { href: "/admin/cards?type=disease", label: "Disease / pest" },
  { href: "/admin/cards?type=scheme", label: "Schemes" },
  { href: "/admin/cards?type=faq", label: "FAQ items" },
  { href: "/admin/cards?type=decision_tree", label: "Decision trees" },
  { href: "/admin/registry", label: "Pesticide registry" },
  { href: "/admin/lexicon", label: "Lexicon" },
  { href: "/admin/import", label: "Import content" },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const { email } = await requireAdmin();
  return (
    <div className="flex min-h-full flex-1 flex-col bg-stone-100 text-lg">
      <header className="bg-green-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/admin/cards" className="text-2xl font-bold">
            Content admin
          </Link>
          <span className="ml-auto text-base opacity-90">{email}</span>
          <form action={signOut}>
            <button className="rounded-lg border-2 border-white/70 px-3 py-1 text-base font-semibold hover:bg-white/10">
              Sign out
            </button>
          </form>
        </div>
        <nav className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pb-3">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="rounded-lg bg-white/10 px-3 py-2 font-semibold hover:bg-white/20">
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-4">{children}</main>
    </div>
  );
}
