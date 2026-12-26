import { useMatchStream } from "./live/useMatchStream.js";
import { MatchScreen } from "./match/MatchScreen.js";

/** The match that never stops (PRD). */
const MATCH_ID = "demo";

export function App() {
  return <MatchScreen state={useMatchStream(MATCH_ID)} />;
}
