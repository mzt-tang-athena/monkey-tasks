import * as React from "react";
import { timeLine } from "@/lib/journal/format";

/** The local clock as the note writes it, ticking on the minute. */
export function useClock(): string {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const at = new Date();
      setNow(at);
      // Wake just after the next minute, so the rail never shows a
      // minute that has already gone.
      const rest = 60_000 - (at.getSeconds() * 1000 + at.getMilliseconds());
      timer = setTimeout(tick, rest + 20);
    };
    const at = new Date();
    timer = setTimeout(
      tick,
      60_000 - (at.getSeconds() * 1000 + at.getMilliseconds()) + 20,
    );
    return () => clearTimeout(timer);
  }, []);
  return timeLine(now);
}
