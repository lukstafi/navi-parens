import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

/** Settings for the throw-away test profiles. Without them, a fresh profile opens the chat panel, which takes
 * the focus away from the editor, and then built-in commands such as `editor.action.jumpToBracket` do nothing. */
const testSettings = {
	'chat.disableAIFeatures': true,
	'workbench.startupEditor': 'none',
	'workbench.welcomePage.walkthroughs.openOnInstall': false,
	'update.mode': 'none',
	'telemetry.telemetryLevel': 'off',
};

/** Runs one shard of the tests in its own VS Code instance; resolves to the exit code and the captured output. */
function runShard(executable: string, shard: number, shards: number): Promise<{ code: number, output: string }> {
	const extensionDevelopmentPath = path.resolve(__dirname, '../../');
	const extensionTestsPath = path.resolve(__dirname, './suite/index');
	// The profile path must be short: it hosts a unix socket.
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'navi-'));
	fs.mkdirSync(path.join(profile, 'data', 'User'), { recursive: true });
	fs.writeFileSync(path.join(profile, 'data', 'User', 'settings.json'), JSON.stringify(testSettings));
	const args = [
		`--extensionDevelopmentPath=${extensionDevelopmentPath}`,
		`--extensionTestsPath=${extensionTestsPath}`,
		`--user-data-dir=${path.join(profile, 'data')}`,
		`--extensions-dir=${path.join(profile, 'ext')}`,
		'--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--no-sandbox', '--disable-updates',
	];
	const env: NodeJS.ProcessEnv = { ...process.env, naviShard: String(shard), naviShards: String(shards) };
	// Set when running from a VS Code terminal or a git hook started by VS Code: would run Electron as plain node.
	delete env['ELECTRON_RUN_AS_NODE'];
	return new Promise(resolve => {
		let output = '';
		const child = spawn(executable, args, { env });
		child.stdout.on('data', data => output += data);
		child.stderr.on('data', data => output += data);
		child.on('error', err => output += String(err));
		child.on('close', code => {
			fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
			resolve({ code: code ?? 1, output });
		});
	});
}

async function main() {
	try {
		const executable = await downloadAndUnzipVSCode();
		// The tests are independent of each other. Each shard is a whole VS Code, so leave the machine some room.
		const shards = Number(process.env['NAVI_TEST_SHARDS']) ||
			Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
		const results = await Promise.all(
			Array.from({ length: shards }, (_, shard) => runShard(executable, shard, shards)));
		let failed = false;
		results.forEach(({ code, output }, shard) => {
			const summary = output.match(/\d+ (passing|failing|pending).*/g)?.join(', ');
			console.log(`Shard ${shard + 1}/${shards}: ${summary || 'no test results'}`);
			// Also fail when a window exits cleanly but did not get to run the tests.
			if (code !== 0 || !summary) {
				failed = true;
				console.log(output);
			}
		});
		if (failed) {
			throw new Error('There are failing tests.');
		}
	} catch (err) {
		console.error('Failed to run tests:', err);
		process.exit(1);
	}
}

main();
