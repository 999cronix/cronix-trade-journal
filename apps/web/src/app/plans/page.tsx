import { Suspense } from "react";
import { PlansWorkspace } from "@/components/plans/plans-workspace";

export default function PlansPage() {
  return (
    <Suspense>
      <PlansWorkspace />
    </Suspense>
  );
}
