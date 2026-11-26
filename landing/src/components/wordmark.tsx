interface WordmarkProps {
  className?: string;
}

export function Wordmark({ className }: WordmarkProps) {
  return (
    <svg
      viewBox="0 0 268 100"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="currentColor"
      fillRule="evenodd"
    >
      <path d="M0 0H39A11 11 0 0 1 50 11V39.42A11 11 0 0 1 58 50V89A11 11 0 0 1 47 100H0Z M12 22H38V39H12Z M12 61H46V78H12Z" />
      <path d="M68 100V22A22 22 0 0 1 90 0H108A22 22 0 0 1 130 22V100H118V61H80V100Z M80 22H118V39H80Z" />
      <path d="M140 0H185A11 11 0 0 1 196 11V50A11 11 0 0 1 185 61H184L200 100H187L171 61H152V100H140Z M152 22H184V39H152Z" />
      <path d="M210 0H268V22L226 78H268V100H210V78L252 22H210Z" />
    </svg>
  );
}
