"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "inline-flex h-[var(--control-h)] max-w-full items-center justify-start overflow-x-auto rounded-md bg-muted p-1 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-full shrink-0 items-center justify-center whitespace-nowrap rounded-sm border-b-2 border-transparent px-3 text-body transition-colors hover:text-foreground focus-ring disabled:cursor-not-allowed disabled:opacity-60 data-[state=active]:border-[var(--focus)] data-[state=active]:bg-[var(--selected-bg)] data-[state=active]:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("mt-2 min-w-0 focus-ring", className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
