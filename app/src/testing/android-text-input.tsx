import * as React from "react";
import { act, screen } from "@testing-library/react";
import type { TextInputProps } from "react-native";

type Key = { text: string; count: number };

class NativeField {
  text: string;
  start: number;
  end: number;
  count = 0;
  waiting: Key[] = [];

  constructor(text: string) {
    this.text = text;
    this.start = text.length;
    this.end = text.length;
  }

  edit(from: number, to: number, inserted: string) {
    this.text = this.text.slice(0, from) + inserted + this.text.slice(to);
    this.start = from + inserted.length;
    this.end = this.start;
    this.count += 1;
    this.waiting.push({ text: this.text, count: this.count });
  }

  write(next: string, count: number) {
    if (count < this.count) {
      return;
    }
    const before = this.text.length;
    const scaled = (at: number) =>
      before === 0 ? next.length : Math.floor((at * next.length) / before);
    this.start = scaled(this.start);
    this.end = scaled(this.end);
    this.text = next;
  }
}

type Mounted = { native: NativeField; report: (key: Key) => void };
const fields = new WeakMap<Element, React.RefObject<Mounted | null>>();

export function AndroidTextInput({
  value,
  defaultValue,
  onChangeText,
  placeholder,
  "aria-label": ariaLabel,
  accessibilityLabel,
}: TextInputProps) {
  const [native] = React.useState(() => new NativeField(value ?? defaultValue ?? ""));
  const [lastNativeText, setLastNativeText] = React.useState(value);
  const [count, setCount] = React.useState(0);
  const mounted = React.useRef<Mounted | null>(null);

  React.useLayoutEffect(() => {
    if (typeof value === "string" && lastNativeText !== value) {
      native.write(value, count);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLastNativeText(value);
    }
  }, [native, value, lastNativeText, count]);

  React.useLayoutEffect(() => {
    mounted.current = {
      native,
      report: (key) => {
        onChangeText?.(key.text);
        setLastNativeText(key.text);
        setCount(key.count);
      },
    };
  });

  return (
    <textarea
      ref={(node) => {
        if (node != null) {
          fields.set(node, mounted);
        }
      }}
      aria-label={ariaLabel ?? accessibilityLabel}
      placeholder={placeholder}
    />
  );
}

export function androidField(name: string) {
  const node = screen.queryByRole("textbox", { name }) ?? screen.getByPlaceholderText(name);
  const mounted = () => {
    const field = fields.get(node)?.current;
    if (field == null) {
      throw new Error(`${name} is not a native field`);
    }
    return field;
  };
  const { native } = mounted();
  const deliver = () => {
    for (const key of native.waiting.splice(0)) {
      act(() => mounted().report(key));
    }
  };
  const press = (letters: string) => {
    for (const letter of letters) {
      native.edit(native.start, native.end, letter);
    }
  };
  const edit = (from: number, to: number, text: string) => {
    native.edit(from, to, text);
    deliver();
  };
  return {
    text: () => native.text,
    cursor: () => native.start,
    tap: (at: number) => {
      native.start = at;
      native.end = at;
    },
    select: (start: number, end: number) => {
      native.start = start;
      native.end = end;
    },
    type: (letters: string) => {
      for (const letter of letters) {
        press(letter);
        deliver();
      }
    },
    typeAhead: (letters: string) => {
      press(letters);
      deliver();
    },
    paste: (text: string) => edit(native.start, native.end, text),
    suggest: edit,
    backspace: () =>
      edit(
        native.start === native.end ? Math.max(0, native.start - 1) : native.start,
        native.end,
        "",
      ),
  };
}
