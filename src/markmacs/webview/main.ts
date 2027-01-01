/** The webview of the Markmacs Editor. */
import { Command, MarkmacsEditor } from '../core/editor';
import { entersWithAltGr } from '../core/keyboard';
import { isRenderable } from '../core/renderable';
import { ToExtension, ToWebview } from '../messages';
import { resetMeasurements } from './measure';
import { DocumentView } from './view';
import katex = require('katex');

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };

const vscode = acquireVsCodeApi();
const container = document.getElementById('document') as HTMLElement;
const input = document.getElementById('input') as HTMLTextAreaElement;
const completionList = document.getElementById('completions') as HTMLElement;

/** The column where vertical movement tries to stay. */
let goal: number | null = null;
let isReady = false;
/** Of the last text received. */
let revision = 0;

const editor: MarkmacsEditor = new MarkmacsEditor('', {
	isRenderable,
	horizontal: stop => view.horizontal(stop),
	vertical: up => view.vertical(up, goal ?? view.cursorBox()?.left ?? 0),
}, edit => vscode.postMessage({ type: 'edit', edit, revision }));
const view = new DocumentView(container, editor);

/** Displays the current state. */
function update(reveal = true) {
	view.render();
	// Copying is enabled only if there is something selected.
	input.value = editor.selectedText;
	input.select();
	const box = view.cursorBox();
	if (box) {
		input.style.left = `${box.left + window.scrollX}px`;
		input.style.top = `${box.top + window.scrollY}px`;
		if (reveal) {
			const margin = 40;
			if (box.top < margin) { window.scrollBy(0, box.top - margin); }
			if (box.bottom > window.innerHeight - margin) { window.scrollBy(0, box.bottom - window.innerHeight + margin); }
		}
	}
	updateCompletions();
	vscode.postMessage({ type: 'cursor', offset: editor.cursor.offset });
}

function updateCompletions() {
	const { pending } = editor;
	completionList.hidden = !pending;
	const box = view.cursorBox();
	if (!pending || !box) { return; }
	const size = 8;
	const first = Math.max(0, Math.min((pending.choice ?? 0) - size + 2, pending.candidates.length - size));
	completionList.replaceChildren(...pending.candidates.slice(first, first + size).map((name, index) => {
		const item = document.createElement('div');
		item.className = first + index === (pending.choice ?? 0) ? 'item chosen' : 'item';
		const preview = document.createElement('span');
		preview.className = 'preview';
		try { preview.innerHTML = katex.renderToString('\\' + name, { output: 'html' }); } catch { /* It needs arguments. */ }
		item.append(`\\${name}`, preview);
		item.addEventListener('mousedown', event => {
			event.preventDefault();
			event.stopPropagation();
			editor.commitPending(name);
			update();
		});
		return item;
	}));
	if (pending.candidates.length === 0) {
		const item = document.createElement('div');
		item.className = 'item unknown';
		item.textContent = pending.failed ? `Unknown command: \\${pending.typed}` : 'No completions';
		completionList.append(item);
	}
	completionList.style.left = `${Math.min(box.left + window.scrollX, window.innerWidth - 220)}px`;
	completionList.style.top = `${box.bottom + window.scrollY + 6}px`;
}

function run(command: Command, extend = false) {
	if (!isReady) { return; }
	if (command === 'up' || command === 'down') {
		goal = goal ?? view.cursorBox()?.left ?? 0;
		const column = goal;
		const block = view.activeBlock;
		editor.execute(command, extend);
		const changed = view.activeBlock !== block && !editor.pending;
		update();
		if (changed) {
			view.adjustColumn(command === 'up', column, extend);
			update();
		}
		return;
	}
	goal = null;
	editor.execute(command, extend);
	update();
}

const isMac = navigator.platform.startsWith('Mac');

const keys: Record<string, Command> = {
	'ArrowLeft': 'left', 'ArrowRight': 'right', 'ArrowUp': 'up', 'ArrowDown': 'down', 'Home': 'begin', 'End': 'end',
	'Backspace': 'backspace', 'Delete': 'delete', 'Enter': 'enter', 'Tab': 'tab', 'Escape': 'escape',
};
const wordKeys: Record<string, Command> = { 'ArrowLeft': 'wordLeft', 'ArrowRight': 'wordRight' };
const lineKeys: Record<string, Command> = {
	'ArrowLeft': 'begin', 'ArrowRight': 'end', 'ArrowUp': 'documentBegin', 'ArrowDown': 'documentEnd'
};
const documentKeys: Record<string, Command> = { 'Home': 'documentBegin', 'End': 'documentEnd' };

/** Keys which are bound together with `alt` to commands, see `package.json`. They should not also insert characters. */
const boundWithAlt = new Set(['KeyJ', 'KeyK', 'KeyL', 'KeyI', 'KeyA', 'KeyE', 'KeyH', 'KeyD', 'KeyF', 'KeyS', 'Semicolon']);

input.addEventListener('keydown', event => {
	if (event.isComposing) { return; }
	if (entersWithAltGr(event, isMac)) {
		// VS Code listens on the window of the webview, and would run the key binding.
		event.stopPropagation();
		return;
	}
	const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
	let command: Command | undefined;
	if (!altKey && !ctrlKey && !metaKey) {
		command = key === 'Tab' && shiftKey ? 'backtab' : key === 'Enter' && shiftKey ? 'lineBreak' : keys[key];
	} else if (isMac ? altKey && !ctrlKey && !metaKey : ctrlKey && !altKey) {
		command = wordKeys[key] || (isMac ? undefined : documentKeys[key]);
	} else if (isMac && metaKey && !altKey && !ctrlKey) {
		command = lineKeys[key];
	}
	if ((isMac ? metaKey : ctrlKey) && !altKey && key.toLowerCase() === 'a') { command = 'selectAll'; }
	if (command) {
		event.preventDefault();
		const moves = !['backspace', 'delete', 'enter', 'lineBreak', 'tab', 'backtab', 'escape', 'selectAll'].includes(command);
		run(command, shiftKey && moves);
	} else if (altKey && boundWithAlt.has(event.code)) {
		event.preventDefault();
	}
});

function typeInput(text: string) {
	input.value = '';
	if (!text || !isReady) { return; }
	goal = null;
	editor.type(text);
	update();
}

input.addEventListener('input', event => {
	if (!(event as InputEvent).isComposing) { typeInput(input.value); }
});
input.addEventListener('compositionstart', () => { input.classList.add('composing'); });
input.addEventListener('compositionend', () => {
	input.classList.remove('composing');
	typeInput(input.value);
});

document.addEventListener('copy', event => {
	const text = editor.selectedText;
	if (text) {
		event.clipboardData?.setData('text/plain', text);
		event.preventDefault();
	}
});
document.addEventListener('cut', event => {
	const text = editor.selectedText;
	if (text) {
		event.clipboardData?.setData('text/plain', text);
		event.preventDefault();
		editor.deleteSelection();
		update();
	}
});
document.addEventListener('paste', event => {
	event.preventDefault();
	const text = event.clipboardData?.getData('text/plain');
	if (text) {
		editor.paste(text);
		update();
	}
});

document.addEventListener('mousedown', event => {
	if (event.button !== 0 || !isReady) { return; }
	event.preventDefault();
	input.focus();
	const link = (event.target as Element).closest('a');
	if (link && (isMac ? event.metaKey : event.ctrlKey)) {
		vscode.postMessage({ type: 'openLink', href: link.getAttribute('href') || '' });
		return;
	}
	goal = null;
	view.moveToPoint(event.clientX, event.clientY, event.shiftKey);
	update(false);
	if (event.detail === 2) {
		run('wordLeft');
		run('wordRight', true);
	}
});
document.addEventListener('mousemove', event => {
	if (event.buttons !== 1 || !isReady || event.movementX === 0 && event.movementY === 0) { return; }
	view.moveToPoint(event.clientX, event.clientY, true);
	update();
});
// Links are opened by the extension.
document.addEventListener('click', event => event.preventDefault());

window.addEventListener('focus', () => input.focus());
input.addEventListener('focus', () => document.body.classList.add('focused'));
input.addEventListener('blur', () => document.body.classList.remove('focused'));
window.addEventListener('resize', () => view.renderOverlay());
document.fonts.addEventListener('loadingdone', () => {
	resetMeasurements();
	view.renderOverlay();
});
// Images change the layout when loaded.
container.addEventListener('load', () => view.renderOverlay(), true);

window.addEventListener('message', ({ data }: MessageEvent<ToWebview>) => {
	switch (data.type) {
		case 'text':
			revision = data.revision;
			editor.setText(data.text, data.moveToChange);
			isReady = true;
			goal = null;
			update(data.moveToChange);
			break;
		case 'command': run(data.command, data.extend); break;
		case 'type': typeInput(data.text); break;
		case 'cursor':
			editor.moveTo({ offset: data.offset });
			update();
			break;
	}
});

input.focus();
vscode.postMessage({ type: 'ready' });
