/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//@ts-check

'use strict';

const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const child_process = require('child_process');
const fs = require('fs');

const vditorSource = path.join(__dirname, 'node_modules', 'vditor', 'dist');

/** @param {string} file */
function isVditorRuntimeAsset(file) {
	const name = path.relative(vditorSource, file).split(path.sep).join('/');
	// Both problem-notes.js (also used by Draw) and markdown-editor.js use
	// KaTeX and switch between these two highlight.js themes.
	if (name.startsWith('js/highlight.js/styles/') && name.endsWith('.css')) {
		return name.endsWith('/github.min.css') || name.endsWith('/github-dark.min.css');
	}
	return !name.endsWith('.d.ts') && name !== 'index.js' && name !== 'method.js'
		&& !(name.startsWith('js/mathjax/') && name.endsWith('.js'));
}

/**@type {import('webpack').Configuration}*/
const config = {
	// allow-any-unicode-next-line
	target: 'node', // vscode extensions run in a Node.js-context 📖 -> https://webpack.js.org/configuration/node/
	// allow-any-unicode-next-line
	entry: './src/extension.ts', // the entry point of this extension, 📖 -> https://webpack.js.org/configuration/entry-context/
	output: {
		// allow-any-unicode-next-line
		// the bundle is stored in the 'dist' folder (check package.json), 📖 -> https://webpack.js.org/configuration/output/
		path: path.resolve(__dirname, 'dist'),
		// Other builds share dist. Clean only Vditor and obsolete extension chunks.
		clean: { keep: file => !file.startsWith('vditor/') && !/^[^/]+\.extension\.js$/.test(file) },
		filename: 'extension.js',
		libraryTarget: 'commonjs2',
		// devtoolModuleFilenameTemplate: '../[resource-path]',
	},
	devtool: false,
	externals: {
		// allow-any-unicode-next-line
		vscode: 'commonjs vscode', // the vscode-module is created on-the-fly and must be excluded. Add other modules that cannot be webpack'ed, 📖 -> https://webpack.js.org/configuration/externals/
	},
	resolve: {
		// allow-any-unicode-next-line
		// support reading TypeScript and JavaScript files, 📖 -> https://github.com/TypeStrong/ts-loader
		extensions: ['.ts', '.js'],
	},
	module: {
		rules: [
			{
				test: /\.ts$/,
				exclude: [/node_modules/, /src\/webview\/frontend/],
				use: [
					{
						loader: 'ts-loader',
						options: { compilerOptions: { module: 'esnext', moduleResolution: 'node' } },
					},
				],
			},
		],
	},
	plugins: [
		{
			apply: (compiler) => {
				compiler.hooks.compile.tap('CompileTimeData', () => {
					fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
					child_process.execFileSync('rustc', [
						'--target', 'wasm32-unknown-unknown', '--crate-type', 'cdylib',
						'-O', '-C', 'strip=symbols', 'src/output_comparison.rs', '-o', 'dist/output_comparison.wasm',
					], { cwd: __dirname });
					const gitCommitHash =
						child_process
							.execSync('git rev-parse HEAD')
							.toString() || 'unknown git commit hash';
					const licenseString =
						fs
							.readFileSync(
								path.join(__dirname, 'LICENSE'),
								'utf8',
							)
							.toString() || 'unknown license';
					const dateTime = new Date().toISOString();
					const generatedDict = {
						gitCommitHash,
						licenseString,
						dateTime,
					};

					const generatedJsonPath = path.join(
						__dirname,
						'dist',
						'static',
						'generated.json',
					);
					console.log(
						`Writing generated.json to ${generatedJsonPath}`,
					);
					fs.mkdirSync(path.dirname(generatedJsonPath), {
						recursive: true,
					});
					fs.writeFileSync(
						generatedJsonPath,
						JSON.stringify(generatedDict, null, 2),
					);
				});
				compiler.hooks.afterCompile.tap('WatchComparator', compilation => {
					compilation.fileDependencies.add(path.join(__dirname, 'src/output_comparison.rs'));
				});
			},
		},
		new CopyPlugin({
			patterns: [
				{
					from: 'src/webview/frontend/index.html',
					to: 'frontend/index.html',
				},
				{ from: 'static', to: 'static', globOptions: { ignore: ['**/*.user.js'] } },
				{ from: vditorSource, to: 'vditor/dist', filter: isVditorRuntimeAsset, info: { minimized: true } },
				{ from: 'static/userscripts', to: 'static/userscripts', info: { minimized: true } },
			],
		}),
	],
};
module.exports = config;
