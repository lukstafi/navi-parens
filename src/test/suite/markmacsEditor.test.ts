/** Tests of the Markmacs Editor in VS Code: that the webview works, and stays synchronized with the document. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ToWebview } from '../../markmacs/messages';
import { MarkmacsEditors, MarkmacsPanel } from '../../markmacs/provider';

async function waitFor(condition: () => boolean, describe: () => string) {
	for (let i = 0; i < 400; ++i) {
		if (condition()) { return; }
		await new Promise(resolve => setTimeout(resolve, 25));
	}
	assert.fail(`Timeout: ${describe()}`);
}

suite('Markmacs Editor', () => {
	let folder = '';
	let editors: MarkmacsEditors;

	suiteSetup(async () => {
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'markmacs-'));
		const extension = vscode.extensions.getExtension<{ markmacsEditors: MarkmacsEditors }>('lukstafi.navi-parens');
		assert.ok(extension);
		editors = (await extension.activate()).markmacsEditors;
	});

	suiteTeardown(async () => {
		await vscode.commands.executeCommand('workbench.action.closeAllEditors');
		fs.rmSync(folder, { recursive: true, force: true });
	});

	const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(`navi-parens.markmacs.${command}`, ...args);

	/** Opens the document in the source editor with the cursor at `|`, then switches to the Markmacs Editor. */
	async function open(name: string, annotated: string): Promise<vscode.TextDocument> {
		const offset = annotated.indexOf('|');
		const uri = vscode.Uri.file(path.join(folder, `${name}.md`));
		fs.writeFileSync(uri.fsPath, annotated.replace('|', ''));
		const doc = await vscode.workspace.openTextDocument(uri);
		const textEditor = await vscode.window.showTextDocument(doc, { preview: false });
		const position = doc.positionAt(offset);
		textEditor.selection = new vscode.Selection(position, position);
		await vscode.commands.executeCommand('navi-parens.toggleMarkmacsEditor');
		const expected = annotated.replace(/\r\n/g, '\n').indexOf('|');
		await waitFor(() => editors.active()?.doc === doc && editors.active()?.cursor === expected,
			() => `opening, cursor at ${editors.active()?.cursor}`);
		return doc;
	}

	async function expectText(doc: vscode.TextDocument, expected: string) {
		await waitFor(() => doc.getText() === expected, () => `${JSON.stringify(doc.getText())} instead of ${JSON.stringify(expected)}`);
	}

	async function expectCursor(annotated: string) {
		const expected = annotated.indexOf('|');
		await waitFor(() => editors.active()?.cursor === expected, () => `cursor at ${editors.active()?.cursor} instead of ${expected}`);
	}

	test('Markmacs: typing a formula', async () => {
		const doc = await open('typing', 'Let | be');
		await run('type', '$x^2');
		await run('outAfter');
		await run('type', '+\\alpha $');
		await expectText(doc, 'Let $x^{2}+\\alpha$ be');
		await expectCursor('Let $x^{2}+\\alpha$| be');
	});

	test('Markmacs: a command before other symbols', async () => {
		const doc = await open('before', '$|ab^2$');
		await run('type', '\\');
		await run('type', 'alpha');
		await run('type', ' ');
		await expectText(doc, '$\\alpha ab^2$');
	});

	test('Markmacs: structures and their keys', async () => {
		const doc = await open('structures', '$a|$');
		await run('fraction');
		await run('type', '1');
		await run('down');
		await run('type', '2');
		await expectText(doc, '$a\\frac{1}{2}$');
		await run('outBefore');
		await expectCursor('$a|\\frac{1}{2}$');
	});

	test('Markmacs: undo and redo', async () => {
		const doc = await open('undo', 'a $x|$ b');
		await run('type', '+y');
		await expectText(doc, 'a $x+y$ b');
		await vscode.commands.executeCommand('undo');
		await expectText(doc, 'a $x+$ b');
		await expectCursor('a $x+|$ b');
		await vscode.commands.executeCommand('redo');
		await expectText(doc, 'a $x+y$ b');
		await run('type', 'z');
		await expectText(doc, 'a $x+yz$ b');
	});

	test('Markmacs: the document changed by another editor', async () => {
		const doc = await open('change', 'a $x|$ b');
		const edit = new vscode.WorkspaceEdit();
		edit.insert(doc.uri, new vscode.Position(0, 0), 'new\n\n');
		await vscode.workspace.applyEdit(edit);
		await expectCursor('new\n\na $x|$ b');
		await run('type', 'y');
		await expectText(doc, 'new\n\na $xy$ b');
	});

	test('Markmacs: edits of an outdated text are dropped', async () => {
		const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: 'abc' });
		const posted: ToWebview[] = [];
		const webview = { postMessage: (message: ToWebview) => { posted.push(message); return Promise.resolve(true); } };
		const panel = new MarkmacsPanel(doc, { active: true, webview } as unknown as vscode.WebviewPanel);
		const subscription = vscode.workspace.onDidChangeTextDocument(event => {
			if (event.document === doc && event.contentChanges.length > 0) { panel.documentChanged(event.reason); }
		});
		const revision = () => {
			const last = posted[posted.length - 1];
			assert.ok(last.type === 'text');
			return last.revision;
		};
		try {
			await panel.receive({ type: 'ready' });
			const outdated = revision();
			const change = new vscode.WorkspaceEdit();
			change.insert(doc.uri, new vscode.Position(0, 0), 'Z');
			await vscode.workspace.applyEdit(change);
			await waitFor(() => posted.length === 2, () => 'the change was not sent');
			// Sent by the webview before it received the change.
			await panel.receive({ type: 'edit', edit: { from: 1, to: 1, insert: 'x' }, revision: outdated });
			assert.strictEqual(doc.getText(), 'Zabc');
			await panel.receive({ type: 'edit', edit: { from: 1, to: 1, insert: 'x' }, revision: revision() });
			await panel.receive({ type: 'edit', edit: { from: 2, to: 2, insert: 'y' }, revision: revision() });
			assert.strictEqual(doc.getText(), 'Zxyabc');
			assert.strictEqual(posted.length, 2);
		} finally {
			subscription.dispose();
		}
	});

	test('Markmacs: fast typing', async () => {
		const doc = await open('fast', 'a |');
		const text = 'the quick brown fox jumps over the lazy dog';
		for (const character of text) { void run('type', character); }
		await expectText(doc, 'a ' + text);
	});

	test('Markmacs: Windows line breaks', async () => {
		const doc = await open('crlf', '# a\r\n\r\nb $x|$\r\n');
		assert.strictEqual(doc.eol, vscode.EndOfLine.CRLF);
		await run('type', '+1$');
		await run('type', '!');
		await expectText(doc, '# a\r\n\r\nb $x+1$!\r\n');
	});

	test('Markmacs: back to the source', async () => {
		const doc = await open('toggle', 'one\n\n$x|+y$\n');
		await run('right');
		await expectCursor('one\n\n$x+|y$\n');
		await vscode.commands.executeCommand('navi-parens.toggleMarkmacsEditor');
		await waitFor(() => vscode.window.activeTextEditor?.document === doc, () => 'no text editor');
		assert.deepStrictEqual(vscode.window.activeTextEditor?.selection.active, new vscode.Position(2, 3));
		const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab => tab.label === 'toggle.md');
		assert.strictEqual(tabs.length, 1);
	});

	test('Defaults of the settings have the declared types', () => {
		const properties = vscode.extensions.getExtension('lukstafi.navi-parens')?.packageJSON.contributes.configuration.properties;
		for (const [name, { type, default: value }] of Object.entries<{ type: string, default: unknown }>(properties)) {
			assert.strictEqual(Array.isArray(value) ? 'array' : typeof value, type, name);
		}
	});
});
