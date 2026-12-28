/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { UriComponents } from '../../../../../../base/common/uri.js';
import { IWebWorkerServer, IWebWorkerClient } from '../../../../../../base/common/worker/webWorker.js';
import { AnnotationsUpdate, IAnnotationUpdate, ISerializedAnnotation } from '../../../../../../editor/common/model/tokens/annotations.js';
import { deserializeFontTokenOptions, IFontTokenOption } from '../../../../../../editor/common/textModelEvents.js';
import { OffsetRange } from '../../../../../../editor/common/core/ranges/offsetRange.js';
import { StateDeltas } from './textMateTokenizationWorker.worker.js';

// Every line clears its old font overrides, even when the theme sets none.
// Send just the offset pairs in that common case, preserving gaps and empty lines.
export type FontTokenUpdate = ArrayBuffer | ISerializedAnnotation<IFontTokenOption>[];

export function packFontTokens(updates: ISerializedAnnotation<IFontTokenOption>[]): FontTokenUpdate {
	if (updates.some(update => update.annotation !== undefined)) {
		return updates;
	}
	const offsets = new Float64Array(updates.length * 2);
	for (let i = 0; i < updates.length; i++) {
		offsets[2 * i] = updates[i].range.start;
		offsets[2 * i + 1] = updates[i].range.endExclusive;
	}
	return offsets.buffer;
}

export function unpackFontTokens(update: FontTokenUpdate): AnnotationsUpdate<IFontTokenOption> {
	if (Array.isArray(update)) {
		return AnnotationsUpdate.deserialize(update, deserializeFontTokenOptions());
	}
	const offsets = new Float64Array(update);
	const annotations: IAnnotationUpdate<IFontTokenOption>[] = [];
	for (let i = 0; i < offsets.length; i += 2) {
		annotations.push({ range: new OffsetRange(offsets[i], offsets[i + 1]), annotation: undefined });
	}
	return AnnotationsUpdate.create(annotations);
}

export abstract class TextMateWorkerHost {
	public static CHANNEL_NAME = 'textMateWorkerHost';
	public static getChannel(workerServer: IWebWorkerServer): TextMateWorkerHost {
		return workerServer.getChannel<TextMateWorkerHost>(TextMateWorkerHost.CHANNEL_NAME);
	}
	public static setChannel(workerClient: IWebWorkerClient<unknown>, obj: TextMateWorkerHost): void {
		workerClient.setChannel<TextMateWorkerHost>(TextMateWorkerHost.CHANNEL_NAME, obj);
	}

	abstract $readFile(_resource: UriComponents): Promise<string>;
	abstract $setTokensAndStates(controllerId: number, versionId: number, tokens: ArrayBuffer, fontTokens: FontTokenUpdate, lineEndStateDeltas: StateDeltas[]): Promise<void>;
	abstract $reportTokenizationTime(timeMs: number, languageId: string, sourceExtensionId: string | undefined, lineLength: number, isRandomSample: boolean): void;
}
