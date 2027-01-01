/** Tables of LaTeX commands: their arguments, variants, and how key sequences translate to them. */

/** Arguments of commands, one letter per argument:
 * - `m`: math,
 * - `t`: text,
 * - `o`: content that cannot be tagged piece by piece, otherwise editable,
 * - `r`: content that is not displayed, such as a color name; not editable visually,
 * - `[`: optional math in brackets,
 * - `d`: a delimiter token.
 */
export const commandArguments: Record<string, string> = {};

function define(args: string, names: string) {
	for (const name of names.split(' ')) { commandArguments['\\' + name] = args; }
}

export const accents = new Set((
	'hat tilde bar vec dot ddot dddot check breve acute grave mathring widehat widetilde widecheck overline underline ' +
	'overrightarrow overleftarrow').split(' ').map(name => '\\' + name));
export const fonts = new Set((
	'mathbf mathbb mathcal mathfrak mathscr mathsf mathtt mathit mathrm mathnormal boldsymbol bm bold').split(' ')
	.map(name => '\\' + name));

define('mm', 'frac dfrac tfrac cfrac binom dbinom tbinom overset underset stackrel');
define('[m', 'sqrt xrightarrow xleftarrow xRightarrow xLeftarrow xleftrightarrow xmapsto');
define('m', [...accents, ...fonts].map(name => name.substring(1)).join(' '));
define('m', 'overbrace underbrace boxed phantom hphantom vphantom smash pmod pod mod');
define('m', 'mathord mathop mathbin mathrel mathopen mathclose mathpunct mathinner cancel bcancel xcancel sout');
define('t', 'text textrm textbf textit textsf texttt textnormal textup textmd');
define('o', 'operatorname operatorname* substack');
define('rm', 'textcolor');
define('rt', 'colorbox');
define('r', 'hspace hspace* kern mkern hskip mskip');
define('d', 'big Big bigg Bigg bigl Bigl biggl Biggl bigr Bigr biggr Biggr bigm Bigm biggm Biggm');

/** Commands that do not produce any output at their position, with the arguments. They are left untagged,
 * because they affect what comes after them. */
export const hiddenCommands: Record<string, string> = {};
for (const name of ('displaystyle textstyle scriptstyle scriptscriptstyle rm bf it sf tt cal tiny small normalsize ' +
	'large Large LARGE huge Huge over atop choose brace brack hline hdashline nonumber notag').split(' ')) {
	hiddenCommands['\\' + name] = '';
}
for (const name of ['color', 'tag', 'tag*', 'label']) { hiddenCommands['\\' + name] = 'r'; }

/** Environments, with the arguments that come after the name. */
export const environments: Record<string, string> = {
	'matrix': '', 'pmatrix': '', 'bmatrix': '', 'Bmatrix': '', 'vmatrix': '', 'Vmatrix': '', 'smallmatrix': '',
	'cases': '', 'dcases': '', 'rcases': '', 'aligned': '', 'align': '', 'align*': '', 'gathered': '', 'gather': '',
	'gather*': '', 'split': '', 'equation': '', 'equation*': '', 'array': 'r', 'alignedat': 'r', 'alignat': 'r',
	'alignat*': 'r',
};

/** Structures whose rows are displayed one above the other: indices of the arguments from top to bottom. */
export const verticalOrder: Record<string, number[]> = {
	'\\frac': [0, 1], '\\dfrac': [0, 1], '\\tfrac': [0, 1], '\\cfrac': [0, 1],
	'\\binom': [0, 1], '\\dbinom': [0, 1], '\\tbinom': [0, 1],
	'\\overset': [0, 1], '\\stackrel': [0, 1], '\\underset': [1, 0],
};

/** `Tab` cycles through the variants. A piece of source can occur only once across all the cycles. */
const symbolCycles: string[][] = [
	['a', '\\alpha'], ['b', '\\beta'], ['c', '\\mathfrak{c}'], ['d', '\\delta', '\\partial', '\\mathrm{d}'],
	['e', '\\varepsilon', '\\epsilon', '\\mathrm{e}'], ['f', '\\phi', '\\varphi'], ['g', '\\gamma'], ['h', '\\eta', '\\hbar'],
	['i', '\\iota', '\\mathrm{i}', '\\imath'], ['j', '\\theta', '\\vartheta', '\\jmath'], ['k', '\\kappa', '\\varkappa'],
	['l', '\\lambda', '\\ell'], ['m', '\\mu'], ['n', '\\nu'], ['o', '\\omicron', '\\circ'], ['p', '\\pi', '\\varpi'],
	['q', '\\chi'], ['r', '\\rho', '\\varrho'], ['s', '\\sigma', '\\varsigma'], ['t', '\\tau'], ['u', '\\upsilon'],
	['w', '\\omega'], ['x', '\\xi'], ['y', '\\psi'], ['z', '\\zeta'],
	['A', '\\forall', '\\mathbb{A}', '\\mathcal{A}'], ['B', '\\mathbb{B}', '\\mathcal{B}'], ['C', '\\mathbb{C}', '\\mathcal{C}'],
	['D', '\\Delta', '\\nabla', '\\mathcal{D}'], ['E', '\\exists', '\\mathbb{E}', '\\mathcal{E}'], ['F', '\\Phi', '\\mathbb{F}', '\\mathcal{F}'],
	['G', '\\Gamma', '\\mathcal{G}'], ['H', '\\mathbb{H}', '\\mathcal{H}'], ['I', '\\int', '\\iint', '\\iiint', '\\oint'],
	['J', '\\Theta', '\\mathcal{J}'], ['K', '\\mathbb{K}', '\\mathcal{K}'], ['L', '\\Lambda', '\\mathcal{L}'],
	['M', '\\mathcal{M}'], ['N', '\\mathbb{N}', '\\mathcal{N}'], ['O', '\\Omega', '\\mathcal{O}'],
	['P', '\\Pi', '\\prod', '\\mathbb{P}', '\\mathcal{P}'], ['Q', '\\mathbb{Q}', '\\mathcal{Q}'], ['R', '\\mathbb{R}', '\\mathcal{R}', '\\Re'],
	['S', '\\Sigma', '\\sum', '\\mathcal{S}'], ['T', '\\mathbb{T}', '\\mathcal{T}', '\\top', '\\bot'], ['U', '\\Upsilon', '\\mathcal{U}'],
	['V', '\\mathcal{V}'], ['W', '\\mathcal{W}'], ['X', '\\Xi', '\\mathcal{X}'], ['Y', '\\Psi', '\\mathcal{Y}'],
	['Z', '\\mathbb{Z}', '\\mathcal{Z}'],
	['0', '\\emptyset', '\\varnothing'], ['8', '\\infty'],
	['<', '\\in', '\\subset', '\\prec', '\\langle', '\\ll'], ['>', '\\ni', '\\supset', '\\succ', '\\rangle', '\\gg'],
	['\\leq', '\\leqslant', '\\subseteq', '\\preceq'], ['\\geq', '\\geqslant', '\\supseteq', '\\succeq'],
	['\\le', '\\leqq'], ['\\ge', '\\geqq'],
	['=', '\\equiv', '\\triangleq', '\\asymp'], ['\\neq', '\\not\\equiv', '\\nsim'], ['\\sim', '\\simeq', '\\approx', '\\cong', '\\propto'],
	['+', '\\pm', '\\oplus', '\\uplus'], ['-', '\\mp', '\\ominus'], ['*', '\\cdot', '\\times', '\\otimes', '\\ast'],
	['/', '\\div', '\\setminus', '\\oslash'], ['|', '\\mid', '\\parallel', '\\|'], ['!', '\\neg'], ['@', '\\bullet', '\\star', '\\odot'],
	['\\wedge', '\\cap', '\\bigwedge', '\\bigcap'], ['\\vee', '\\cup', '\\bigvee', '\\bigcup'],
	['\\to', '\\longrightarrow', '\\mapsto', '\\longmapsto', '\\hookrightarrow'], ['\\leftarrow', '\\longleftarrow', '\\gets'],
	['\\leftrightarrow', '\\longleftrightarrow', '\\rightleftharpoons'],
	['\\Rightarrow', '\\implies', '\\vdash', '\\models'], ['\\Leftrightarrow', '\\iff'],
	['\\ldots', '\\cdots', '\\vdots', '\\ddots'],
	[':', '\\colon', '\\coloneqq'], [',', ';'],
	['\\,', '\\:', '\\;', '\\quad', '\\qquad', '\\!'],
];

/** Variants of structures: the contents stay the same. */
const structureCycles: string[][] = [
	['\\frac', '\\dfrac', '\\tfrac', '\\binom'],
	['\\hat', '\\widehat', '\\tilde', '\\widetilde', '\\bar', '\\overline', '\\vec', '\\dot', '\\ddot'],
	['\\mathbf', '\\mathbb', '\\mathcal', '\\mathfrak', '\\mathrm', '\\mathsf', '\\boldsymbol'],
	['\\text', '\\textbf', '\\textit', '\\texttt'],
	['\\overbrace', '\\underbrace'], ['\\overset', '\\underset'],
	['\\xrightarrow', '\\xleftarrow', '\\xRightarrow', '\\xmapsto'],
];
const environmentCycles: string[][] = [
	['pmatrix', 'bmatrix', 'vmatrix', 'Vmatrix', 'Bmatrix', 'matrix'], ['cases', 'rcases'], ['aligned', 'gathered'],
];

function cycleLookup(cycles: string[][]) {
	const positions = new Map<string, [string[], number]>();
	for (const cycle of cycles) {
		cycle.forEach((item, index) => {
			if (positions.has(item)) { throw new Error(`Variant listed twice: ${item}`); }
			positions.set(item, [cycle, index]);
		});
	}
	return (item: string, step: number): string | null => {
		const found = positions.get(item);
		if (!found) { return null; }
		const [cycle, index] = found;
		return cycle[(index + step + cycle.length) % cycle.length];
	};
}
export const nextSymbol = cycleLookup(symbolCycles);
export const nextStructure = cycleLookup(structureCycles);
export const nextEnvironment = cycleLookup(environmentCycles);

/** Typing the key after the symbol replaces the symbol. Sequences that are likely to be meant literally are left out,
 * e.g. `<-` in `x<-1`, `|-` in `|x|-1`, `!=` in `n!=6`. */
export const keySequences: Record<string, Record<string, string>> = {
	'-': { '>': '\\to', '+': '\\mp' },
	'+': { '-': '\\pm' },
	'<': { '=': '\\leq', '<': '\\ll' },
	'>': { '=': '\\geq', '>': '\\gg' },
	'=': { '>': '\\Rightarrow', '=': '\\equiv' },
	'/': { '=': '\\neq' },
	':': { '=': '\\coloneqq' },
	'\\leq': { '>': '\\Leftrightarrow' },
	'\\sim': { '~': '\\approx', '=': '\\simeq' },
	'\\simeq': { '~': '\\cong' },
};

/** Keys that have a special meaning in LaTeX, and what they enter in a formula. */
export const keySymbols: Record<string, string> = {
	'~': '\\sim', '&': '\\wedge', '%': '\\%', '#': '\\#', ' ': '\\,',
};

/** Other commands offered when completing what is typed after the backslash. */
const otherCommands = (
	'sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh exp log ln lg lim liminf limsup max min sup inf arg det dim gcd ' +
	'hom ker deg Pr mod bmod sum prod coprod int iint iiint oint bigcup bigcap bigvee bigwedge bigoplus bigotimes ' +
	'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega ' +
	'varepsilon vartheta varpi varrho varsigma varphi Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega ' +
	'infty partial nabla forall exists nexists emptyset varnothing neg lnot land lor top bot angle triangle square ' +
	'in notin ni subset supset subseteq supseteq subsetneq supsetneq cup cap setminus times div cdot pm mp ast star circ bullet ' +
	'oplus ominus otimes oslash odot wedge vee le leq ge geq ne neq ll gg equiv sim simeq approx cong propto prec succ preceq ' +
	'succeq perp parallel mid nmid vdash dashv models to gets rightarrow leftarrow Rightarrow Leftarrow leftrightarrow ' +
	'Leftrightarrow longrightarrow longleftarrow Longrightarrow mapsto longmapsto hookrightarrow hookleftarrow uparrow downarrow ' +
	'implies impliedby iff ldots cdots vdots ddots dots quad qquad ell hbar Re Im aleph wp prime dagger ddagger ' +
	'langle rangle lfloor rfloor lceil rceil lvert rvert lVert rVert vert Vert colon coloneqq therefore because ' +
	'triangleleft triangleright trianglelefteq bowtie checkmark blacksquare copyright').split(' ');

/** The most common completions come first. */
const favorites = ['frac', 'sqrt', 'sum', 'int', 'alpha', 'beta', 'text', 'infty', 'in', 'to', 'partial', 'lim', 'mathbb', 'mathbf',
	'mathcal', 'pmatrix', 'cases', 'leq', 'geq', 'neq', 'left'];

/** They replace the delimiters of a formula, rather than being used inside of it. */
const displayOnly = /^(equation|align|gather|alignat|split)\*?$/;

export const completions: string[] = Array.from(new Set([
	...favorites, ...otherCommands,
	...Object.keys(commandArguments).filter(name => commandArguments[name] !== 'd' && commandArguments[name] !== 'r')
		.map(name => name.substring(1)),
	...Object.keys(environments).filter(name => environments[name] === '' && !displayOnly.test(name)), 'displaystyle', 'textstyle',
]));

export function complete(prefix: string): string[] {
	const matching = completions.filter(name => name.startsWith(prefix));
	const rank = (name: string) => {
		if (name === prefix) { return -1; }
		const index = favorites.indexOf(name);
		return index >= 0 ? index : favorites.length + name.length;
	};
	return matching.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
}
