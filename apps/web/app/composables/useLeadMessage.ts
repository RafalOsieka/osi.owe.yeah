/** A message in two parts: its lead, what happened, and the rest, which says why or what next. */
export type LeadMessage = { lead: string; rest: string };

/**
 * Translates a message split after its lead, the part up to its first ": " or ". " (all of it
 * without either), so a Notice or a list item can set what happened apart from the rest. The
 * split is found before the `params` go in, so a name or title with a colon or full stop in it
 * never moves it. `count` picks the plural form, as `t` takes it.
 */
export function useLeadMessage() {
  const { t } = useI18n();

  return (keypath: string, params: Record<string, string> = {}, count?: number): LeadMessage => {
    // Each param as a private-use character while the message is split.
    const names = Object.keys(params);
    const marker = (index: number) => String.fromCodePoint(0xe000 + index);
    const marked = Object.fromEntries(names.map((name, index) => [name, marker(index)]));
    const text =
      count === undefined
        ? t(keypath, marked)
        : t(keypath, { ...marked, count: String(count) }, count);
    const fill = (part: string) =>
      names.reduce(
        (filled, name, index) => filled.replaceAll(marker(index), params[name] ?? ''),
        part,
      );
    const end = /[:.]\s/.exec(text);
    if (!end) return { lead: fill(text), rest: '' };
    return {
      lead: fill(text.slice(0, end.index + 1)),
      rest: fill(text.slice(end.index + 1).trimStart()),
    };
  };
}
