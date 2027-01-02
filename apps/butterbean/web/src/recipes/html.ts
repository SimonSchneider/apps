import { decode } from "platform/html.ts";

const lineBreak = /<(?:br|\/p|\/li|\/div|\/h[1-6])\b[^<>]*>/gi;
const tag = /<\/?(?:a|b|strong|i|em|u|small|span|font|p|div|ul|ol|li|h[1-6])(?:\s[^<>]*)?\/?>/gi;

/**
 * Turns text with bits of HTML in it into plain text: "&ouml;" becomes ö, a
 * <br> a new line, and other tags go. The server's plainText does the same for
 * recipes that were imported before the app did this, and testdata/html.json
 * holds cases for both.
 */
export function plainText(text: string): string {
  // Some codes are escaped twice.
  return decode(decode(text)).replace(lineBreak, "\n").replace(tag, "").replace(/[\u00a0\u2002\u2003\u2009]/g, " ").replace(/\u00ad/g, "");
}
