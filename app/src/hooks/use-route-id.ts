import { useRoute } from "expo-router";

export function useRouteId(): string {
  const params = useRoute().params as { id?: string } | undefined;
  return params?.id ?? "";
}
