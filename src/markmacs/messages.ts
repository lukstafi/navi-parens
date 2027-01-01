/** Messages between the extension and the webview. Offsets are in the text with `\n` line breaks. */
import type { Command, Edit } from './core/editor';

export type ToWebview =
	/** The document was opened, or changed by somebody else. Each such text has the next revision number. */
	{ type: 'text', text: string, revision: number, moveToChange: boolean } |
	{ type: 'command', command: Command, extend: boolean } |
	/** Inserts text as if it was typed. */
	{ type: 'type', text: string } |
	{ type: 'cursor', offset: number };

export type ToExtension =
	{ type: 'ready' } |
	/** The edit follows the previous ones, made since the text with the given revision was received. */
	{ type: 'edit', edit: Edit, revision: number } |
	{ type: 'cursor', offset: number } |
	{ type: 'openLink', href: string };
