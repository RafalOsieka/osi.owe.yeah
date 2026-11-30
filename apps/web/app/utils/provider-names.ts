import type { Provider } from '@osi/owe-yeah-domain';

/** Each provider's name as the UI says it, the same in every language. */
export const PROVIDER_NAMES = {
  google: 'Google',
  microsoft: 'Microsoft',
} as const satisfies Record<Provider, string>;
