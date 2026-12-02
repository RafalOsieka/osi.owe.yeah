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
  | { kind: 'code'; text: string }
  | { kind: 'placeholder'; name: LegalPlaceholder };
</script>

<script setup lang="ts">
// One paragraph or list item of a legal page, by message key. The message may place the
// operator's details (`{name}`, `{business}`, `{nip}`, `{email}`) and the links of the
// authorities, registers and documents it cites (`{dpa}`, `{google}`, `{microsoft}`, `{uodo}`,
// `{ceidg}`, `{privacy}`, `{terms}`, `{licenses}`) by name (`LegalLink`). Cookie names
// (`__Host-…`) are set as code. With `lead`, a list item's lead-in, the part up to its first
// ": ", is set in the title style.
const { keypath, lead = false } = defineProps<{
  keypath: string;
  tag: 'p' | 'li';
  lead?: boolean;
}>();

const { t } = useI18n();

// Each placeholder as a private-use character while the message is cut into parts.
const marker = (index: number) => String.fromCodePoint(0xe000 + index);
const markers = Object.fromEntries(LEGAL_PLACEHOLDERS.map((name, index) => [name, marker(index)]));

/** `text` in parts: placeholders by their marker, cookie names, and the text between. */
function partsOf(text: string): Part[] {
  return text
    .split(/([-]|__Host-[\w-]+)/u)
    .filter((piece) => piece !== '')
    .map((piece): Part => {
      const placeholder = LEGAL_PLACEHOLDERS[(piece.codePointAt(0) ?? 0) - 0xe000];
      if (piece.length === 1 && placeholder) return { kind: 'placeholder', name: placeholder };
      return piece.startsWith('__Host-')
        ? { kind: 'code', text: piece }
        : { kind: 'text', text: piece };
    });
}

const message = computed(() => {
  const text = t(keypath, markers);
  const end = lead ? text.indexOf(': ') : -1;
  if (end < 0) return { lead: [], rest: partsOf(text) };
  return { lead: partsOf(text.slice(0, end + 1)), rest: partsOf(text.slice(end + 1)) };
});

const code = 'rounded-md bg-elevated px-1 py-0.5 font-mono text-sm wrap-anywhere text-highlighted';
</script>

<template>
  <component :is="tag">
    <strong v-if="message.lead.length > 0" class="font-semibold text-highlighted">
      <template v-for="(part, index) in message.lead" :key="index">
        <LegalLink v-if="part.kind === 'placeholder'" :name="part.name" />
        <code v-else-if="part.kind === 'code'" :class="code">{{ part.text }}</code>
        <template v-else>{{ part.text }}</template>
      </template>
    </strong>
    <template v-for="(part, index) in message.rest" :key="index">
      <LegalLink v-if="part.kind === 'placeholder'" :name="part.name" />
      <code v-else-if="part.kind === 'code'" :class="code">{{ part.text }}</code>
      <template v-else>{{ part.text }}</template>
    </template>
  </component>
</template>
