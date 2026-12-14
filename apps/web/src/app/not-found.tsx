import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Unknown route: name the problem and give one way back. */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 p-6 pt-16">
      <h1 className="text-title">Page not found</h1>
      <p className="text-body text-muted-foreground">
        There is nothing at this address. It may have moved, or the link may be mistyped.
      </p>
      <div>
        <Button asChild>
          <Link href="/">Back to Dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
