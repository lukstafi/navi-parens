/** The Markmacs Editor as a VS Code custom editor. */
import * as vscode from 'vscode';
import type { Command, Edit } from './core/editor';
import type { ToExtension, ToWebview } from './messages';

export const viewType = 'navi-parens.markmacsEditor';

/** The webview uses `\n` line breaks, whatever the document has. */
function normalizedText(doc: vscode.TextDocument): string {
	return doc.getText().replace(/\r\n/g, '\n');
}

function toPosition(text: string, offset: number): vscode.Position {
	const before = text.substring(0, offset);
	const lineStart = before.lastIndexOf('\n') + 1;
	return new vscode.Position(before.split('\n').length - 1, offset - lineStart);
}

function toOffset(text: string, position: vscode.Position): number {
	let start = 0;
	for (let line = 0; line < position.line; ++line) {
		const end = text.indexOf('\n', start);
		if (end < 0) { return text.length; }
		start = end + 1;
	}
	return Math.min(text.length, start + position.character);
}

/** One Markmacs Editor. Exported for tests. */
export class MarkmacsPanel {
	/** What the webview displays, when all the messages arrive. */
	private known: string;
	/** The number of texts sent to the webview. Edits of an older text have to be dropped: their offsets are wrong. */
	private revision = 0;
	private queue: { edit: Edit, revision: number }[] = [];
	private isApplying = false;
	private isReady = false;
	private undoing = false;
	/** Messages that wait for the webview to start. */
	private waiting: ToWebview[] = [];
	cursor = 0;

	constructor(readonly doc: vscode.TextDocument, readonly panel: vscode.WebviewPanel) {
		this.known = normalizedText(doc);
	}

	post(message: ToWebview) {
		if (this.isReady) { void this.panel.webview.postMessage(message); } else { this.waiting.push(message); }
	}

	async receive(message: ToExtension) {
		switch (message.type) {
			case 'ready':
				this.isReady = true;
				this.postText(normalizedText(this.doc), false);
				this.waiting.splice(0).forEach(waiting => this.post(waiting));
				break;
			case 'edit':
				this.queue.push(message);
				await this.applyEdits();
				break;
			case 'cursor': this.cursor = message.offset; break;
			case 'openLink':
				if (/^(https?|mailto):/i.test(message.href)) { await vscode.env.openExternal(vscode.Uri.parse(message.href)); }
				break;
		}
	}

	private postText(text: string, moveToChange: boolean) {
		this.known = text;
		this.post({ type: 'text', text, revision: ++this.revision, moveToChange });
	}

	/** Applies the edits from the webview in order. */
	private async applyEdits() {
		if (this.isApplying) { return; }
		this.isApplying = true;
		try {
			for (let next = this.queue.shift(); next; next = this.queue.shift()) {
				const { edit, revision } = next;
				// The webview is about to receive a newer text, or already did.
				if (revision !== this.revision) { continue; }
				if (normalizedText(this.doc) !== this.known) {
					// The edits were made to a different text. The document wins.
					this.queue = [];
					break;
				}
				const change = new vscode.WorkspaceEdit();
				change.replace(this.doc.uri,
					new vscode.Range(toPosition(this.known, edit.from), toPosition(this.known, edit.to)), edit.insert);
				this.known = this.known.substring(0, edit.from) + edit.insert + this.known.substring(edit.to);
				await vscode.workspace.applyEdit(change);
			}
		} finally {
			this.isApplying = false;
		}
		this.synchronize();
	}

	documentChanged(reason: vscode.TextDocumentChangeReason | undefined) {
		this.undoing = this.undoing || reason !== undefined;
		this.synchronize();
	}

	/** Sends the text to the webview if it has a different one. */
	private synchronize() {
		if (this.isApplying) { return; }
		const text = normalizedText(this.doc);
		if (text !== this.known) {
			this.postText(text, this.undoing && this.panel.active);
		}
		this.undoing = false;
	}
}

function html(webview: vscode.Webview, extensionUri: vscode.Uri, doc: vscode.TextDocument): string {
	const resource = (name: string) =>
		webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'markmacs', 'webview', name)).toString();
	// For images with relative paths.
	const base = doc.uri.scheme === 'untitled' ? '' :
		`<base href="${webview.asWebviewUri(vscode.Uri.joinPath(doc.uri, '..')).toString().replace(/"/g, '&quot;')}/">`;
	const policy = [
		'default-src \'none\'', `script-src ${webview.cspSource}`, `style-src ${webview.cspSource} 'unsafe-inline'`,
		`font-src ${webview.cspSource}`, `img-src ${webview.cspSource} https: data:`,
		`base-uri ${webview.cspSource}`,
	].join('; ');
	return `<!DOCTYPE html>
<html>
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="${policy}">
	${base}
	<link rel="stylesheet" href="${resource('katex.min.css')}">
	<link rel="stylesheet" href="${resource('style.css')}">
</head>
<body>
	<div id="document"></div>
	<textarea id="input" aria-label="Markmacs Editor" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></textarea>
	<div id="completions" hidden></div>
	<script src="${resource('main.js')}"></script>
</body>
</html>`;
}

/** Opens the document in another kind of editor, in place of the current tab. */
async function reopen(uri: vscode.Uri, editorId: string, options: vscode.TextDocumentShowOptions) {
	const current = vscode.window.tabGroups.activeTabGroup.activeTab;
	await vscode.commands.executeCommand('vscode.openWith', uri, editorId, options);
	const stillOpen = vscode.window.tabGroups.all.some(group => group.tabs.some(tab => tab === current));
	const isSame = (input: unknown) => (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) &&
		input.uri.toString() === uri.toString();
	// The document stays open in the new tab, so there is no question about unsaved changes.
	if (current && stillOpen && !current.isActive && isSame(current.input)) { await vscode.window.tabGroups.close(current); }
}

/** Commands with key bindings, see `package.json`. */
const commands: Command[] = [
	'left', 'right', 'up', 'down', 'wordLeft', 'wordRight', 'previousScope', 'nextScope', 'outBefore', 'outAfter', 'begin', 'end',
	'delete', 'deleteWord', 'fraction', 'root', 'inlineFormula', 'displayFormula',
];

/** Access to the editors for tests. */
export interface MarkmacsEditors {
	/** The text and the cursor in the focused editor. */
	active(): { doc: vscode.TextDocument, cursor: number } | null;
}

export function registerMarkmacsEditor(context: vscode.ExtensionContext): MarkmacsEditors {
	const panels = new Set<MarkmacsPanel>();
	const activePanel = () => Array.from(panels).find(({ panel }) => panel.active);
	/** Where to put the cursor in an editor which is about to open. */
	const initialCursors = new Map<string, number>();

	context.subscriptions.push(vscode.window.registerCustomEditorProvider(viewType, {
		resolveCustomTextEditor(doc: vscode.TextDocument, panel: vscode.WebviewPanel) {
			const folder = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri;
			panel.webview.options = {
				enableScripts: true,
				localResourceRoots: [
					vscode.Uri.joinPath(context.extensionUri, 'out', 'markmacs', 'webview'),
					...(folder ? [folder] : []),
					...(doc.uri.scheme === 'untitled' ? [] : [vscode.Uri.joinPath(doc.uri, '..')]),
				],
			};
			const editor = new MarkmacsPanel(doc, panel);
			panels.add(editor);
			const subscriptions = [
				panel.webview.onDidReceiveMessage((message: ToExtension) => editor.receive(message)),
				vscode.workspace.onDidChangeTextDocument(event => {
					if (event.document === doc && event.contentChanges.length > 0) { editor.documentChanged(event.reason); }
				}),
			];
			panel.onDidDispose(() => {
				panels.delete(editor);
				subscriptions.forEach(subscription => subscription.dispose());
			});
			const cursor = initialCursors.get(doc.uri.toString());
			initialCursors.delete(doc.uri.toString());
			if (cursor !== undefined) { editor.post({ type: 'cursor', offset: cursor }); }
			panel.webview.html = html(panel.webview, context.extensionUri, doc);
		}
	}, { webviewOptions: { retainContextWhenHidden: true } }));

	for (const command of commands) {
		for (const extend of [false, true]) {
			const name = command[0].toUpperCase() + command.substring(1);
			context.subscriptions.push(vscode.commands.registerCommand(
				`navi-parens.markmacs.${extend ? 'select' + name : command}`,
				() => activePanel()?.post({ type: 'command', command, extend })));
		}
	}
	context.subscriptions.push(
		vscode.commands.registerCommand('navi-parens.markmacs.type', (text: unknown) => {
			if (typeof text === 'string') { activePanel()?.post({ type: 'type', text }); }
		}),
		/** Switches between the source and the Markmacs Editor, keeping the position. */
		vscode.commands.registerCommand('navi-parens.toggleMarkmacsEditor', async () => {
			const active = activePanel();
			if (active) {
				const position = toPosition(normalizedText(active.doc), active.cursor);
				await reopen(active.doc.uri, 'default',
					{ viewColumn: active.panel.viewColumn, selection: new vscode.Range(position, position) });
				return;
			}
			const textEditor = vscode.window.activeTextEditor;
			if (!textEditor || textEditor.document.languageId !== 'markdown') {
				void vscode.window.showInformationMessage('The Markmacs Editor is for Markdown files.');
				return;
			}
			const { document: doc, selection, viewColumn } = textEditor;
			initialCursors.set(doc.uri.toString(), toOffset(normalizedText(doc), selection.active));
			await reopen(doc.uri, viewType, { viewColumn });
		}));

	return {
		active: () => {
			const active = activePanel();
			return active ? { doc: active.doc, cursor: active.cursor } : null;
		}
	};
}
