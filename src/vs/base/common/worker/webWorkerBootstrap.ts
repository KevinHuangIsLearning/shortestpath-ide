/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWebWorkerServerRequestHandler, IWebWorkerServerRequestHandlerFactory, WebWorkerServer } from './webWorker.js';

type MessageEvent = {
	data: unknown;
};

declare const globalThis: {
	postMessage: (message: any, transfer?: ArrayBuffer[]) => void;
	onmessage: (event: MessageEvent) => void;
};

let initialized = false;

// Only opt in when the worker gives up ownership of every ArrayBuffer it sends.
interface WorkerOptions {
	readonly transferBuffers?: boolean;
}

export function initialize<T extends IWebWorkerServerRequestHandler>(factory: IWebWorkerServerRequestHandlerFactory<T>, options?: WorkerOptions) {
	if (initialized) {
		throw new Error('WebWorker already initialized!');
	}
	initialized = true;

	const webWorkerServer = new WebWorkerServer<T>(
		(msg, transfer) => globalThis.postMessage(msg, options?.transferBuffers ? transfer : undefined),
		(workerServer) => factory(workerServer)
	);

	globalThis.onmessage = (e: MessageEvent) => {
		webWorkerServer.onmessage(e.data);
	};

	return webWorkerServer;
}

export function bootstrapWebWorker(factory: IWebWorkerServerRequestHandlerFactory<any>, options?: WorkerOptions) {
	globalThis.onmessage = (_e: MessageEvent) => {
		// Ignore first message in this case and initialize if not yet initialized
		if (!initialized) {
			initialize(factory, options);
		}
	};
}
