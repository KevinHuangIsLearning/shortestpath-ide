/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mark } from './vs/base/common/performance.js';
import { enableNodeCompileCache } from './vs/base/node/nodeCompileCache.js';

mark('code/didEnterMain');
enableNodeCompileCache('main');

mark('code/willImportMainImpl');
await import('./mainImpl.js');
