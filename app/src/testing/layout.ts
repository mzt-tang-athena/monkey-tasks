// jsdom lays out nothing. A component test that needs a size or a
// position sets it here, where React Native Web reads it.
import { act } from "@testing-library/react";

/**
 * The window size `useWindowDimensions` reports. React Native Web
 * reads the root element's client size and updates on `resize`.
 */
export function setWindowSize(width: number, height: number): void {
  const root = document.documentElement;
  Object.defineProperty(root, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(root, "clientHeight", { configurable: true, value: height });
  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
}

type Box = { x: number; y: number; width: number; height: number };

export function fireLayout(element: HTMLElement, layout: Box): void {
  const handler = (element as unknown as {
    __reactLayoutHandler?: (event: unknown) => void;
  }).__reactLayoutHandler;
  act(() => {
    handler?.({ nativeEvent: { layout } });
  });
}

/** The box `measureInWindow` and `onLayout` report for an element. */
export function placeBox(element: HTMLElement, box: Box): void {
  Object.defineProperty(element, "offsetWidth", { configurable: true, value: box.width });
  Object.defineProperty(element, "offsetHeight", { configurable: true, value: box.height });
  element.getBoundingClientRect = () =>
    ({
      left: box.x,
      top: box.y,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      right: box.x + box.width,
      bottom: box.y + box.height,
      toJSON: () => box,
    }) as DOMRect;
}
