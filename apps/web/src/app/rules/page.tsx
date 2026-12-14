import { Suspense } from "react";
import { Rulebook } from "@/components/rulebook";

export default function RulesPage() {
  return (
    <Suspense>
      <Rulebook />
    </Suspense>
  );
}
