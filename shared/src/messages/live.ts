/** The first message on every connection. `ballSeq` is the latest ball, so a client knows when it has caught up. */
export interface HelloMessage {
  type: "hello";
  matchId: string;
  ballSeq: number;
}

/** The client's balls do not lead up to the ones that follow: it must forget them and start again. */
export interface ResetMessage {
  type: "reset";
  matchId: string;
}
