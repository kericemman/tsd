"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notices } from "@/components/newsroom-action";
import { NewsroomSignOut } from "@/components/newsroom-signout";
import type { StaffRole } from "@/modules/newsroom/policy";
import { brand } from "@/modules/domain/brand";

type Item = { label: string; href: string; icon: string; roles?: StaffRole[] };
const researchRoles: StaffRole[] = ["super_admin", "editor", "researcher"];
const editorialRoles: StaffRole[] = ["super_admin", "editor", "writer"];

/** What a normal day needs. Everything else waits under "More tools". */
const mainItems: Item[] = [
  { label: "Today", href: "/newsroom/daily", icon: "spark", roles: ["super_admin"] },
  { label: "Stories", href: "/newsroom", icon: "document" },
  { label: "Topics", href: "/newsroom/incoming", icon: "inbox", roles: researchRoles },
  { label: "Opportunities", href: "/newsroom/opportunities", icon: "check", roles: researchRoles },
  { label: "Pictures", href: "/newsroom/media", icon: "picture", roles: editorialRoles },
];
const moreItems: Item[] = [
  {
    label: "Stories in preparation",
    href: "/newsroom/production",
    icon: "pulse",
    roles: researchRoles,
  },
  { label: "Related leads", href: "/newsroom/clusters", icon: "cluster", roles: researchRoles },
  { label: "Reader tips", href: "/newsroom/submissions", icon: "mail", roles: researchRoles },
  {
    label: "People and companies",
    href: "/newsroom/entities",
    icon: "entity",
    roles: researchRoles,
  },
  { label: "News sources", href: "/newsroom/sources", icon: "source", roles: researchRoles },
  { label: "Collection status", href: "/newsroom/collector", icon: "pulse", roles: researchRoles },
  {
    label: "Writing style",
    href: "/newsroom/editorial-voice",
    icon: "document",
    roles: ["super_admin"],
  },
  { label: "Automation", href: "/newsroom/automation", icon: "spark", roles: ["super_admin"] },
  { label: "Payments", href: "/newsroom/premium", icon: "check", roles: ["super_admin"] },
];

function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    plus: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
    document: (
      <>
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v5h4M9 12h6M9 16h6" />
      </>
    ),
    check: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="m8 12 2.5 2.5L16 9" />
      </>
    ),
    inbox: (
      <>
        <path d="M4 4h16l2 11v5H2v-5z" />
        <path d="M2 15h6l2 3h4l2-3h6" />
      </>
    ),
    cluster: (
      <>
        <circle cx="6" cy="7" r="2" />
        <circle cx="18" cy="7" r="2" />
        <circle cx="12" cy="18" r="2" />
        <path d="M8 8l3 8m5-8-3 8M8 7h8" />
      </>
    ),
    source: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
      </>
    ),
    entity: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 3-7 8-7s8 3 8 7" />
      </>
    ),
    picture: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="1" />
        <path d="m3 16 5-5 5 5 3-3 5 5M16 9h.01" />
      </>
    ),
    spark: (
      <>
        <path d="m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" />
      </>
    ),
    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m4 7 8 6 8-6" />
      </>
    ),
    pulse: (
      <>
        <path d="M2 12h5l3-7 4 14 3-7h5" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function AdminShell({
  actor,
  waiting,
  children,
}: {
  actor: { name: string; role: StaffRole };
  /** Stories at the approval step. */
  waiting: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (mobileMenu.current) mobileMenu.current.open = false;
  }, [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (
        (event instanceof KeyboardEvent && event.key === "Escape") ||
        (event instanceof MouseEvent && !mobileMenu.current?.contains(event.target as Node))
      ) {
        if (mobileMenu.current) mobileMenu.current.open = false;
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const allowed = (item: Item) => !item.roles || item.roles.includes(actor.role);
  const active = (item: Item) =>
    item.href === "/newsroom"
      ? pathname === "/newsroom" || pathname.startsWith("/newsroom/story/")
      : pathname === item.href || pathname.startsWith(`${item.href}/`);
  const tools = moreItems.filter(allowed);
  const home = actor.role === "super_admin" ? "/newsroom/daily" : "/newsroom";

  const navLink = (item: Item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={active(item) ? "page" : undefined}
      onClick={() => {
        if (mobileMenu.current) mobileMenu.current.open = false;
      }}
    >
      <Icon name={item.icon} />
      <span>{item.label}</span>
      {item.href === "/newsroom" && waiting > 0 && (
        <span className="admin-count">
          {waiting}
          <span className="sr-only"> need approval</span>
        </span>
      )}
    </Link>
  );
  const menu = (
    <>
      {editorialRoles.includes(actor.role) && (
        <Link className="nr-button nr-button-primary admin-new" href="/newsroom/new">
          <Icon name="plus" /> New story
        </Link>
      )}
      <div className="admin-links">{mainItems.filter(allowed).map(navLink)}</div>
      {tools.length > 0 && (
        <details className="admin-more" key={pathname} open={tools.some(active) || undefined}>
          <summary>More tools</summary>
          <div className="admin-links">{tools.map(navLink)}</div>
        </details>
      )}
      <div className="admin-account">
        <p>
          <strong>{actor.name}</strong>
          <span>{actor.role === "super_admin" ? "Owner" : actor.role.replaceAll("_", " ")}</span>
        </p>
        <Link href="/" target="_blank" rel="noopener noreferrer">
          View the website
        </Link>
        <NewsroomSignOut />
      </div>
    </>
  );
  const logo = (
    <Link href={home} className="admin-logo" aria-label={`${brand.name} newsroom`}>
      <Image
        src={brand.assets.primary}
        alt={brand.name}
        width={2400}
        height={430}
        priority
        unoptimized
      />
    </Link>
  );
  return (
    <div className="admin-app">
      <a className="skip-link" href="#admin-content">
        Skip to newsroom content
      </a>
      <aside className="admin-sidebar">
        {logo}
        <nav aria-label="Newsroom">{menu}</nav>
      </aside>
      <header className="admin-bar">
        {logo}
        <details
          ref={mobileMenu}
          className="admin-mobile-menu"
          onToggle={(event) => setMenuOpen(event.currentTarget.open)}
        >
          <summary>{menuOpen ? "Close" : "Menu"}</summary>
          <nav aria-label="Newsroom menu">{menu}</nav>
        </details>
      </header>
      <div id="admin-content" className="admin-content">
        {children}
      </div>
      <Notices />
    </div>
  );
}
