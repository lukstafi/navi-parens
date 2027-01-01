/** Messages between the extension and the webview. Offsets are in the text with `\n` line breaks. */
import type { Command, Edit } from './core/editor';

export type ToWebview =
	/** The document was opened, or changed by somebody else. */
	{ type: 'text', text: string, moveToChange: boolean } |
	{ type: 'command', command: Command, extend: boolean } |
	/** Inserts text as if it was typed. */
	{ type: 'type', text: string } |
	{ type: 'cursor', offset: number };

export type ToExtension =
	{ type: 'ready' } |
	{ type: 'edit', edit: Edit } |
	{ type: 'cursor', offset: number } |
	{ type: 'openLink', href: string };
