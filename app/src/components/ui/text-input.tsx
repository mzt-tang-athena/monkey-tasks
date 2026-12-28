import * as React from "react";
import { TextInput as NativeTextInput, type TextInputProps } from "react-native";

type Ref = React.Ref<React.ComponentRef<typeof NativeTextInput>>;

export function TextInput({ value, onChangeText, ...input }: TextInputProps & { ref?: Ref }) {
  const [typed, setTyped] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTyped(null);
  }, [typed]);
  return (
    <NativeTextInput
      {...input}
      value={value == null ? value : (typed ?? value)}
      onChangeText={(text) => {
        setTyped(text);
        onChangeText?.(text);
      }}
    />
  );
}
