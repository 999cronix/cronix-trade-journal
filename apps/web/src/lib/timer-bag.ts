/** setTimeout callbacks that can all be dropped at once, e.g. when the component unmounts. */
export function createTimerBag() {
  const pending = new Set<ReturnType<typeof setTimeout>>();
  return {
    later(fn: () => void, ms = 0) {
      const id = setTimeout(() => {
        pending.delete(id);
        fn();
      }, ms);
      pending.add(id);
    },
    clear() {
      for (const id of pending) clearTimeout(id);
      pending.clear();
    },
    size: () => pending.size,
  };
}
