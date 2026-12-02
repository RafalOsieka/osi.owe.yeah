import { polishPlural } from './plural';

export default defineI18nConfig(() => ({
  fallbackLocale: 'en',
  pluralRules: { pl: polishPlural },
}));
