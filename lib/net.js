import { Agent, WebSocket as Socket, fetch as send } from 'undici';

// Node 26 speaks HTTP/2 by default. Cancelling requests there, which this app does whenever a second model overtakes
// the first, can leave Node copying the same bytes for ever, and the whole server hangs. HTTP/1.1 has no such trouble.
export const agent = new Agent({ allowH2: false });
export const fetch = (url, options = {}) => send(url, { ...options, dispatcher: agent });
export const openSocket = url => new Socket(url, { dispatcher: agent });
