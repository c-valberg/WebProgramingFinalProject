// Shared by the chore board (chores.ts) and My chores (mychores.ts).
/** A chore nobody has rated counts as a 3 ("meh") when we total up workload. Matches app.py. */
export const DEFAULT_DISLIKE = 3;
/** Finds an element the page always has, so the rest of the code doesn't need null checks. */
export function $(selector, root = document) {
    const el = root.querySelector(selector);
    if (!el)
        throw new Error(`Missing element: ${selector}`);
    return el;
}
const csrf = $('meta[name="csrf-token"]').content;
/** Sends JSON to our Flask API with the CSRF token. Resolves to null if the request fails for any reason. */
export async function api(url, method, body) {
    const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!res || !res.ok)
        return null;
    return (await res.json());
}
/** A quick wobble instead of a pop-up. */
export function shake(el) {
    el.classList.add("shake");
    el.addEventListener("animationend", () => el.classList.remove("shake"), { once: true });
}
