<script lang="ts">
/** What a legal page's message may place by name (`LegalLink`). */
export const LEGAL_PLACEHOLDERS = [
  'name',
  'business',
  'nip',
  'email',
  'dpa',
  'google',
  'microsoft',
  'uodo',
  'ceidg',
  'privacy',
  'terms',
  'licenses',
] as const;
export type LegalPlaceholder = (typeof LEGAL_PLACEHOLDERS)[number];

/** A piece of a message: plain text, a cookie's name (set as code), or a placeholder. */
type Part =
  | { kind: 'text'; text: string }
  | { kind: 'whole'; text: string }
  | { kind: 'code'; text: string; after: string }
  | { kind: 'placeholder'; name: LegalPlaceholder };
</script>

<script setup lang="ts">
// One paragraph or list item of a legal page, by message key. The message may place the
// operator's details (`{name}`, `{business}`, `{nip}`, `{email}`) and the links of the
// authorities, registers and documents it cites (`{dpa}`, `{google}`, `{microsoft}`, `{uodo}`,
// `{ceidg}`, `{privacy}`, `{terms}`, `{licenses}`) by name (`LegalLink`). Cookie names
// (`__Host-…`) are set as code. A cookie name with the punctuation after it, a legal reference
// ("Art. 6(1)(f) GDPR", "art. 6 ust. 1 lit. f RODO"), "read-only" and "e-mail" never break
// inside. With `lead`, a list item's lead-in, the part up to its first ": ", is set in the
// title style.
const { keypath, lead = false } = defineProps<{
  keypath: string;
  tag: 'p' | 'li';
  lead?: boolean;
}>();

const { t } = useI18n();

// Each placeholder as a private-use character while the message is cut into parts.
const marker = (index: number) => String.fromCodePoint(0xe0_00 + index);
const markers = Object.fromEntries(LEGAL_PLACEHOLDERS.map((name, index) => [name, marker(index)]));

// What a message is cut at: a placeholder's marker, a cookie name with the punctuation after
// it, and what must not break inside.
const PIECES =
  /([\uE000-\uE0FF]|__Host-[\w-]+[:,.]?|[Aa]rt\. \d+(?:\(\w+\))*(?: (?:ust\. \d+|lit\. [a-z]))*(?: (?:GDPR|RODO))?|read-only|e-mail)/u;

const PIECE = new RegExp(`^${PIECES.source}$`, 'u');

/** `text` in parts: placeholders by their marker, cookie names, unbreakable pieces, and the rest. */
function partsOf(text: string): Array<Part> {
  return text
    .split(PIECES)
    .filter((piece) => piece !== '')
    .map((piece): Part => {
      if (!PIECE.test(piece)) {
        return { kind: 'text', text: piece };
      }
      const placeholder = LEGAL_PLACEHOLDERS[(piece.codePointAt(0) ?? 0) - 0xe0_00];
      if (piece.length === 1 && placeholder) {
        return { kind: 'placeholder', name: placeholder };
      }
      if (piece.startsWith('__Host-')) {
        const after = /[:,.]$/.test(piece) ? piece.slice(-1) : '';
        return { kind: 'code', text: piece.slice(0, piece.length - after.length), after };
      }
      return { kind: 'whole', text: piece };
    });
}

const message = computed(() => {
  const text = t(keypath, markers);
  const end = lead ? text.indexOf(': ') : -1;
  if (end < 0) {
    return { lead: [], rest: partsOf(text) };
  }
  return { lead: partsOf(text.slice(0, end + 1)), rest: partsOf(text.slice(end + 1)) };
});

// Regular weight even in a bold lead-in; the punctuation after it sits right against it (an
// element, so no space comes between them).
const code = 'rounded-md bg-elevated px-1 py-0.5 font-mono text-sm font-normal text-highlighted';
</script>

<template>
  <component :is="tag">
    <strong v-if="message.lead.length > 0" class="font-semibold text-highlighted">
      <template v-for="(part, index) in message.lead" :key="index">
        <LegalLink v-if="part.kind === 'placeholder'" :name="part.name" />
        <span v-else-if="part.kind === 'code'" class="whitespace-nowrap">
          <code :class="code">{{ part.text }}</code>
          <span>{{ part.after }}</span>
        </span>
        <span v-else-if="part.kind === 'whole'" class="whitespace-nowrap">{{ part.text }}</span>
        <template v-else>{{ part.text }}</template>
      </template>
    </strong>
    <template v-for="(part, index) in message.rest" :key="index">
      <LegalLink v-if="part.kind === 'placeholder'" :name="part.name" />
      <span v-else-if="part.kind === 'code'" class="whitespace-nowrap">
        <code :class="code">{{ part.text }}</code>
        <span>{{ part.after }}</span>
      </span>
      <span v-else-if="part.kind === 'whole'" class="whitespace-nowrap">{{ part.text }}</span>
      <template v-else>{{ part.text }}</template>
    </template>
  </component>
</template>
