import { describe, expect, it } from "vitest";
import { forceDark } from "@/lib/force-dark";

const element = (...initial: string[]) => {
  const names = new Set(initial);
  return {
    names,
    root: {
      classList: {
        contains: (n: string) => names.has(n),
        add: (n: string) => names.add(n),
        remove: (n: string) => names.delete(n),
      },
    } as unknown as Element,
  };
};

describe("forceDark", () => {
  it("switches a light page to dark and back", () => {
    const { names, root } = element();
    const restore = forceDark(root);
    expect(names.has("dark")).toBe(true);
    restore();
    expect(names.has("dark")).toBe(false);
  });
  it("leaves a dark page dark", () => {
    const { names, root } = element("dark");
    forceDark(root)();
    expect(names.has("dark")).toBe(true);
  });
});
