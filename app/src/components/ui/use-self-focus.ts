import * as React from "react";
import { Platform, type TextInputProps } from "react-native";

type FocusProps = Pick<TextInputProps, "autoFocus" | "onFocus" | "onContentSizeChange">;

export function useSelfFocus(
  field: React.RefObject<{ focus: () => void } | null>,
  { autoFocus, onFocus, onContentSizeChange }: FocusProps,
): FocusProps {
  const waiting = React.useRef(autoFocus);
  if (Platform.OS !== "android" || !autoFocus) {
    return { autoFocus, onFocus, onContentSizeChange };
  }
  return {
    autoFocus: false,
    onFocus: (event) => {
      waiting.current = false;
      onFocus?.(event);
    },
    onContentSizeChange: (event) => {
      if (waiting.current) {
        waiting.current = false;
        field.current?.focus();
      }
      onContentSizeChange?.(event);
    },
  };
}
