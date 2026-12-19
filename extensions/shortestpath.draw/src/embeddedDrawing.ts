/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DraftStorage } from './draftStorage';
import { HostMessage, isClientMessage } from './protocol';

/** Connect the shared canvas protocol to a single independently stored draft. */
export function createEmbeddedDrawing(folder: string, post: (message: HostMessage) => void, language: string) {
	const storage = new DraftStorage(folder);
	const zh = language.toLowerCase().startsWith('zh');
	return {
		async handleMessage(message: unknown): Promise<true | undefined> {
			if (!isClientMessage(message)) { return; }
			if (message.type === 'ready') {
				try { post({ type: 'init', snapshot: await storage.read() }); }
				// allow-any-unicode-next-line
				catch { post({ type: 'init', error: zh ? '无法读取画图，原文件已保留。' : 'Could not load the drawing. The original file was kept.' }); }
			} else if (message.type === 'save') {
				try { await storage.save(message.snapshot); post({ type: 'saved', revision: message.revision }); return true; }
				// allow-any-unicode-next-line
				catch { post({ type: 'saved', revision: message.revision, error: zh ? '无法保存画图。' : 'Could not save the drawing.' }); }
			}
			return undefined;
		},
		flush: () => storage.flush(),
	};
}
