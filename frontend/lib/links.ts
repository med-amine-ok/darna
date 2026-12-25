/** Finds the web links of a message, so they can be clicked. */

export interface TextPart {
  text: string;
  /** Set when this part is a link: always http(s), safe to put in an href. */
  href?: string;
}

// "https://...", "www...." and bare names with a common ending ("bladus.dz/fr"). The first group is the
// character before the link: a letter, "@" or "." there means an email address or the middle of a word.
// (No lookbehind: older Safari versions refuse the whole script.)
const LINK =
  /(^|[^\w@./-])((?:https?:\/\/|www\.)[^\s<>"]+|(?:[a-z0-9-]+\.)+(?:com|net|org|dz|fr|io|app|dev|info)(?![\w@-]|\.\w)(?:[/?#][^\s<>"]*)?)/gi;

/** Drops the punctuation of the sentence around a link; a closing bracket stays when the link opened it. */
function trimEnd(link: string): string {
  for (;;) {
    const last = link.at(-1) ?? "";
    const unopened = last === ")" && link.split(")").length > link.split("(").length;
    if (!unopened && !".,;:!?'\u00bb\u201d\u2019\u060c\u061b\u061f]}".includes(last)) return link;
    if (!last) return link;
    link = link.slice(0, -1);
  }
}

function hrefOf(link: string): string | null {
  // Masked digits (BR-MSG-01): the real address is unknown.
  if (link.includes("*")) return null;
  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);
    // "https://bank.com@evil.com" opens evil.com: never make that clickable.
    if (url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let done = 0;
  for (const match of text.matchAll(LINK)) {
    const start = match.index + match[1].length;
    const link = trimEnd(match[2]);
    const href = hrefOf(link);
    if (!href) continue;
    if (start > done) parts.push({ text: text.slice(done, start) });
    parts.push({ text: link, href });
    done = start + link.length;
  }
  if (done < text.length) parts.push({ text: text.slice(done) });
  return parts;
}
