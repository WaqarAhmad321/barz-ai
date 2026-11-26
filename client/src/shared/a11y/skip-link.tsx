export function SkipLink({ targetId, label }: { targetId: string; label: string }) {
  return (
    <a
      href={`#${targetId}`}
      onClick={(event) => {
        const target = document.getElementById(targetId);
        if (target === null) {
          return;
        }
        event.preventDefault();
        if (!target.hasAttribute("tabindex")) {
          target.setAttribute("tabindex", "-1");
        }
        target.focus();
      }}
      className="fixed top-2 left-2 z-50 -translate-y-24 rounded-sm bg-ink px-4 py-2.5 type-ui text-page focus:translate-y-0"
    >
      {label}
    </a>
  );
}
