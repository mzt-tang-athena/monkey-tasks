import * as React from "react";
import { TextInput as NativeTextInput, type TextInputProps } from "react-native";
import { useSelfFocus } from "./use-self-focus";

type Field = React.ComponentRef<typeof NativeTextInput>;
type Props = TextInputProps & { ref?: React.Ref<Field> };

export function TextInput({ ref, value, onChangeText, ...input }: Props) {
  const field = React.useRef<Field>(null);
  React.useImperativeHandle(ref, () => field.current as Field, []);
  const selfFocus = useSelfFocus(field, input);
  const [typed, setTyped] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTyped(null);
  }, [typed]);
  return (
    <NativeTextInput
      {...input}
      {...selfFocus}
      ref={field}
      value={value == null ? value : (typed ?? value)}
      onChangeText={(text) => {
        setTyped(text);
        onChangeText?.(text);
      }}
    />
  );
}
