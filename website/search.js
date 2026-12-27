// Searches the documentation, in the search.json that examples/site makes.
{
    const input = document.getElementById('search');
    const list = document.getElementById('results');
    const root = input.parentElement.dataset.root;
    let pages;

    const load = () => pages ??= fetch(`${root}search.json`).then((response) => {
        if (!response.ok) throw new Error(response.statusText);
        return response.json();
    });

    function show(items) {
        list.replaceChildren(...items);
        list.hidden = items.length === 0;
    }

    function note(text) {
        const p = document.createElement('p');
        p.textContent = text;
        return p;
    }

    function result(page, words) {
        const lower = page.text.toLowerCase();
        const from = Math.max(0, lower.indexOf(words[0]) - 40);
        const link = document.createElement('a');
        link.href = root + page.address;
        const title = document.createElement('strong');
        title.textContent = page.title;
        const text = document.createElement('span');
        text.textContent = (from > 0 ? '…' : '') + page.text.slice(from, from + 130) + '…';
        link.append(title, text);
        return link;
    }

    async function search() {
        const query = input.value;
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) return show([]);
        try {
            const all = await load();
            if (query !== input.value) return;
            // Titles count for more than any number of matches in the text.
            const score = (page) => words.reduce((sum, word) => {
                const count = page.text.toLowerCase().split(word).length - 1;
                const inTitle = page.title.toLowerCase().includes(word);
                return count || inTitle ? sum + Math.min(count, 50) + (inTitle ? 100 : 0) : -Infinity;
            }, 0);
            const found = all.map((page) => [score(page), page]).filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).slice(0, 8);
            show(found.length ? found.map(([, page]) => result(page, words)) : [note('Nothing found')]);
        } catch {
            pages = undefined;
            show([note("The search couldn't be loaded")]);
        }
    }

    input.addEventListener('input', search);
    input.addEventListener('focus', search);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') show([]);
        if (event.key === '/' && document.activeElement !== input && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            input.focus();
        }
    });
    document.addEventListener('click', (event) => { if (!input.parentElement.contains(event.target)) show([]); });
}
