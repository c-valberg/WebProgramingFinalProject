// Shared by the chore board (chores.ts) and My chores (mychores.ts).

/** A chore nobody has rated counts as a 3 ("meh") when we total up workload. Matches app.py. */
export const DEFAULT_DISLIKE = 3;

/** Finds an element the page always has, so the rest of the code doesn't need null checks. */
export function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

const csrf = $<HTMLMetaElement>('meta[name="csrf-token"]').content;

/** Sends JSON to our Flask API with the CSRF token. Resolves to null if the request fails for any reason. */
export async function api<T>(url: string, method: "PATCH" | "DELETE", body?: unknown): Promise<T | null> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return (await res.json()) as T;
}

/** A quick wobble instead of a pop-up. */
export function shake(el: Element): void {
  el.classList.add("shake");
  el.addEventListener("animationend", () => el.classList.remove("shake"), { once: true });
}

// What the API sends back (see app.py)
export interface ChoreUpdate {
  ok: true;
  title: string;
  preference: number | null;          // the new assignee's dislike rating, if they've rated it
  original_assignee_id: number | null;
}

export interface PreferenceUpdate {
  ok: true;
  dislike: number;
}

export interface UserUpdate {
  ok: true;
  color: string;                      // the person's sticky note color, e.g. "#ffd43b"
}
