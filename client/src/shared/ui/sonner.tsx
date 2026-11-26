import { CircleCheck, Info, LoaderCircle, OctagonAlert, TriangleAlert } from "lucide-react";
import { Toaster as Sonner, type ToasterProps as SonnerProps } from "sonner";

const MAX_VISIBLE_TOASTS = 3;
const ICON_CLASS = "size-5";

type ToasterProps = Pick<SonnerProps, "position" | "offset" | "mobileOffset"> & {
  theme: "light" | "dark";
};

function Toaster({ theme, ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      visibleToasts={MAX_VISIBLE_TOASTS}
      closeButton
      containerAriaLabel="Notifications"
      icons={{
        success: (
          <CircleCheck className={`${ICON_CLASS} text-success`} strokeWidth={1.75} aria-hidden />
        ),
        info: <Info className={`${ICON_CLASS} text-ink-soft`} strokeWidth={1.75} aria-hidden />,
        warning: (
          <TriangleAlert className={`${ICON_CLASS} text-warning`} strokeWidth={1.75} aria-hidden />
        ),
        error: (
          <OctagonAlert className={`${ICON_CLASS} text-danger`} strokeWidth={1.75} aria-hidden />
        ),
        loading: (
          <LoaderCircle className={`${ICON_CLASS} animate-spin text-ink-soft`} aria-hidden />
        ),
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-full items-start gap-3 rounded-md border border-line bg-surface p-4 text-ink shadow-float sm:w-[360px]",
          title: "type-ui text-ink",
          description: "type-body text-ink-soft",
          actionButton:
            "ml-auto h-8 shrink-0 rounded-sm border border-control bg-surface px-3 type-ui text-ink hover:bg-raised",
          cancelButton: "h-8 shrink-0 rounded-sm px-3 type-ui text-ink-soft hover:bg-raised",
          closeButton:
            "absolute! top-2! right-2! left-auto! size-7! rounded-sm! border-0! bg-transparent! text-ink-soft! hover:bg-raised!",
          icon: "mt-px shrink-0",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
