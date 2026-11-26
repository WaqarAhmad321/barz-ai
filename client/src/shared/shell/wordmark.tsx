import { cn } from "@/shared/lib/utils";

export function Wordmark({ className, label = "BARZ" }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 268 100"
      role="img"
      aria-label={label}
      className={cn("h-5 w-auto shrink-0 text-ink", className)}
    >
      <g fill="currentColor" fillRule="evenodd">
        <path d="M0 0H39A11 11 0 0 1 50 11V39.42A11 11 0 0 1 58 50V89A11 11 0 0 1 47 100H0Z M12 22H38V39H12Z M12 61H46V78H12Z" />
        <path d="M68 100V22A22 22 0 0 1 90 0H108A22 22 0 0 1 130 22V100H118V61H80V100Z M80 22H118V39H80Z" />
        <path d="M140 0H185A11 11 0 0 1 196 11V50A11 11 0 0 1 185 61H184L200 100H187L171 61H152V100H140Z M152 22H184V39H152Z" />
        <path d="M210 0H268V22L226 78H268V100H210V78L252 22H210Z" />
      </g>
    </svg>
  );
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/favicon.svg"
      alt=""
      width={32}
      height={32}
      className={cn("size-8 shrink-0 rounded-sm", className)}
    />
  );
}
