const defaultBannedWords = ["fuck", "shit", "bitch", "asshole"];
const shortenedDomains = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl"]);
const repeatedCharacterPattern = /(\S)\1{7,}/iu;
const linkPattern = /(?:https?:\/\/|www\.)[^\s]+/giu;
const ipv4Pattern = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function getConfiguredBannedWords(): string[] {
  const configured = process.env.CHAT_BANNED_WORDS;
  return configured === undefined
    ? defaultBannedWords
    : configured.split(",").map((word) => word.trim()).filter(Boolean);
}

function containsBannedWord(message: string, bannedWords: readonly string[]): boolean {
  return bannedWords.some((word) => {
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_])(?:${escapeRegExp(word)})(?=$|[^\\p{L}\\p{N}_])`,
      "iu",
    );
    return pattern.test(message);
  });
}

function containsSuspiciousLink(message: string): boolean {
  const links = message.match(linkPattern) ?? [];
  if (links.length > 1) {
    return true;
  }

  const link = links[0];
  if (!link) {
    return false;
  }

  try {
    const url = new URL(link.startsWith("www.") ? `https://${link}` : link);
    return shortenedDomains.has(url.hostname.toLowerCase()) || ipv4Pattern.test(url.hostname);
  } catch {
    return true;
  }
}

export function getModerationReason(
  message: string,
  bannedWords: readonly string[] = getConfiguredBannedWords(),
): string | undefined {
  if (containsBannedWord(message, bannedWords)) {
    return "Message contains language that is not allowed.";
  }
  if (repeatedCharacterPattern.test(message)) {
    return "Message contains excessive repeated characters.";
  }
  if (containsSuspiciousLink(message)) {
    return "Message contains a suspicious link.";
  }
  return undefined;
}
