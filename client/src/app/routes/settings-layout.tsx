import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet } from "react-router";
import { whatsappStatusQuery } from "@/features/whatsapp/api/whatsapp-api";
import { cn } from "@/shared/lib/utils";

const ACCOUNT_SECTIONS = [
  { to: "/settings/account", label: "Account" },
  { to: "/settings/sessions", label: "Sessions" },
] as const;
const WHATSAPP_SECTION = { to: "/settings/whatsapp", label: "WhatsApp" } as const;
const APPEARANCE_SECTION = { to: "/settings/appearance", label: "Appearance" } as const;

export function SettingsLayout() {
  // The WhatsApp section exists only when the server has WhatsApp turned on.
  const whatsapp = useQuery(whatsappStatusQuery);
  const sections = [
    ...ACCOUNT_SECTIONS,
    ...(whatsapp.data?.enabled === true ? [WHATSAPP_SECTION] : []),
    APPEARANCE_SECTION,
  ];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[200px_minmax(0,1fr)] md:gap-12">
      <nav aria-label="Settings" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <p className="mb-3 hidden type-label md:block">Settings</p>
        <ul className="flex gap-1 md:flex-col">
          {sections.map((section) => (
            <li key={section.to}>
              <NavLink
                to={section.to}
                className={({ isActive }) =>
                  cn(
                    "flex min-h-11 items-center rounded-sm px-3 type-ui whitespace-nowrap text-ink-soft transition-colors duration-micro hover:bg-raised hover:text-ink",
                    isActive && "bg-raised text-ink",
                  )
                }
              >
                {section.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  );
}
