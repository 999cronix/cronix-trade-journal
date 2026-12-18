import { useEffect, useRef, useState } from "react";

/** Replay autoplay: one step every 700 ms at 1×, faster by the speed factor. */
export const replayTickMs = (speed: number) => Math.round(700 / speed);

/**
 * The replay's timer, free of React so its timing and cleanup can be tested.
 * `tick` runs once per interval; `onRunning` hears about start/stop (not about `dispose`).
 */
export function createReplayClock(tick: () => void, onRunning: (running: boolean) => void) {
  let timer: ReturnType<typeof setInterval> | null = null;
  const clear = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const clock = {
    running: () => timer !== null,
    start(speed: number) {
      clear();
      timer = setInterval(tick, replayTickMs(speed));
      onRunning(true);
    },
    stop() {
      clear();
      onRunning(false);
    },
    toggle(speed: number) {
      if (timer) clock.stop();
      else clock.start(speed);
    },
    /** A hidden tab must not keep stepping (browsers throttle its timers anyway). */
    onHidden() {
      if (timer) clock.stop();
    },
    /** Unmount: drop the timer without touching React state. */
    dispose: clear,
  };
  return clock;
}

/**
 * Replay play/pause. `tick` is read fresh on every interval, so it may be a new closure each
 * render. Only start/stop re-render the component; the steps themselves do not go through state.
 */
export function useReplayPlayback(tick: () => void, speed: number) {
  const [playing, setPlaying] = useState(false);
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const clockRef = useRef<ReturnType<typeof createReplayClock> | null>(null);
  clockRef.current ??= createReplayClock(
    () => tickRef.current(),
    (running) => setPlaying(running),
  );
  const clock = clockRef.current;

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) clock.onHidden();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clock.dispose();
    };
  }, [clock]);

  return {
    playing,
    /** true while the timer runs (readable inside callbacks without waiting for a render) */
    isRunning: clock.running,
    start: (s: number = speedRef.current) => clock.start(s),
    stop: clock.stop,
    toggle: () => clock.toggle(speedRef.current),
  };
}
