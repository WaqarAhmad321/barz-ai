export const fieldClass = [
  "w-full min-w-0 rounded-sm border border-control bg-surface px-3 text-base text-ink sm:text-[14px]",
  "transition-colors duration-micro ease-standard placeholder:text-ink-faint",
  "hover:border-ink-soft focus-visible:border-ink",
  "aria-invalid:border-danger",
  "disabled:cursor-not-allowed disabled:bg-raised disabled:text-ink-faint",
].join(" ");

// A native <select> sized like Input and the Radix Select trigger (44px touch, 36px from sm).
export const nativeSelectClass = `${fieldClass} h-11 sm:h-9`;
