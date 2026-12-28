// https://eslint.nuxt.com
import withNuxt from './apps/web/.nuxt/eslint.config.mjs';
import prettier from 'eslint-config-prettier';
import oxlint from 'eslint-plugin-oxlint';
import vueA11y from 'eslint-plugin-vuejs-accessibility';
import vueI18n from '@intlify/eslint-plugin-vue-i18n';
import tsParser from '@typescript-eslint/parser';
import betterTailwind from 'eslint-plugin-better-tailwindcss';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import viteConfig from './vite.config.ts';

// The utilities a colour class can start with, after any variants (`dark:`, `hover:`, ...).
const COLOUR_UTILITY =
  '^(?:.*:)?!?(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|shadow|inset-shadow|divide|fill|stroke|from|via|to|decoration|accent|caret|placeholder)';
const COLOUR_MESSAGE =
  'A colour outside the theme: use a token (docs/agents/ui-guidelines.md, Styles).';
// Tailwind's palette and Nuxt UI's colour names, whose numbered shades are hardcoded colours.
const PALETTE =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|primary|secondary|success|info|warning|error';
const COLOUR_RULE = 'better-tailwindcss/no-restricted-classes';

// `eslint-comments/no-restricted-disable` sees only script comments; this reports the template's
// `<!-- eslint-disable... -->` comments that would switch the colour rule off (by name, or all
// rules at once).
const noTemplateColourDisable = {
  meta: {
    type: 'problem',
    messages: { restricted: `Disabling '${COLOUR_RULE}' is not allowed.` },
    schema: [],
  },
  create(context) {
    const directive = /^\s*eslint-disable(?:-line|-next-line)?(?:\s+(.*?))?\s*(?:--.*)?$/s;
    return {
      Program() {
        const fragment = context.sourceCode.parserServices.getDocumentFragment?.();
        for (const comment of fragment?.comments ?? []) {
          const rules = comment.type === 'HTMLComment' && directive.exec(comment.value);
          if (rules && (!rules[1] || rules[1].includes(COLOUR_RULE))) {
            context.report({ loc: comment.loc, messageId: 'restricted' });
          }
        }
      },
    };
  },
};

export default withNuxt()
  .prepend({
    // The Nuxt preset misses the TypeScript parser for `<script lang="ts">` in .vue files,
    // which reports false issues.
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tsParser,
      },
    },
  })
  .append(vueA11y.configs['flat/recommended']) // Accessibility rules (before Prettier)
  .append({
    rules: {
      // Nuxt UI form controls render native inputs; declare them as control components
      // so label-has-for can verify label association without inline disables.
      'vuejs-accessibility/label-has-for': [
        'error',
        {
          controlComponents: [
            'UInput',
            'UTextarea',
            'USelect',
            'USelectMenu',
            'UInputMenu',
            'UInputNumber',
            'UInputDate',
            'UInputTime',
            'UInputTags',
            'UPinInput',
            'UCheckbox',
            'UCheckboxGroup',
            'URadioGroup',
            'USwitch',
            'USlider',
            'UFileUpload',
          ],
          required: { some: ['nesting', 'id'] },
        },
      ],
    },
  })
  .append(...vueI18n.configs['flat/recommended']) // i18n rules (before Prettier)
  .append({
    rules: {
      // No raw text in templates; ignore icon-only content, punctuation and numeric/unit literals.
      '@intlify/vue-i18n/no-raw-text': [
        'error',
        {
          ignoreNodes: ['script', 'style'],
          ignorePattern: String.raw`^[-#:()&+×/°′″%.,!?@\s]+$`,
        },
      ],
    },
    settings: {
      'vue-i18n': {
        localeDir: './apps/web/i18n/locales/*.json',
        messageSyntaxVersion: '^9.0.0',
      },
    },
  })
  .append({
    // Colours come from the theme's tokens: no palette shade, black or white, hex value or
    // colour function in the app's classes, wherever a class string is written (`class`, `:ui`,
    // or a string in a variable). A disable comment for the rule, in the script or the
    // template, fails too. The theme file and the three that need fixed colours are left out.
    // Should existing code ever need a baseline, `eslint --suppress-rule` writes one to
    // `eslint-suppressions.json`, and only new colours fail.
    files: ['apps/web/app/**/*.{vue,ts}'],
    ignores: [
      'apps/web/app/app.config.ts',
      'apps/web/app/utils/avatar.ts',
      'apps/web/app/components/QrCode.vue',
      'apps/web/app/components/ProviderButton.vue',
    ],
    plugins: {
      'better-tailwindcss': betterTailwind,
      '@eslint-community/eslint-comments': eslintComments,
      local: { rules: { 'no-template-colour-disable': noTemplateColourDisable } },
    },
    settings: {
      'better-tailwindcss': {
        cwd: './apps/web',
        entryPoint: 'app/assets/css/main.css',
        selectors: {
          extends: [
            { kind: 'attribute', name: '^v-bind:ui$', match: [{ type: 'objectValues' }] },
            { kind: 'variable', name: '.*', match: [{ type: 'strings' }] },
          ],
        },
      },
    },
    rules: {
      [COLOUR_RULE]: [
        'error',
        {
          restrict: [
            {
              pattern: `${COLOUR_UTILITY}-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?$`,
              message: COLOUR_MESSAGE,
            },
            { pattern: `${COLOUR_UTILITY}-(?:black|white)(?:/\\d+)?$`, message: COLOUR_MESSAGE },
            {
              pattern: `${COLOUR_UTILITY}-\\[[^\\]]*(?:#[0-9a-fA-F]{3,8}|rgba?\\(|hsla?\\(|oklch\\(|color-mix\\()`,
              message: COLOUR_MESSAGE,
            },
            // A shade through its variable: `bg-(--color-red-500)`, `bg-[var(--ui-color-neutral-400)]`.
            {
              pattern: `${COLOUR_UTILITY}-[[(][^\\])]*--(?:ui-)?color-(?:${PALETTE})-\\d`,
              message: COLOUR_MESSAGE,
            },
          ],
        },
      ],
      '@eslint-community/eslint-comments/no-restricted-disable': ['error', COLOUR_RULE],
      'local/no-template-colour-disable': 'error',
    },
  })
  .append({
    files: ['**/*.vue'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'VariableDeclarator[id.name="props"] > CallExpression[callee.name="defineProps"]',
          message:
            'Destructure defineProps() instead of assigning to `props` (Vue 3.5 keeps destructured props reactive).',
        },
      ],
    },
  })
  .append({
    // Nuxt names pages and layouts after their route or role (`index`, `default`).
    files: ['apps/web/app/pages/**/*.vue', 'apps/web/app/layouts/**/*.vue'],
    rules: {
      'vue/multi-word-component-names': 'off',
    },
  })
  .override('nuxt/typescript/rules', {
    rules: {
      // Boundary types stay explicit; no type erosion through `any`.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  })
  // Oxlint rules live in the `lint` block of vite.config.ts (Vite+).
  .append(...oxlint.buildFromOxlintConfig(viteConfig.lint))
  .append(prettier) // Keep last: disables ESLint stylistic rules that conflict with Oxfmt.
  .append({
    // YAML has no ESLint parser here; Oxlint covers it.
    ignores: [
      'node_modules',
      'apps/web/.nuxt',
      'apps/web/.output',
      'packages/*/dist',
      '**/*.yaml',
      '**/*.yml',
    ],
  });
