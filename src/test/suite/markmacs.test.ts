/** Tests of the Markmacs Editor that do not need VS Code: `npm run test:core`. */
import * as assert from 'assert';
import { computeStops, findStop } from '../../markmacs/core/cursor';
import { parseDocument, renderBlock, scan } from '../../markmacs/core/document';
import { Command, Edit, MarkmacsEditor } from '../../markmacs/core/editor';
import { entersWithAltGr } from '../../markmacs/core/keyboard';
import { parseMath } from '../../markmacs/core/mathParser';
import { isRenderable, typeset } from '../../markmacs/core/renderable';
import { completions, commandArguments, environments, nextSymbol } from '../../markmacs/core/symbols';

/** Opens the document with the cursor at `|`. Every edit is checked to result in the same text as the editor has. */
function open(annotated: string): MarkmacsEditor {
	if (annotated.includes('$|$')) {
		// An empty formula is a formula only while the cursor is inside.
		const editor = open(annotated.replace('$|$', '|'));
		editor.type('$');
		return editor;
	}
	const offset = annotated.indexOf('|');
	let mirror = annotated.replace('|', '');
	const editor: MarkmacsEditor = new MarkmacsEditor(mirror, { isRenderable }, (edit: Edit) => {
		mirror = mirror.substring(0, edit.from) + edit.insert + mirror.substring(edit.to);
		assert.strictEqual(mirror, editor.text);
	});
	editor.moveTo({ offset });
	return editor;
}

/** Keys: characters, or names of commands in angle brackets; with `+` they extend the selection. */
function press(editor: MarkmacsEditor, keys: string) {
	for (const key of keys.match(/<[a-zA-Z]+\+?>|[^]/gu) || []) {
		const command = /^<([a-zA-Z]+)(\+?)>$/.exec(key);
		if (command) { editor.execute(command[1] as Command, !!command[2]); } else { editor.type(key); }
	}
}

function show(editor: MarkmacsEditor) {
	const { text, cursor } = editor;
	return text.substring(0, cursor.offset) + '|' + text.substring(cursor.offset);
}

function check(name: string, before: string, keys: string, after: string) {
	test(`${name}: ${before} ${keys}`, () => {
		const editor = open(before);
		press(editor, keys);
		assert.strictEqual(show(editor), after);
	});
}

const corpus = [
	'a+b=c', 'x^2', 'x^2_i', 'x_i^{2n}', '\\frac{a}{b}', '\\frac12', '\\frac ab', '\\sqrt{x}', '\\sqrt[3]{x+1}', '\\sqrt2',
	'\\sum_{i=0}^n i^2', '\\sum\\limits_{i}x', '\\int_0^\\infty e^{-x^2}\\,dx', '\\left(\\frac{a}{b}\\right)^2',
	'\\left\\{x \\middle| y\\right\\}', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '\\begin{pmatrix}a&b\\\\c&\\end{pmatrix}',
	'\\begin{cases} x & \\text{if } x>0 \\\\ -x & \\text{otherwise} \\end{cases}', 'f\'(x)', 'f\'^2', '\\hat{x}', '\\hat x_i',
	'\\mathbf{v}\\cdot\\mathbb{R}^2', '\\mathbf{xy}', '\\operatorname{argmin}_x f(x)', '\\displaystyle \\sum_i a_i', '{a \\over b}',
	'\\begin{aligned} a &= b+c \\\\ &= d \\end{aligned}', '\\textcolor{red}{x+1}', '\\color{blue} x+y', '\\big( x \\big)', '\\not= x',
	'\\overset{!}{=}', '\\underbrace{a+b}_{n}', '\\begin{array}{c|c} a & b \\\\ \\hline c & d \\\\ \\end{array}', 'a \\quad b',
	'\\begin{array}{c} a \\\\ \\hline \\end{array}', '\\lim_{x\\to 0} \\sin x', '\\substack{a\\\\b}', '^2', '{}^{14}C', 'x^{y^{z}}', 'x^{y^z}',
	'\\frac{}{}', 'x^{}', '\\sqrt{}', '\\text{}', '\\alpha\\beta', '\\vec{F}=m\\vec{a}', 'a % comment\n+ b', '\\hspace{1em}x', 'ą+ß',
	'\\xrightarrow[a]{b}', '\\begin{smallmatrix} a \\end{smallmatrix}', '\\binom{n}{k}', '\\lvert x \\rvert', 'x_\\mathrm{max}', '',
];

suite('Markmacs core', () => {
	suite('Parsing', () => {
		for (const source of corpus) {
			test(`typesets with tags: ${source}`, () => {
				const { root, malformed } = parseMath(source);
				assert.ok(!malformed, 'malformed');
				typeset(source, root, true);
				// The tags must not change the size of the formula.
				const size = (tree: { height?: number, depth?: number, children?: { height?: number, depth?: number }[] }) =>
					[tree.children?.[0]?.height, tree.children?.[0]?.depth].map(value => value?.toFixed(1));
				if (!/hat|\{\}/.test(source) && source) {
					const plain = { ...root, mode: 'raw' as const };
					assert.deepStrictEqual(size(typeset(source, root, true)), size(typeset(source, plain, true)));
				}
			});
			test(`displays a command being entered at each position: ${source}`, () => {
				const { root } = parseMath(source);
				for (const { row, index, offset } of computeStops(root)) {
					const markup = typeset(source, root, true, { row, index, text: 'al' }).toMarkup();
					// Commands are not entered in texts.
					assert.strictEqual(markup.split('data-mmp=').length - 1, row.opaque ? 0 : 1, `at ${offset}: ${markup}`);
				}
			});
			test(`positions can be told apart: ${source}`, () => {
				const stops = computeStops(parseMath(source).root);
				stops.forEach((stop, index) => {
					assert.strictEqual(findStop(stops, { offset: stop.offset, nth: stop.nth }), index);
					assert.ok(index === 0 || stops[index - 1].offset <= stop.offset, 'ordered');
				});
			});
		}
		for (const source of ['\\frac{a}', '{', '}', 'x^', '\\left(x', '\\begin{pmatrix} a', '\\nosuchcommand', 'a & b', '\\', 'x^2^2', '$']) {
			test(`is edited as source: ${source}`, () => {
				assert.ok(parseMath(source).malformed || !isRenderable(source, parseMath(source).root));
			});
		}
		test('displays a command being entered in all the styles of text', () => {
			// KaTeX does not have all the fonts in all the styles.
			const styles = ['text', 'textrm', 'textbf', 'textit', 'textsf', 'texttt', 'mathit', 'mathbf', 'mathsf', 'mathtt', 'boldsymbol'];
			const sources = styles.flatMap(outer => [`\\${outer}{c}`, ...styles.map(inner => `\\${outer}{\\${inner}{c}}`)])
				.filter(source => !parseMath(source).malformed && isRenderable(source, parseMath(source).root));
			assert.ok(sources.length > 50);
			for (const source of sources) {
				const { root } = parseMath(source);
				for (const { row, index } of computeStops(root)) {
					assert.doesNotThrow(() => typeset(source, root, true, { row, index, text: 'al' }), source);
				}
			}
		});
		test('does not trust the tags coming from the document', () => {
			const source = '\\href{javascript:alert(1)}{x}';
			try {
				assert.ok(!typeset(source, { ...parseMath(source).root, mode: 'raw' }, true).toMarkup().includes('<a'));
			} catch { /* Also fine. */ }
		});
		test('all offered commands exist', () => {
			for (const name of completions) {
				const editor = open('$a|$');
				editor.insertCommand(name);
				assert.ok(editor.formula && !editor.formula.raw, name);
			}
		});
		test('all variants exist', () => {
			for (const start of [...'abcdefghijklmnopqrstuwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ08<>=+-*/|!@:,', '\\leq', '\\geq', '\\neq', '\\sim', '\\to',
				'\\wedge', '\\vee', '\\Rightarrow', '\\Leftrightarrow', '\\leftarrow', '\\leftrightarrow', '\\ldots', '\\,', '\\le', '\\ge']) {
				let current = start;
				do {
					assert.ok(isRenderable(current, parseMath(current).root), current);
					current = nextSymbol(current, 1) || '';
					assert.ok(current, start);
				} while (current !== start);
			}
		});
	});

	test('characters entered with AltGr', () => {
		const event = (key: string, altGr: boolean) => ({ key, getModifierState: (name: string) => altGr && name === 'AltGraph' });
		assert.ok(entersWithAltGr(event('ł', true), false));
		assert.ok(entersWithAltGr(event('Dead', true), false));
		assert.ok(!entersWithAltGr(event('l', false), false));
		assert.ok(!entersWithAltGr(event('ArrowLeft', true), false));
		assert.ok(!entersWithAltGr(event('ł', true), true));
	});

	suite('Finding formulas', () => {
		const find = (text: string) => scan(text).formulas.map(({ start, end }) => text.substring(start, end));
		const cases: [string, string[]][] = [
			['a $x$ b $y$', ['$x$', '$y$']], ['$$x$$', ['$$x$$']], ['$$\nx\n$$', ['$$\nx\n$$']], ['it is $5 and $6', []],
			['`$x$` $y$', ['$y$']], ['``$`x$`` $y$', ['$y$']], ['```\n$x$\n```\n$y$', ['$y$']], ['\\$x $y$', ['$y$']],
			['a $x\n\ny$', []], ['$x$5', []], ['$ x$', []], ['```math\nx^2\n```\n', ['```math\nx^2\n```']], ['~~~\n$x$', []],
			['    $x$', []], ['- a\n\n    $x$', ['$x$']], ['- a\n\n      $x$\n\n  $y$', ['$y$']], ['1. a\n\n       $x$', []],
			['- a\n  - b\n\n      $x$', ['$x$']], ['- a\n  - b\n\n        $x$', []], ['-     $x$', []], ['- a\n\n\t\t$x$', []],
			['- a\n      $x$', ['$x$']], ['- a\n\nb\n\n    $x$\n\n$y$', ['$y$']], ['>     $x$\n\n$y$', ['$y$']], ['a\n    $x$', ['$x$']],
			['---\na: b\n---\n\n    $x$\n    $y$\n\n$z$', ['$z$']], ['$$\n\n    x\n$$', ['$$\n\n    x\n$$']],
			['- ~~~\n  $x$\n  ~~~\n\n$y$', ['$y$']], ['1. ```\n   $x$\n   ```\n$y$', ['$y$']], ['> - ```\n>   $x$\n>   ```\n\n$y$', ['$y$']],
			['- ```math\n  x\n  ```\n\n$y$', ['```math\n  x\n  ```', '$y$']], ['> ```math\n> x\n> ```\n\n$y$', ['$y$']],
			['```\n~~~\n$x$\n```\n$y$', ['$y$']], ['```math\n```\n$y$', ['$y$']], ['```math\nx', []],
			['$$\na\n- b\n$$\n\n    $x$\n\n$y$', ['$$\na\n- b\n$$', '$y$']],
			['$$\na\n~~~b\n$$\n\n```\n$x$\n```\n$y$', ['$$\na\n~~~b\n$$', '$y$']], ['$a\\$b$', ['$a\\$b$']], ['$$a$$ and $b$', ['$$a$$', '$b$']],
			['---\ntitle: $x$\n---\n$y$', ['$y$']], ['$$', []], ['$\\\\$', ['$\\\\$']],
		];
		for (const [text, expected] of cases) {
			test(JSON.stringify(text), () => assert.deepStrictEqual(find(text), expected));
		}
	});

	suite('Dollar signs in code', () => {
		for (const text of ['    a |', '    a\n    |', '    a\n\n    |', '- a\n\n      |', '`a|`', '```\na|\n```', '```\na|', '```\n|', '---\na: |\n---\nb']) {
			check('literal', text, '$', text.replace('|', '$|'));
		}
		for (const text of ['`a`|', '|`a`', '---\na: b\n---\n|', '- a\n\n  |', '```\na\n```\n|']) {
			check('a formula', text, '$', text.replace('|', '$|$'));
		}
	});

	suite('Pasting into formulas', () => {
		const pasted = (before: string, text: string, after: string) => test(`${before} ${text}`, () => {
			const editor = open(before);
			editor.paste(text);
			assert.strictEqual(show(editor), after);
		});
		pasted('$a|$', '\\text{cost \\$5}', '$a\\text{cost \\$5}|$');
		pasted('$a|$', 'x\\$', '$ax\\$|$');
		pasted('$a|$', '$x\\$$', '$ax\\$|$');
		pasted('$a|$', '$$x$$', '$ax|$');
		pasted('$a|$', 'b $x$ c', '$ab x c|$');
		pasted('$\\text{a|}$', 'cost \\$5', '$\\text{acost \\$5|}$');
		pasted('$\\text{a|}$', 'cost $5', '$\\text{acost \\$5|}$');
		pasted('$\\text{a|}$', '50% of {x}', '$\\text{a50\\% of \\{x\\}|}$');
		pasted('$\\text{a|}$', '\\textbf{b} \\%', '$\\text{a\\textbf{b} \\%|}$');
	});

	test('formulas around the one being edited remain formulas', () => {
		const editor = open('$a$ $b$ | $c$ $$d$$');
		press(editor, '$x<backspace>');
		assert.deepStrictEqual(editor.doc.formulas.map(({ start, end }) => editor.text.substring(start, end)),
			['$a$', '$b$', '$$', '$c$', '$$d$$']);
	});

	suite('Blocks', () => {
		const text = '# Title $x$\n\nParagraph\nwith $y$.\n\n\n- a\n- b\n\n$$\na\n\nb\n$$\n\n[ref]: http://example.com\n\n```\ncode\n```\n> q\n';
		test('cover all the lines', () => {
			const { blocks } = parseDocument(text);
			assert.deepStrictEqual(blocks.map(block => block.kind), [
				'heading', 'blank', 'paragraph', 'blank', 'list', 'blank', 'paragraph', 'blank', 'source', 'blank', 'code', 'quote', 'blank']);
			blocks.forEach((block, index) => assert.strictEqual(block.start, index === 0 ? 0 : blocks[index - 1].end + 1));
			assert.strictEqual(blocks[blocks.length - 1].end, text.length);
		});
		test('are rendered with formulas and link definitions', () => {
			const doc = parseDocument('See [a][ref] $x$ <b>\n\n[ref]: http://example.com');
			assert.strictEqual(renderBlock(doc, doc.blocks[0], index => `<f${index}>`).trim(),
				'<p>See <a href="http://example.com">a</a> <f0> &lt;b&gt;</p>');
		});
		for (const empty of ['', '\n', '\n\n', 'a', '---\n---']) {
			test(`cover ${JSON.stringify(empty)}`, () => {
				const { blocks } = parseDocument(empty);
				assert.ok(blocks.length > 0);
				assert.strictEqual(blocks[blocks.length - 1].end, empty.length);
			});
		}
	});

	suite('Movement', () => {
		check('enters a formula', 'a|$x$', '<right>', 'a$|x$');
		check('leaves a formula', '$x|$ a', '<right>', '$x$| a');
		check('goes through the arguments', '$|\\frac{a}{b}$', '<right><right><right>', '$\\frac{a}{|b}$');
		check('left into a script', '$x^{2}|$', '<left>', '$x^{2|}$');
		check('skips whitespace', '$\\alpha| x$', '<right>', '$\\alpha x|$');
		check('down in a fraction', '$\\frac{a|}{b}$', '<down>', '$\\frac{a}{b|}$');
		check('up in a fraction', '$\\frac{a}{|b}$', '<up>', '$\\frac{|a}{b}$');
		check('down in an underset', '$\\underset{a}{|b}$', '<down>', '$\\underset{|a}{b}$');
		check('from a superscript to the subscript', '$x_{i}^{|2}$', '<down>', '$x_{|i}^{2}$');
		check('up into a superscript', '$x|^{2}$', '<up>', '$x^{2|}$');
		check('down from a superscript', '$x^{2|}$', '<down>', '$x^{2}|$');
		check('down in a matrix', '$\\begin{matrix} |a & b \\\\ c & d \\end{matrix}$', '<down>', '$\\begin{matrix} a & b \\\\ |c & d \\end{matrix}$');
		check('down from a fraction in a matrix', '$\\begin{matrix} \\frac{a}{|b} \\\\ c \\end{matrix}$', '<down>', '$\\begin{matrix} \\frac{a}{b} \\\\ |c \\end{matrix}$');
		check('out before', '$1+\\frac{a|}{b}$', '<outBefore>', '$1+|\\frac{a}{b}$');
		check('out after', '$\\frac{a|}{b}+1$', '<outAfter>', '$\\frac{a}{b}|+1$');
		check('out of the formula', '$a|+b$ c', '<outAfter>', '$a+b$| c');
		check('past the next structure', '$|a+\\frac{1}{2}+b$', '<nextScope>', '$a+\\frac{1}{2}|+b$');
		check('no next structure', '$\\frac{|a+b}{c}$', '<nextScope>', '$\\frac{|a+b}{c}$');
		check('past the previous structure', '$a+\\frac{1}{2}+b|$', '<previousScope>', '$a+|\\frac{1}{2}+b$');
		check('to the beginning of the argument', '$\\frac{a+b|}{c}$', '<begin>', '$\\frac{|a+b}{c}$');
		check('words in the text', 'one |two, three', '<wordRight>', 'one two|, three');
		check('words to the left', 'one two, |three', '<wordLeft>', 'one |two, three');
		check('words stop at formulas', 'one |two$x$', '<wordRight><wordRight>', 'one two$|x$');
		check('combined characters', 'a|👨‍👩‍👧b', '<right>', 'a👨‍👩‍👧|b');
		test('tells apart positions around an unbraced argument', () => {
			const editor = open('$x^2|$');
			assert.strictEqual(editor.stop?.depth, 0);
			editor.execute('left');
			assert.deepStrictEqual(editor.cursor, { offset: 4, nth: 0 });
			press(editor, 'n');
			assert.strictEqual(show(editor), '$x^{2n|}$');
		});
		for (const source of corpus) {
			test(`goes through and back: ${source}`, () => {
				const editor = open(`|a$${source || 'x'}$b`);
				const visited = [editor.cursor];
				while (editor.execute('right')) { visited.push(editor.cursor); }
				assert.strictEqual(editor.cursor.offset, editor.text.length);
				while (visited.pop() && editor.execute('left')) {
					assert.deepStrictEqual(editor.cursor, visited[visited.length - 1]);
				}
				assert.strictEqual(editor.cursor.offset, 0);
			});
		}
	});

	suite('Typing', () => {
		check('a formula', 'a |', '$x$ b', 'a $x$ b|');
		check('a display formula', '|', '$$x$', '$$x$$|');
		check('dollar in code', '`a|`', '$', '`a$|`');
		check('dollar after a backslash', 'a \\|', '$', 'a \\$|');
		check('an abandoned formula', 'a | b', '$<right>', 'a | b');
		check('an abandoned formula to the left', 'a | b', '$<left>', 'a | b');
		check('scripts', '$|$', 'x^2<right>+y_i', '$x^{2}+y_{i|}$');
		check('both scripts', '$|$', 'x_i<right>^2', '$x_{i}^{2|}$');
		check('existing script', '$x^{2}|$', '^n', '$x^{2n|}$');
		check('extends the base', '$x|^{2}$', 'y', '$xy|^{2}$');
		check('script before a prime', '$x|\'$', '^2', '$x\'^{2|}$');
		check('prime after a script', '$x^{2}|$', '\'', '$x\'|^{2}$');
		check('space after a command', '$\\alpha|$', 'x', '$\\alpha x|$');
		check('space before a letter', '$|x$', 'a<tab>', '$\\alpha| x$');
		check('no space needed', '$\\alpha|$', '+', '$\\alpha+|$');
		check('line break is not a command', '$\\begin{matrix} a \\\\| b \\end{matrix}$', 'x', '$\\begin{matrix} a \\\\ x|b \\end{matrix}$');
		check('brackets', '$|$', '(a)+b', '$(a)+b|$');
		check('half-open interval', '$|$', '[0,1)', '$[0,1)|$');
		check('braces', '$|$', '{a}b', '$\\{a\\}b|$');
		check('arrow', '$|$', 'a->b', '$a\\to b|$');
		check('double arrow', '$|$', '<=>', '$\\Leftrightarrow|$');
		check('inequality', '$a|$', '<=b', '$a\\leq b|$');
		check('dots', '$|$', '...', '$\\ldots|$');
		check('literal sequences', '$|$', 'x<-1', '$x<-1|$');
		check('special characters', '$|$', '%#~', '$\\%\\#\\sim|$');
		check('text in a formula', '$\\text{|}$', 'if $x', '$\\text{if }x|$');
		check('special characters in a text', '$\\text{|}$', '5%', '$\\text{5\\%|}$');
		check('next cell', '$\\begin{matrix} a| & b \\end{matrix}$', '&', '$\\begin{matrix} a & |b \\end{matrix}$');
		check('first cells', '$\\begin{matrix} | &  \\\\  &  \\end{matrix}$', 'a&b&c&d', '$\\begin{matrix} a & b \\\\ c & d| \\end{matrix}$');
		check('unbraced arguments', '$\\frac1|2$', 'x', '$\\frac{1x|}2$');
		check('digit before the closing dollar', 'a|', '$5$', 'a$5$|');
		check('malformed formula as source', '$\\frac{a|$', '}{b}', '$\\frac{a}{b}|$');
		check('paragraph', 'a|', '<enter>b', 'a\n\nb|');
		check('list item', '- a|', '<enter>b', '- a\n- b|');
		check('numbered item', '1. a|', '<enter>b', '1. a\n2. b|');
		check('end of a list', '- a\n- |', '<enter>', '- a\n|');
		check('leaves a formula with enter', '$a|$ b', '<enter>', '$a$| b');
	});

	suite('Commands', () => {
		check('a symbol', '$|$', '\\alpha x', '$\\alpha x|$');
		check('a structure', '$|$', '\\frac<enter>a<down>b', '$\\frac{a}{b|}$');
		check('completion', '$|$', '\\alp<enter>', '$\\alpha|$');
		check('completion with tab', '$|$', '\\inft<tab><enter>', '$\\infty|$');
		check('ended by a symbol', '$|$', '\\alpha+', '$\\alpha+|$');
		check('ended by another command', '$|$', '\\alpha\\beta<enter>', '$\\alpha\\beta|$');
		check('unknown', '$a|$', '\\qqq<enter><escape>', '$a|$');
		check('cancelled', '$a|$', '\\alp<escape>b', '$ab|$');
		check('erased', '$a|$', '\\a<backspace><backspace>b', '$ab|$');
		check('known only to KaTeX', '$|$', '\\digamma<enter>', '$\\digamma|$');
		check('braces', '$|$', '\\{', '$\\{|\\}$');
		check('thin space', '$a|$', '\\,', '$a\\,|$');
		check('matrix', '$|$', '\\pmatrix<enter>a', '$\\begin{pmatrix} a| &  \\\\  &  \\end{pmatrix}$');
		check('fence', '$|$', '\\left<enter>x', '$\\left(x|\\right)$');
		check('wraps the selection', '$a+|b$', '<right+><fraction>', '$a+\\frac{b}{|}$');
		check('text instead of a selected formula', '$a+|\\frac{b}{c}$', '<right+>\\text<enter>', '$a+\\frac{b}{c}\\text{|}$');
		check('root of the selection', '$a+|b$', '<right+><root>', '$a+\\sqrt{b}|$');
	});

	suite('Variants', () => {
		check('of S', '$S|$', '<tab>', '$\\Sigma|$');
		check('of S, twice', '$S|$', '<tab><tab>', '$\\sum|$');
		check('backwards', '$\\Sigma|$', '<backtab>', '$S|$');
		check('space is added', '$a|b$', '<tab>', '$\\alpha| b$');
		check('of a font', '$R|$', '<tab><tab>', '$\\mathcal{R}|$');
		check('of a structure', '$\\hat{x}|$', '<tab>', '$\\widehat{x}|$');
		check('of an unbraced structure', '$\\hat x|$', '<tab>', '$\\widehat x|$');
		check('of a matrix', '$\\begin{pmatrix} a \\end{pmatrix}|$', '<tab>', '$\\begin{bmatrix} a \\end{bmatrix}|$');
		check('of brackets', '$(x)|$', '<tab>', '$\\left(x\\right)|$');
		check('of a fence', '$\\left(x\\right)|$', '<tab>', '$(x)|$');
		check('goes to an empty argument', '$|\\frac{a}{}$', '<tab>', '$\\frac{a}{|}$');
	});

	suite('Erasing', () => {
		check('a symbol', '$a\\alpha|$', '<backspace>', '$a|$');
		check('enters a structure', '$\\frac{a}{b}|$', '<backspace>', '$\\frac{a}{b|}$');
		check('an empty structure', '$a\\frac{|}{}$', '<backspace>', '$a|$');
		check('an empty script', '$x^{|}$', '<backspace>', '$x|$');
		check('keeps the contents', '$\\sqrt{|x+1}$', '<backspace>', '$|x+1$');
		check('an empty formula', 'a $|$ b', '<backspace>', 'a | b');
		check('no trailing space', '$a + b|$', '<backspace><backspace>', '$a|$');
		check('between scripts', '$x^{2}y|^{3}$', '<backspace>', '$x^{2}|{}^{3}$');
		check('joined source', '$\\alpha+|x$', '<backspace>', '$\\alpha| x$');
		check('empty brackets', '$(|)$', '<backspace>', '$|$');
		check('forward', '$|ab$', '<delete>', '$|b$');
		check('the whole argument', '$x^2|$', '<left><backspace>', '$x^{|}$');
		check('into a formula', '$x$|', '<backspace>', '$x|$');
		check('text', 'ab|', '<backspace>', 'a|');
		check('the selection', '$a\\frac{b}{c}|d$', '<left+><backspace>', '$a|d$');
		check('selected text with a formula', 'a $x$| b', '<left+><left+><backspace>', 'a| b');
		check('a word', 'one |two three', '<deleteWord>', 'one | three');
		check('a structure as a word', '$a|\\frac{1}{2}b$', '<deleteWord>', '$a|b$');
		check('no word in the formula', '$abc|$ next', '<deleteWord>', '$abc$| next');
		check('no word in the argument', '$\\frac{a|}{b}$', '<deleteWord>', '$\\frac{a}{|b}$');
		check('no word in the cell', '$\\begin{pmatrix}a|&b\\end{pmatrix}$', '<deleteWord>', '$\\begin{pmatrix}a&|b\\end{pmatrix}$');
		check('no word in the empty formula', 'a $|$ b', '<deleteWord>', 'a | b');
		check('no word in the script', '$x^{a|}+b$', '<deleteWord>', '$xa|+b$');
	});

	suite('Selection', () => {
		const selected = (before: string, keys: string) => {
			const editor = open(before);
			press(editor, keys);
			return editor.selectedText;
		};
		test('a symbol', () => assert.strictEqual(selected('$|ab$', '<right+>'), 'a'));
		test('a whole structure', () => assert.strictEqual(selected('$a|\\frac{b}{c}$', '<right+>'), '\\frac{b}{c}'));
		test('inside of an argument', () => assert.strictEqual(selected('$\\frac{|bd}{c}$', '<right+>'), 'b'));
		test('across arguments', () => assert.strictEqual(selected('$\\frac{b|}{c}$', '<down+>'), '\\frac{b}{c}'));
		test('the formula from outside', () => assert.strictEqual(selected('a |$x$', '<right+>'), '$x$'));
		test('the formula from inside', () => assert.strictEqual(selected('a $x|$ b', '<right+><right+>'), '$x$ '));
		test('paste', () => {
			const editor = open('$a|$');
			editor.paste('$\\frac{1}{2}$\n');
			assert.strictEqual(show(editor), '$a\\frac{1}{2}|$');
		});
	});

	suite('Changes from elsewhere', () => {
		test('undo goes to the change', () => {
			const editor = open('$ab|$ c');
			editor.setText('$a$ c', true);
			assert.strictEqual(show(editor), '$a|$ c');
		});
		test('a change before the cursor', () => {
			const editor = open('a $x|y$');
			editor.setText('new a $xy$', false);
			assert.strictEqual(show(editor), 'new a $x|y$');
		});
		test('a change after the cursor', () => {
			const editor = open('a| b');
			editor.setText('a b c', false);
			assert.strictEqual(show(editor), 'a| b c');
		});
		test('undo inside of an emptied formula', () => {
			const editor = open('$|$');
			press(editor, 'x');
			editor.setText('$$', true);
			assert.strictEqual(show(editor), '$|$');
			assert.ok(editor.formula);
		});
	});

	test('random typing keeps the formula well-formed and the text around it intact', () => {
		// A linear congruential generator, for reproducibility.
		let seed = Number(process.env['naviSeed'] || 7);
		const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
		const commands: Command[] = ['left', 'left', 'right', 'right', 'up', 'down', 'tab', 'tab', 'backtab', 'backspace', 'backspace', 'delete',
			'begin', 'end', 'outAfter', 'outBefore', 'nextScope', 'previousScope', 'fraction', 'root', 'wordLeft', 'deleteWord'];
		const names = completions.filter(name => ('\\' + name) in commandArguments || name in environments);
		for (let round = 0; round < 150; ++round) {
			const editor = open('before 1 $|$ after 2');
			const log: string[] = [];
			for (let step = 0; step < 60; ++step) {
				if (!editor.formula) { break; }
				const choice = random(10);
				const text = editor.text;
				if (choice < 5) {
					const key = 'abxS12+-=<>^_(){}[]|,./\'~&%# *:'[random(31)];
					log.push(key);
					editor.type(key);
				} else if (choice < 6) {
					const name = names[random(names.length)];
					log.push('\\' + name);
					editor.insertCommand(name);
				} else {
					const command = commands[random(commands.length)];
					const extend = random(5) === 0;
					log.push(`<${command}${extend ? '+' : ''}>`);
					editor.execute(command, extend);
				}
				const where = `${log.join('')}\n${text}\n${show(editor)}`;
				const raw = editor.doc.formulas.some(formula => formula.raw);
				assert.ok(!raw, `not well-formed after ${where}`);
				const { formula, stop } = editor;
				if (formula && stop && step % 5 === 0) {
					typeset(editor.text, formula.root, formula.display, { row: stop.row, index: stop.index, text: 'al' });
				}
				assert.ok(editor.text.startsWith('before 1 ') && editor.text.endsWith(' after 2'), where);
			}
		}
	});
});
