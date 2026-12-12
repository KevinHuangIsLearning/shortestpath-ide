/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *---------------------------------------------------------------------------------------------
 *  Modifications Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ITerminalLogService } from '../../../../../../platform/terminal/common/terminal.js';
import type { RunInTerminalToolTelemetry } from '../runInTerminalToolTelemetry.js';
import { TreeSitterCommandParser } from '../treeSitterCommandParser.js';
import type { ICommandLineAnalyzer } from './commandLineAnalyzer/commandLineAnalyzer.js';
import { CommandLineAutoApproveAnalyzer } from './commandLineAnalyzer/commandLineAutoApproveAnalyzer.js';
import { CommandLineFileWriteAnalyzer } from './commandLineAnalyzer/commandLineFileWriteAnalyzer.js';
import { CommandLineSandboxAnalyzer } from './commandLineAnalyzer/commandLineSandboxAnalyzer.js';
import type { ICommandLinePresenter } from './commandLinePresenter/commandLinePresenter.js';
import { NodeCommandLinePresenter } from './commandLinePresenter/nodeCommandLinePresenter.js';
import { PythonCommandLinePresenter } from './commandLinePresenter/pythonCommandLinePresenter.js';
import { RubyCommandLinePresenter } from './commandLinePresenter/rubyCommandLinePresenter.js';
import { SandboxedCommandLinePresenter } from './commandLinePresenter/sandboxedCommandLinePresenter.js';
import type { ICommandLineRewriter } from './commandLineRewriter/commandLineRewriter.js';
import { CommandLineBackgroundDetachRewriter } from './commandLineRewriter/commandLineBackgroundDetachRewriter.js';
import { CommandLineCdPrefixRewriter } from './commandLineRewriter/commandLineCdPrefixRewriter.js';
import { CommandLinePreventHistoryRewriter } from './commandLineRewriter/commandLinePreventHistoryRewriter.js';
import { CommandLinePwshChainOperatorRewriter } from './commandLineRewriter/commandLinePwshChainOperatorRewriter.js';
import { CommandLineSandboxRewriter } from './commandLineRewriter/commandLineSandboxRewriter.js';

export class TerminalCommandPreparation extends Disposable {
	readonly rewriters: readonly ICommandLineRewriter[];
	readonly analyzers: readonly ICommandLineAnalyzer[];
	readonly autoApproveAnalyzer: ICommandLineAnalyzer;
	readonly presenters: readonly ICommandLinePresenter[];

	constructor(
		enableSandboxRewriting: boolean,
		telemetry: RunInTerminalToolTelemetry,
		@IInstantiationService instantiationService: IInstantiationService,
		@ITerminalLogService logService: ITerminalLogService,
	) {
		super();
		const parser = this._register(instantiationService.createInstance(TreeSitterCommandParser));
		const rewriters: ICommandLineRewriter[] = [
			this._register(instantiationService.createInstance(CommandLineCdPrefixRewriter)),
			this._register(instantiationService.createInstance(CommandLinePwshChainOperatorRewriter, parser)),
		];
		if (enableSandboxRewriting) {
			rewriters.push(this._register(instantiationService.createInstance(CommandLineSandboxRewriter, parser)));
		}
		// Detach the entire sandbox runtime, then add the leading space to the final command.
		rewriters.push(
			this._register(instantiationService.createInstance(CommandLineBackgroundDetachRewriter)),
			this._register(instantiationService.createInstance(CommandLinePreventHistoryRewriter)),
		);
		this.rewriters = rewriters;

		const fileWriteAnalyzer = this._register(instantiationService.createInstance(CommandLineFileWriteAnalyzer, parser, (message, args) => logService.info(`RunInTerminalTool#CommandLineFileWriteAnalyzer: ${message}`, args)));
		this.autoApproveAnalyzer = this._register(instantiationService.createInstance(CommandLineAutoApproveAnalyzer, parser, telemetry, (message, args) => logService.info(`RunInTerminalTool#CommandLineAutoApproveAnalyzer: ${message}`, args)));
		const analyzers = [fileWriteAnalyzer, this.autoApproveAnalyzer];
		if (enableSandboxRewriting) {
			analyzers.push(this._register(instantiationService.createInstance(CommandLineSandboxAnalyzer)));
		}
		this.analyzers = analyzers;
		this.presenters = [
			instantiationService.createInstance(SandboxedCommandLinePresenter),
			new NodeCommandLinePresenter(),
			new PythonCommandLinePresenter(),
			new RubyCommandLinePresenter(),
		];
	}
}
