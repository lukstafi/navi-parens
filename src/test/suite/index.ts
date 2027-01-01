import * as path from 'path';
import * as Mocha from 'mocha';
import * as glob from 'glob';

export function run(): Promise<void> {
	// Create the mocha test
	const mocha = new Mocha({
		ui: 'tdd',
		color: true
	});
	mocha.timeout("600s");

	const testsRoot = path.resolve(__dirname, '..');

	return new Promise((c, e) => {
		glob('**/**.test.js', { cwd: testsRoot }, (err, files) => {
			if (err) {
				return e(err);
			}

			// Add files to the test suite
			files.forEach(f => mocha.addFile(path.resolve(testsRoot, f)));

			try {
				// Each shard runs every `shards`-th test, see `runTest.ts`. A debug session runs all of them.
				const shard = Number(process.env['naviShard'] || 0);
				const shards = Number(process.env['naviShards'] || 1);
				// `loadFiles` is public in the documentation but not in the type definitions.
				(mocha as unknown as { loadFiles(): void }).loadFiles();
				let index = 0;
				const filterSuite = (suite: Mocha.Suite) => {
					suite.tests = suite.tests.filter(() => index++ % shards === shard);
					suite.suites.forEach(filterSuite);
				};
				filterSuite(mocha.suite);
				mocha.files = [];

				// Run the mocha test
				mocha.run(failures => {
					if (failures > 0) {
						e(new Error(`${failures} tests failed.`));
					} else {
						c();
					}
				});
			} catch (err) {
				console.error(err);
				e(err);
			}
		});
	});
}
