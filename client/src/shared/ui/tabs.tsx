import { Tabs as TabsPrimitive } from "radix-ui";
import type * as React from "react";
import { cn } from "@/shared/lib/utils";

type TabsLook = "line" | "segmented";

const Tabs = TabsPrimitive.Root;

const LIST_LOOK: Record<TabsLook, string> = {
  line: "gap-1 border-b border-line",
  segmented: "gap-1 rounded-full border border-line bg-surface p-1",
};

const TRIGGER_LOOK: Record<TabsLook, string> = {
  line: "-mb-px h-11 border-b-2 border-transparent px-3 data-active:border-ink sm:h-10",
  segmented: "h-9 rounded-full px-4 data-active:bg-ink data-active:text-page",
};

function TabsList({
  className,
  look = "line",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { look?: TabsLook }) {
  return (
    <TabsPrimitive.List
      data-look={look}
      className={cn("inline-flex items-center", LIST_LOOK[look], className)}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  look = "line",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & { look?: TabsLook }) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 type-ui whitespace-nowrap text-ink-soft transition-colors duration-state ease-standard hover:text-ink data-active:text-ink disabled:text-ink-faint",
        TRIGGER_LOOK[look],
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("flex-1", className)} {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
