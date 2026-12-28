/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/shortestPathNewTab.css';
import { $, addDisposableListener, append, Dimension } from '../../../../base/browser/dom.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../base/common/network.js';
import { dirname } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { ILabelService } from '../../../../platform/label/common/label.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { EditorPane } from '../../../browser/parts/editor/editorPane.js';
import { isResourceEditorInput } from '../../../common/editor.js';
import { IEditorGroup, IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IHistoryService } from '../../../services/history/common/history.js';
import { localizeNewTab } from './shortestPathNewTabInput.js';

export class ShortestPathNewTabEditor extends EditorPane {

	// Do not derive this identifier from the class name. Production workbench
	// bundles are minified, where class names are not a stable editor ID.
	static readonly ID = 'workbench.editor.shortestPathNewTab';
	private readonly recentActions = this._register(new DisposableStore());
	private recentSection: HTMLElement | undefined;

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@ICommandService private readonly commandService: ICommandService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IOpenerService private readonly openerService: IOpenerService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IHistoryService private readonly historyService: IHistoryService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IEditorService private readonly editorService: IEditorService,
		@ILabelService private readonly labelService: ILabelService,
	) {
		super(ShortestPathNewTabEditor.ID, group, telemetryService, themeService, storageService);
	}

	protected override createEditor(parent: HTMLElement): void {
		const container = append(parent, $('.shortestpath-new-tab'));
		const content = append(container, $('.shortestpath-new-tab-content'));
		append(content, $('h1', undefined, localizeNewTab('ShortestPath IDE', 'ShortestPath IDE')));
		// Group file actions separately from documentation and support links.
		const columns = append(content, $('.shortestpath-new-tab-columns'));
		// allow-any-unicode-next-line
		const fileActions = this.addColumn(columns, localizeNewTab('Start', '开始'));
		// allow-any-unicode-next-line
		const toolActions = this.addColumn(columns, localizeNewTab('Tools & Resources', '工具与资源'));

		// allow-any-unicode-next-line
		const homeAction = this.addAction(fileActions, localizeNewTab('Open Home', '打开主页'), 'codicon-home', () => this.commandService.executeCommand('shortestpath.homepage.open'));
		const updateHomeAction = () => { homeAction.hidden = this.contextKeyService.getContextKeyValue<boolean>('shortestpath.homepageEnabled') !== true; };
		updateHomeAction();
		this._register(this.contextKeyService.onDidChangeContext(event => {
			if (event.affectsSome(new Set(['shortestpath.homepageEnabled']))) { updateHomeAction(); }
		}));

		// allow-any-unicode-next-line
		this.addAction(fileActions, localizeNewTab('New File', '新建文件'), 'codicon-new-file', () => this.commandService.executeCommand('workbench.action.files.newUntitledFile', { languageId: this.configurationService.getValue<string>('shortestpath.newFile.defaultLanguage') || 'cpp' }));

		// allow-any-unicode-next-line
		this.addAction(fileActions, localizeNewTab('New Browser Tab', '新建浏览器标签页'), 'codicon-globe', () => this.commandService.executeCommand('shortestpath.browser.newTab'));

		// allow-any-unicode-next-line
		this.addAction(fileActions, localizeNewTab('Open File…', '打开文件…'), 'codicon-folder-opened', () => this.commandService.executeCommand('workbench.action.files.openFile'));

		// allow-any-unicode-next-line
		const openFolderAction = this.addAction(fileActions, localizeNewTab('Open Folder…', '打开文件夹…'), 'codicon-folder', () => this.commandService.executeCommand('workbench.action.files.openFolder'));
		const updateFolderAction = () => {
			openFolderAction.hidden = this.workspaceContextService.getWorkspace().folders.length > 0;
		};
		updateFolderAction();
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(updateFolderAction));
		// allow-any-unicode-next-line
		this.addAction(fileActions, localizeNewTab('Open ShortestPath OJ', '打开 ShortestPath OJ'), 'codicon-mortar-board', () => this.commandService.executeCommand('shortestpath.mode.browse'));

		// allow-any-unicode-next-line
		this.addAction(toolActions, localizeNewTab('View Documentation', '查看文档'), 'codicon-book', () => this.openerService.open(URI.parse('https://kevinhuang.feishu.cn/wiki/LLBBwJQQGil2NnkJXWxcAeaLndd'), { openExternal: true }));

		// allow-any-unicode-next-line
		this.addAction(toolActions, localizeNewTab('Report a Bug', '报告问题'), 'codicon-bug', () => this.openerService.open(URI.parse('https://github.com/KevinHuangIsLearning/shortestpath-ide/issues/new'), { openExternal: true }));

		// allow-any-unicode-next-line
		this.addAction(toolActions, localizeNewTab('Buy Me a Coffee', '请我喝杯咖啡'), 'codicon-coffee', () => this.commandService.executeCommand('workbench.action.browser.open', 'https://kevinhuang.feishu.cn/wiki/Z6a6w3M9riOFXXkXLAoc1G7inJd'));

		this.recentSection = append(content, $('section.shortestpath-new-tab-recent'));
		this.renderRecentFiles();
		// The history service loads persisted files after the editor groups are restored.
		if (!this.editorGroupsService.isReady) {
			void this.editorGroupsService.whenReady.then(() => {
				if (!this.recentActions.isDisposed) { this.renderRecentFiles(); }
			});
		}
	}

	protected override setEditorVisible(visible: boolean): void {
		super.setEditorVisible(visible);
		if (visible) { this.renderRecentFiles(); }
	}

	private renderRecentFiles(): void {
		const section = this.recentSection;
		if (!section) { return; }
		this.recentActions.clear();
		section.replaceChildren();
		const files = this.historyService.getHistory().filter(isResourceEditorInput)
			.filter(({ resource }) => resource.scheme === Schemas.file || resource.scheme === Schemas.vscodeRemote)
			.slice(0, 6);
		section.hidden = files.length === 0;
		if (!files.length) { return; }
		// allow-any-unicode-next-line
		append(section, $('h2', undefined, localizeNewTab('Recent Files', '最近文件')));
		const list = append(section, $('.shortestpath-new-tab-actions'));
		for (const input of files) {
			const button = this.addAction(list, this.labelService.getUriBasenameLabel(input.resource), 'codicon-file', () => this.editorService.openEditor(input, this.group), this.recentActions);
			const directory = this.labelService.getUriLabel(dirname(input.resource), { relative: true });
			if (directory) {
				append(button, $('span.shortestpath-new-tab-directory', undefined, directory));
			}
		}
	}

	private addColumn(parent: HTMLElement, title: string): HTMLElement {
		const column = append(parent, $('section.shortestpath-new-tab-column'));
		append(column, $('h2', undefined, title));
		return append(column, $('.shortestpath-new-tab-actions'));
	}

	private addAction(parent: HTMLElement, label: string, icon: string, run: () => Thenable<unknown>, listeners: DisposableStore = this._store): HTMLElement {
		const button = append(parent, $('button.shortestpath-new-tab-action', { type: 'button' }));
		append(button, $(`span.codicon.${icon}`, { 'aria-hidden': 'true' }));
		append(button, $('span', undefined, label));
		listeners.add(addDisposableListener(button, 'click', () => void run()));
		return button;
	}

	override focus(): void {
		this.getContainer()?.focus();
	}

	override layout(_dimension: Dimension): void { }
}
