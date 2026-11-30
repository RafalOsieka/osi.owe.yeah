// What a page under `pages/trips/[id]` says about itself in `definePageMeta`.
declare module '#app' {
  interface PageMeta {
    /**
     * Shown in a Trip seen read-only through an Invitation too (`ReadOnlyTrip`): a page that
     * changes nothing there. Any other page of the Trip isn't shown in it.
     */
    readOnly?: boolean;
  }
}

export {};
