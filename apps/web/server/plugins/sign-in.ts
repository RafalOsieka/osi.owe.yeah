import { signIn } from '../accounts';

// The server refuses to start with no sign-in provider configured, or no public origin to
// return to: without them, no one could sign in. Not while prerendering the app shell at build
// time, which runs without the runtime's settings.
export default () => {
  if (!import.meta.prerender) {
    signIn();
  }
};
