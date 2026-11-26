export const scrimClass =
  "fixed inset-0 z-50 bg-scrim data-open:animate-in data-open:fade-in-0 data-open:duration-240 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-170";

export const floatingSurfaceClass =
  "z-50 rounded-md border border-line bg-surface text-ink shadow-float data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:duration-240 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-closed:duration-170";

export const menuItemClass = [
  "relative flex min-h-9 cursor-default items-center gap-2.5 rounded-sm px-2.5 py-1.5 type-ui text-ink select-none",
  "focus-visible:outline-offset-[-2px] data-highlighted:bg-raised",
  "data-disabled:pointer-events-none data-disabled:text-ink-faint",
  "data-[variant=destructive]:text-danger",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-ink-soft",
].join(" ");

export const menuLabelClass = "px-2.5 py-1.5 type-label";
export const menuSeparatorClass = "-mx-1 my-1 h-px bg-line";
