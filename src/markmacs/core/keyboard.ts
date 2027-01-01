/** What of `KeyboardEvent` is used here. */
export interface KeyEvent {
	key: string;
	getModifierState(key: string): boolean;
}

/** Whether the key enters a character with AltGr, for example `ł` on a Polish keyboard. On Windows, AltGr is reported
 * also as `ctrl+alt`, so such keys look like key bindings. On a Mac, the key bindings with `alt` take precedence. */
export function entersWithAltGr(event: KeyEvent, isMac: boolean): boolean {
	return !isMac && event.getModifierState('AltGraph') && (Array.from(event.key).length === 1 || event.key === 'Dead');
}
