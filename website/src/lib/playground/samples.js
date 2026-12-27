// What the playground can open. The projects are the ones in examples/.
import text from '#lib/examples.md?raw';

const examples = import.meta.glob('../../../../examples/**/*.he', { query: '?raw', import: 'default', eager: true });
const own = import.meta.glob('./samples/**/*', { query: '?raw', import: 'default', eager: true });
const shown = [...text.matchAll(/^```he.*\n([^]*?)\n```/gm)].map(([, code]) => code + '\n');

const example = (path) => examples[`../../../../examples/${path}`];
/** The files of a directory in examples/, with the main one first */
const project = (name) => {
	const start = `../../../../examples/${name}/`;
	const files = Object.entries(examples).filter(([path]) => path.startsWith(start) && !path.includes('/tests/')).map(([path, content]) => [path.slice(start.length), content]);
	const main = `${name}.he`;
	return Object.fromEntries(files.sort(([a], [b]) => (b === main) - (a === main) || a.localeCompare(b)));
};
const mine = (start) =>
	Object.fromEntries(Object.entries(own).filter(([path]) => path.startsWith(`./samples/${start}`)).map(([path, content]) => [path.replace('./samples/', ''), content]));

export const samples = [
	{ id: 'hello', group: 'Small programs', title: 'Structs and lists', files: { 'main.he': shown[0] } },
	{ id: 'null', group: 'Small programs', title: 'A pointer that may be null', files: { 'main.he': shown[1] }, note: 'The compiler rejects this one. Check `node.next` first to fix it.' },
	{ id: 'errors', group: 'Small programs', title: 'Errors are values', files: { 'main.he': shown[2] } },
	{ id: 'enums', group: 'Small programs', title: 'Enums and match', files: { 'main.he': shown[3] } },
	{ id: 'guess', group: 'Small programs', title: 'Guess the number', files: { 'main.he': own['./samples/guess.he'] } },
	{ id: 'planets', group: 'Small programs', title: 'Orbits of the planets', files: { 'main.he': example('n_body.he') } },
	{ id: 'chess', group: 'Projects', title: 'Chess engine', files: project('chess'), note: 'You play white. Type a move below, such as e4 or Nf3.' },
	{
		id: 'query', group: 'Projects', title: 'SQL for CSV files', files: { ...project('query'), ...mine('ci'), ...mine('co') },
		args: `"SELECT o.continent, count(*) AS cities, max(c.rainy_days) AS wettest FROM cities c JOIN countries o ON c.country = o.code GROUP BY o.continent ORDER BY 3 DESC"`,
		note: 'Change the query in the arguments, or clear them to type queries one by one.'
	},
	{
		id: 'site', group: 'Projects', title: 'Website generator', files: { ...project('site'), ...mine('pages/') },
		args: '--title "My site" pages out', note: 'The pages it makes show up next to the output.'
	}
];
