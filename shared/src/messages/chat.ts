/** One chat message. The same object goes over REST and WebSocket, as with a ball. */
export interface ChatMessage {
  type: "chat";
  /** Rises with every message. Two sent at the same moment can arrive the other way round, so sort by this. */
  id: number;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  ts: string;
}
