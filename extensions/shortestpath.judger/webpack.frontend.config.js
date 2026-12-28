/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// allow-any-unicode-comment-file
//@ts-check

'use strict';

const path = require('path');
const CopyPlugin = require('copy-webpack-plugin');
const esbuild = require('esbuild');

/**@type {import('webpack').Configuration}*/
const config = {
	target: 'web', // vscode extensions run in a Node.js-context 📖 -> https://webpack.js.org/configuration/node/
	entry: { frontend: './src/webview/frontend/App.tsx', dashboard: './src/webview/frontend/Dashboard.tsx' }, // the entry point of this extension, 📖 -> https://webpack.js.org/configuration/entry-context/
	output: {
		// the bundle is stored in the 'dist' folder (check package.json), 📖 -> https://webpack.js.org/configuration/output/
		path: path.resolve(__dirname, 'dist'),
		// The extension and native runner also write to dist.
		clean: { keep: file => file !== 'tokens.css' },
		filename: '[name].module.js',
		libraryTarget: 'window',
		devtoolModuleFilenameTemplate: '../[resource-path]',
	},
	devtool: false,
	externals: {
		vscode: 'vscode', // the vscode-module is created on-the-fly and must be excluded. Add other modules that cannot be webpack'ed, 📖 -> https://webpack.js.org/configuration/externals/
	},
	resolve: {
		// support reading TypeScript and JavaScript files, 📖 -> https://github.com/TypeStrong/ts-loader
		extensions: ['.ts', '.js', '.tsx'],
	},
	module: {
		rules: [
			{
				test: /(\.tsx|\.ts)\b/,
				exclude: /node_modules/,
				use: [
					{
						loader: 'ts-loader',
					},
				],
			},
		],
	},
	plugins: [
		// Resolve @imports once at build time. Embedded panels inject app.css
		// into an @scope rule, where the browser cannot load nested @imports.
		compiler => {
			compiler.hooks.thisCompilation.tap('JudgerStyles', compilation => {
				compilation.hooks.processAssets.tapPromise('JudgerStyles', async () => {
					const result = await esbuild.build({
						absWorkingDir: __dirname,
						entryPoints: ['src/webview/frontend/app.css', 'src/webview/frontend/dashboard.css'],
						outdir: 'dist', bundle: true, minifyWhitespace: true, write: false, metafile: true,
					});
					for (const input of Object.keys(result.metafile.inputs)) {
						compilation.fileDependencies.add(path.resolve(__dirname, input));
					}
					for (const output of result.outputFiles) {
						compilation.emitAsset(path.basename(output.path), new compiler.webpack.sources.RawSource(output.text));
					}
				});
			});
		},
		new CopyPlugin({
			patterns: [
				{ from: 'src/webview/frontend/index.html', to: 'index.html' },
				{
					from: 'src/webview/frontend/meow.mp3',
					to: 'meow.mp3',
				},
				{
					from: 'node_modules/@vscode/codicons/dist/codicon.css',
					to: 'codicon.css',
				},
				{
					from: 'node_modules/@vscode/codicons/dist/codicon.ttf',
					to: 'codicon.ttf',
				},
			],
		}),
	],
};
module.exports = config;
