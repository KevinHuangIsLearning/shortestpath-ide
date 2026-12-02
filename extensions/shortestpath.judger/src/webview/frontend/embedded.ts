// The parent owns the VS Code API. The isolated frame uses the sidebar protocol.
export { };
const config = JSON.parse(document.currentScript?.getAttribute('data-config') ?? '{}');
Object.assign(window, config);
document.documentElement.classList.add('judger-embedded');
window.addEventListener('protected-reader-ready', () => parent.postMessage({ type: 'judgerReaderReady' }, '*'));
new ResizeObserver(() => parent.postMessage({ type: 'judgerResize', height: document.body.getBoundingClientRect().height }, '*')).observe(document.body);
const originalFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => String(input) === config.generatedJsonUri && config.generatedJson !== undefined
	? Promise.resolve(new Response(JSON.stringify(config.generatedJson), { headers: { 'Content-Type': 'application/json' } }))
	: originalFetch(input, init)) as typeof window.fetch;
let state: object | undefined;
Object.assign(window, {
	vscodeApi: {
		postMessage: (message: object) => parent.postMessage({ type: 'judgerMessage', message }, '*'),
		getState: () => state,
		setState: (value: object) => { state = value; },
	},
});
window.addEventListener('message', event => {
	if (event.source !== parent || event.data?.type !== 'judgerHost') { return; }
	if (event.data.theme) {
		document.body.className = event.data.theme.className;
		document.documentElement.style.cssText = event.data.theme.style;
	}
	if (event.data.message) { window.dispatchEvent(new MessageEvent('message', { data: event.data.message })); }
	if (Array.isArray(event.data.explanations)) {
		Object.assign(window, { sampleExplanations: event.data.explanations });
		window.dispatchEvent(new CustomEvent('judger-explanations', { detail: event.data.explanations }));
	}
});
