// Passes what someone types into the playground to the program that waits for it. All other requests go to the network
// as if this weren't here.
import { INPUT } from '#lib/playground/input.js';

const ready = new Map();   // input that no program asked for yet, by the number of the run
const waiting = new Map(); // what to call once there is some

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('message', ({ data }) => {
	if (data?.type !== 'input') return;
	const { id, input } = data;
	if (waiting.has(id)) waiting.get(id)(input);
	else ready.set(id, [...(ready.get(id) ?? []), input]);
});

const answer = (input) => new Response(JSON.stringify(input), { headers: { 'x-helium': '1', 'cache-control': 'no-store' } });

self.addEventListener('fetch', (event) => {
	const { pathname } = new URL(event.request.url);
	const start = pathname.indexOf('/' + INPUT);
	if (start === -1) return;
	const id = pathname.slice(start + 1 + INPUT.length);
	const first = ready.get(id)?.shift();
	if (first) {
		event.respondWith(answer(first));
		return;
	}
	// Browsers stop service workers that take too long, so answer without input after a while. The program asks again.
	event.respondWith(new Promise((resolve) => {
		const finish = (input) => {
			clearTimeout(timer);
			waiting.delete(id);
			resolve(answer(input));
		};
		const timer = setTimeout(finish, 15000, {});
		waiting.set(id, finish);
	}));
});
