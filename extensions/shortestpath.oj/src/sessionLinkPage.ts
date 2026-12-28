/*---------------------------------------------------------------------------------------------
 *  Copyright (c) 2026 ShortestPath IDE contributors.
 *  Licensed under the GPL-3.0-or-later license. See LICENSE in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface SessionPage { readonly id: string; close(): PromiseLike<void> }

/** One hidden tab for the duration of an exchange, including its final status messages. */
export class SessionLinkPage {
	private page?: SessionPage;
	private opening = false;
	private wanted = false;
	private disposed = false;
	private retry?: ReturnType<typeof setTimeout>;
	private deadline?: ReturnType<typeof setTimeout>;
	private idle?: ReturnType<typeof setTimeout>;
	private attempt = 0;

	constructor(private readonly url: string, private readonly open: (url: string) => PromiseLike<SessionPage>, private readonly unavailable: () => void) { }

	start(): void {
		if (this.disposed) { return; }
		clearTimeout(this.idle);
		this.idle = undefined;
		this.wanted = true;
		if (this.opening || this.page || this.retry) { return; }
		this.opening = true;
		void Promise.resolve().then(() => this.open(this.url)).then(page => {
			this.opening = false;
			this.page = page;
			if (!this.wanted) { this.stop(); return; }
			this.deadline = setTimeout(() => {
				this.closePage();
				this.schedule();
			}, 35_000);
		}, () => {
			this.opening = false;
			if (!this.wanted) { return; }
			this.unavailable();
			this.schedule();
		});
	}

	settle(): void {
		if (!this.wanted || this.idle) { return; }
		this.idle = setTimeout(() => this.stop(), 500);
	}

	pageClosed(id: string): void {
		if (this.page?.id !== id) { return; }
		clearTimeout(this.deadline);
		this.page = undefined;
		if (this.idle) { this.stop(); return; }
		this.schedule();
	}

	private closePage(): void {
		const page = this.page;
		this.page = undefined;
		if (page) { void Promise.resolve(page.close()).catch(this.unavailable); }
	}

	private schedule(): void {
		if (!this.wanted || this.attempt >= 3) { this.stop(); return; }
		this.retry = setTimeout(() => {
			this.retry = undefined;
			this.start();
		}, 1000 * 2 ** this.attempt++);
	}

	stop(): void {
		this.wanted = false;
		this.attempt = 0;
		clearTimeout(this.retry);
		this.retry = undefined;
		clearTimeout(this.deadline);
		clearTimeout(this.idle);
		this.idle = undefined;
		this.closePage();
	}

	dispose(): void { this.disposed = true; this.stop(); }
}
