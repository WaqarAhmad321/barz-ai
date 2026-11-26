import { Link } from "react-router";
import { AvatarMenu } from "@/shared/shell/avatar-menu";
import { Wordmark } from "@/shared/shell/wordmark";

export function PhoneTopBar() {
  return (
    <header className="sticky top-0 z-20 flex h-topbar-phone items-center justify-between border-b border-line bg-page/95 px-4 md:hidden">
      <Link to="/" aria-label="BARZ AI, your studio" className="flex min-h-11 items-center">
        <Wordmark className="h-5" label="BARZ" />
      </Link>
      <AvatarMenu />
    </header>
  );
}
