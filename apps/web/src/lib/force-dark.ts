/** Print and export are always dark, whatever theme is on screen. */
export function forceDark(root: Element = document.documentElement) {
  if (root.classList.contains("dark")) return () => {};
  root.classList.add("dark");
  return () => root.classList.remove("dark");
}

/** Switch to the dark theme while the browser prints. Returns the cleanup. */
export function darkWhilePrinting() {
  let restore = () => {};
  const before = () => {
    restore = forceDark();
  };
  const after = () => restore();
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  return () => {
    window.removeEventListener("beforeprint", before);
    window.removeEventListener("afterprint", after);
  };
}
