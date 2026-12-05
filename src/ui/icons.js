import { svg } from './dom.js';

// The only icon is the back arrow, because it is a control. Nothing decorative.
// Raw shape points right: that is "back" in a right-to-left layout; CSS flips it for English.
export const icons = {
  back: () => svg(['M9 5l7 7l-7 7']),
};
