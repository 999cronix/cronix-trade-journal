import { Suspense } from "react";
import { BacktestWorkspace } from "@/components/backtest/backtest-workspace";

export default function BacktestPage() {
  return (
    <Suspense>
      <BacktestWorkspace />
    </Suspense>
  );
}
