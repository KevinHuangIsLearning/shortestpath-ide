/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

// Read only the benchmark's process tree. A process can exit after ps lists it.
int main(int argc, char **argv) {
	for (int i = 1; i < argc; i++) {
		const pid_t pid = atoi(argv[i]);
		struct rusage_info_v2 usage = {0};
		if (pid > 0 && proc_pid_rusage(pid, RUSAGE_INFO_V2, (rusage_info_t *)&usage) == 0) {
			printf("%d %llu\n", pid, (unsigned long long)usage.ri_phys_footprint);
		}
	}
	return 0;
}
