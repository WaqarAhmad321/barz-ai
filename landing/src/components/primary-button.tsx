import type { ReactNode } from "react";

interface PrimaryButtonProps {
  children: ReactNode;
  className?: string;
}

export function PrimaryButton({ children, className = "" }: PrimaryButtonProps) {
  return (
    <button
      type="submit"
      className={`ui inline-flex h-12 w-full shrink-0 items-center justify-center rounded-full bg-kashi px-7 text-kashi-ink transition-colors duration-150 hover:bg-kashi-hover active:bg-kashi-press md:h-[52px] md:w-auto ${className}`}
    >
      {children}
    </button>
  );
}
