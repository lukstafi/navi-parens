/** Bundles the webview of the Markmacs Editor into `out/markmacs/webview`. With `--watch`, continues to update it. */
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const target = path.join(root, 'out', 'markmacs', 'webview');

function copyStatic() {
	fs.mkdirSync(path.join(target, 'fonts'), { recursive: true });
	const katex = path.join(root, 'node_modules', 'katex', 'dist');
	fs.copyFileSync(path.join(katex, 'katex.min.css'), path.join(target, 'katex.min.css'));
	for (const font of fs.readdirSync(path.join(katex, 'fonts')).filter(name => name.endsWith('.woff2'))) {
		fs.copyFileSync(path.join(katex, 'fonts', font), path.join(target, 'fonts', font));
	}
}

/** The bundle contains these libraries. */
function copyLicenses() {
	const packages = ['katex', 'markdown-it', ...Object.keys(require('markdown-it/package.json').dependencies)];
	const licenses = packages.map(name => {
		const folder = path.join(root, 'node_modules', name);
		const file = fs.readdirSync(folder).find(entry => /^licen[sc]e/i.test(entry));
		if (!file) { throw new Error(`No license file in ${folder}`); }
		return `${name}\n\n${fs.readFileSync(path.join(folder, file), 'utf8')}`;
	});
	fs.writeFileSync(path.join(target, 'LICENSES.txt'), licenses.join('\n\n' + '-'.repeat(80) + '\n\n'));
}

async function main() {
	copyStatic();
	copyLicenses();
	const source = path.join(root, 'src', 'markmacs', 'webview');
	const context = await esbuild.context({
		entryPoints: [path.join(source, 'main.ts'), path.join(source, 'style.css')],
		outdir: target,
		bundle: true,
		format: 'iife',
		target: 'chrome108',
		minify: !process.argv.includes('--watch'),
		sourcemap: process.argv.includes('--watch') ? 'inline' : false,
		logLevel: 'info',
	});
	if (process.argv.includes('--watch')) {
		await context.watch();
	} else {
		await context.rebuild();
		await context.dispose();
	}
}

main().catch(() => process.exit(1));
