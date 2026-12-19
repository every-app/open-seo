import { Link } from "@tanstack/react-router";
import { CaretDownIcon, GearSixIcon } from "@phosphor-icons/react";
import { ThemePreferenceDropdownItems } from "@/client/components/ThemePreferenceMenuItems";
import { cn } from "cn";
import { btnClass } from "@/client/components/optic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { signOutAndRedirect } from "@/lib/auth-client";

// Shared account menu for onboarding and standalone plan pages.
export function PlanPageAccountMenu({ email }: { email: string | undefined }) {
  if (!email) return null;

  return (
    <div className="o-auth-account">
      <DropdownMenu>
        {/* The account's initial, quiet beside the lockup and the card; the
            menu opens on the full address. The address stays out of the
            trigger's attributes, which the analytics mask doesn't cover. */}
        <DropdownMenuTrigger
          className={cn(btnClass("quiet"), "o-auth-account-btn")}
          aria-label="Open account menu"
        >
          <span className="o-auth-initial" aria-hidden data-ph-mask>
            {email.trim().charAt(0).toUpperCase()}
          </span>
          <CaretDownIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="truncate" data-ph-mask>
              <span className="block text-xs font-normal text-(--o-ink-3)">
                Signed in as
              </span>
              {email}
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuItem render={<Link to="/settings" />}>
            <GearSixIcon /> Settings
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <ThemePreferenceDropdownItems />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => signOutAndRedirect()}
          >
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
