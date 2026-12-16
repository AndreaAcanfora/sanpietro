/** Chat message length, shared by the game client and the server (which imports
 *  this file like racenet.ts): the input field allows this many characters and
 *  the server clips to the same, so a long message is never cut in transit. */
export const CHAT_MAX = 1000;

/** a chat text as the server accepts it: a string, trimmed, at most CHAT_MAX */
export function cleanChatText(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, CHAT_MAX) : '';
}
