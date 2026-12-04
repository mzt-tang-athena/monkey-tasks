import JournalScreen from "@/features/journal/journal-screen";

/** The Journal tab. The page writes where it sits, so the route hands
    the screen no dock and the screen draws the bar's Add itself. */
export default function JournalRoute() {
  return <JournalScreen />;
}
