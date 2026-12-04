import {
	createLatestTaskScheduler,
} from '../webview/judgeLifecycle';


describe('Judge editor lifecycle', () => {

	test('runs only the settled tab transition', () => {
		const callbacks: Array<() => void> = [];
		const cancelled = new Set<() => void>();
		const scheduler = createLatestTaskScheduler(
			(task) => {
				callbacks.push(task);
				return task;
			},
			(task) => cancelled.add(task),
		);
		const executed: string[] = [];

		scheduler.schedule(() => executed.push('A'));
		scheduler.schedule(() => executed.push('B'));
		callbacks.forEach((task) => {
			if (!cancelled.has(task)) {
				task();
			}
		});

		expect(executed).toEqual(['B']);
	});
});
