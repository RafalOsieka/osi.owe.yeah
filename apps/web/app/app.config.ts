export default defineAppConfig({
  ui: {
    colors: {
      primary: 'emerald',
      success: 'emerald',
      error: 'red',
      warning: 'amber',
      neutral: 'stone',
    },
    // The theme's own sizes (`main.css` `@theme`), so the class merging of Nuxt UI's components
    // keeps them: unknown, `text-caption` would pass for a colour and lose to `text-highlighted`.
    // A new `--text-*`, `--radius-*` or `--shadow-*` token is added here too.
    tv: {
      twMergeConfig: {
        extend: {
          theme: { text: ['caption', 'micro', 'amount'], radius: ['tile'], shadow: ['float'] },
        },
      },
    },
    // One corner scale: pill buttons, 12px fields, 18px cards (`card` in `main.css`), and
    // touch-sized fields everywhere; a page can still ask for a smaller one. Buttons from md up
    // are touch-sized too: 40, 44 and 48 px, and the default is 44.
    button: {
      slots: { base: 'rounded-full font-semibold' },
      variants: {
        size: {
          md: { base: 'min-h-10 min-w-10 justify-center px-3.5' },
          lg: { base: 'min-h-11 min-w-11 justify-center px-4' },
          xl: { base: 'min-h-12 min-w-12 justify-center px-5' },
        },
      },
      // A solid primary button is the same deep green with white text in both themes: the
      // brighter dark-mode primary stays for text and marks. A disabled solid button greys
      // out, so it can't pass for a live one.
      compoundVariants: [
        {
          color: 'primary',
          variant: 'solid',
          class:
            'dark:bg-primary-700 dark:text-white dark:hover:bg-primary-600 dark:active:bg-primary-600',
        },
        // A destructive confirm is a deep red with white text, in both themes.
        {
          color: 'error',
          variant: 'solid',
          class:
            'bg-error-800 text-white hover:bg-error-700 active:bg-error-700 dark:bg-error-800 dark:hover:bg-error-700',
        },
        // A soft primary button keeps its edge on the dark canvas.
        {
          color: 'primary',
          variant: 'soft',
          class: 'dark:ring-1 dark:ring-primary/25 dark:ring-inset',
        },
        {
          variant: 'solid',
          class:
            'disabled:bg-accented disabled:text-muted disabled:opacity-100 aria-disabled:bg-accented aria-disabled:text-muted aria-disabled:opacity-100',
        },
      ],
      defaultVariants: { size: 'lg' },
    },
    // Menu rows are touch-sized, under a quiet section label.
    dropdownMenu: {
      slots: {
        content: 'min-w-52 rounded-xl',
        item: 'min-h-11 px-3 text-base',
        label: 'px-3 pt-2 pb-1 text-xs font-medium text-muted',
      },
    },
    // Off reads as a control, not as a gap.
    // Off is an outlined track with a grey knob (3:1), light enough not to pass for on;
    // disabled fades well below it.
    switch: {
      slots: {
        base: 'data-[state=unchecked]:bg-default data-[state=unchecked]:ring-2 data-[state=unchecked]:ring-(--ui-border-accented) data-[state=unchecked]:ring-inset disabled:opacity-40',
        thumb:
          'data-[state=unchecked]:bg-(--ui-border-accented) data-[state=unchecked]:shadow-none',
      },
    },
    // Fields are 44 px, like the buttons beside them.
    input: {
      slots: { base: 'rounded-lg' },
      variants: { size: { xl: { base: 'h-11' } } },
      defaultVariants: { size: 'xl' },
    },
    selectMenu: {
      slots: { base: 'rounded-lg' },
      variants: { size: { xl: { base: 'h-11' } } },
      defaultVariants: { size: 'xl' },
    },
    // Steppers focus like every other field; their − and + stay neutral.
    inputNumber: {
      slots: {
        base: 'rounded-lg',
        increment: '[&_button]:text-default',
        decrement: '[&_button]:text-default',
      },
      variants: { size: { xl: { base: 'h-11' } } },
      defaultVariants: { size: 'xl' },
    },
    // Sheets open from the bottom of the app's centered column, not the whole window, with
    // rounder top corners than the cards on the page, and their buttons close to the bottom.
    drawer: {
      slots: {
        overlay: 'bg-stone-950/15 dark:bg-black/60',
        content: 'mx-auto max-w-120 rounded-t-3xl! ring-0',
        container: 'gap-5 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]',
        title: 'text-lg',
        description: 'text-pretty',
        footer: 'pb-2',
      },
    },
    modal: {
      slots: { overlay: 'bg-stone-950/15 dark:bg-black/60', content: 'rounded-3xl ring-0' },
    },
  },
});
