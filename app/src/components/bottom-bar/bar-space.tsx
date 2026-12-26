import * as React from "react";

type BarSpace = {
  /** The bar's height, its safe-area band included, in points. */
  height: number;
  /** Reports the bar's layout height. */
  report: (height: number) => void;
  startStep: () => void;
  endStep: () => boolean;
};

const BarSpaceContext = React.createContext<BarSpace | null>(null);

/**
 * Shares the bottom bar's height with a layer that sits above the
 * screen. The bar lives inside a screen, so a window-wide overlay
 * cannot read it in tree order. This provider holds the one number
 * both sides use.
 */
export function BarSpaceProvider({ children }: { children: React.ReactNode }) {
  const [height, setHeight] = React.useState(0);
  const report = React.useCallback((next: number) => {
    if (next > 0) {
      setHeight(next);
    }
  }, []);
  const stepping = React.useRef(false);
  const startStep = React.useCallback(() => {
    stepping.current = true;
  }, []);
  const endStep = React.useCallback(() => {
    const stepped = stepping.current;
    stepping.current = false;
    return stepped;
  }, []);
  const value = React.useMemo(
    () => ({ height, report, startStep, endStep }),
    [height, report, startStep, endStep],
  );
  return (
    <BarSpaceContext.Provider value={value}>
      {children}
    </BarSpaceContext.Provider>
  );
}

/** The bar's published height, or null above no provider. */
export function useBarSpace(): BarSpace | null {
  return React.useContext(BarSpaceContext);
}
