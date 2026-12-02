/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
#ifndef SHORTESTPATH_JUDGER_STDIO
#define SHORTESTPATH_JUDGER_STDIO
#ifdef __cplusplus
#include <cstdio>
// Function-like interception keeps both freopen(...) and std::freopen(...) valid.
// freopen on stdin/stdout is intentionally disabled; other streams retain normal behavior.
namespace shortestpath_judger {
inline FILE* preserveStdio(const char* file, const char* mode, FILE* stream) {
	return stream == stdin || stream == stdout ? stream : std::freopen(file, mode, stream);
}
}
// Import the adapter alongside std::freopen for qualified OI source calls.
namespace std { using ::shortestpath_judger::preserveStdio; }
using shortestpath_judger::preserveStdio;
#else
#include <stdio.h>
static inline FILE* preserveStdio(const char* file, const char* mode, FILE* stream) {
	return stream == stdin || stream == stdout ? stream : freopen(file, mode, stream);
}
#endif
#define freopen preserveStdio
#endif
