import * as React from "react";
import { BackHandler, Platform } from "react-native";
import { router, useIsFocused, useNavigation, usePreventRemove } from "expo-router";
import { useStableCallback } from "@/hooks/use-stable-callback";

const BACK_ACTIONS = new Set(["GO_BACK", "POP", "RESET"]);
const OPEN_ACTION = "POP_TO";

export function closeEditor(): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/inbox");
  }
}

export function useBackSaves({
  changed,
  save,
}: {
  changed: boolean;
  save: () => Promise<boolean>;
}): { leave: () => void; leaveAfter: (write: () => Promise<boolean>) => void } {
  const navigation = useNavigation();
  const focused = useIsFocused();
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const goAfter = useStableCallback(async (write: () => Promise<boolean>, go: () => void) => {
    if ((await write()) && mounted.current && navigation.isFocused()) {
      go();
    }
  });

  const letGo = usePreventRemove(changed, ({ data, repeat }) => {
    if (BACK_ACTIONS.has(data.action.type)) {
      void goAfter(save, repeat);
      return;
    }
    if (data.action.type === OPEN_ACTION) {
      void save();
    }
    repeat();
  });

  const backOutOfTheApp = useStableCallback(() => {
    if (router.canGoBack()) {
      return false;
    }
    void goAfter(save, () => BackHandler.exitApp());
    return true;
  });
  React.useEffect(() => {
    if (Platform.OS === "web" || !changed || !focused) {
      return;
    }
    const subscription = BackHandler.addEventListener("hardwareBackPress", backOutOfTheApp);
    return () => subscription.remove();
  }, [backOutOfTheApp, changed, focused]);

  const leave = () => {
    letGo();
    closeEditor();
  };
  return { leave, leaveAfter: (write) => void goAfter(write, leave) };
}
