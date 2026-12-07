// The chore board: drag chores between people, rename and delete them, and keep the workload totals current.
import { $, api, shake, DEFAULT_DISLIKE, type ChoreUpdate, type UserUpdate } from "./common.js";

const board = $("#board");
const me = board.dataset.me ?? "";
const isAdmin = board.dataset.admin === "true";

const allLists = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".chore-list")];
const choresIn = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(".chore")];

// Members can move chores only into their own list; admins can move them anywhere.
const canDrop = (list: HTMLElement): boolean => isAdmin || list.dataset.userId === me;
// Members can rename or delete chores in their own list or in Unassigned. The server checks the same rule.
const canManage = (list: HTMLElement): boolean =>
  isAdmin || list.dataset.userId === "" || list.dataset.userId === me;
// Members can check off chores in their own list; admins can check off any. The server checks the same rule.
const canCheck = (list: HTMLElement): boolean => isAdmin || list.dataset.userId === me;

// Badge = it's away from its original owner.
function refreshOwner(item: HTMLElement): void {
  const list = item.closest<HTMLElement>(".chore-list");
  if (!list) return;

  const manageable = canManage(list);
  item.classList.toggle("read-only", !manageable);
  item.classList.toggle("checkable", canCheck(list));
  item.title = manageable ? "" : `${list.dataset.name}'s chore. Move it to your list to take it.`;

  item.querySelector(".chore-origin")?.remove();
  const originalId = item.dataset.original ?? "";
  if (originalId === "" || originalId === list.dataset.userId) return;
  const home = board.querySelector<HTMLElement>(`.chore-list[data-user-id="${originalId}"]`);
  if (!home) return;
  const badge = document.createElement("span");
  badge.className = "chore-origin";
  badge.style.setProperty("--origin-color", home.dataset.color ?? "");
  badge.title = `Originally ${home.dataset.name}'s chore`;
  badge.textContent = `from ${home.dataset.initials}`;
  item.insertBefore(badge, item.querySelector(".chore-actions")); // keep edit/delete last
}

// ---------- Workload ----------
// Each open chore is worth its assignee's dislike rating (3 if they haven't rated it),
// so someone stuck with chores they hate shows a bigger load. Auto-assign in app.py uses the same points.
const pointsFor = (list: HTMLElement): number =>
  choresIn(list).reduce((sum, chore) => sum + (Number(chore.dataset.dislike) || DEFAULT_DISLIKE), 0);

function refreshWorkload(): void {
  const people = allLists().filter((list) => list.dataset.userId !== "");
  const most = Math.max(1, ...people.map(pointsFor));

  for (const list of allLists()) {
    const summary = list.parentElement?.querySelector<HTMLElement>(".workload");
    if (!summary) continue;
    const count = choresIn(list).length;
    const chores = `${count} chore${count === 1 ? "" : "s"}`;

    const text = document.createElement("span");
    if (list.dataset.userId === "") {
      text.textContent = `${chores} waiting`;
      summary.replaceChildren(text);
      continue;
    }
    const points = pointsFor(list);
    text.textContent = `${chores} · ${points} pts`;
    const bar = document.createElement("span");
    bar.className = "workload-bar";
    bar.style.setProperty("--share", `${(points / most) * 100}%`);
    summary.replaceChildren(text, bar);
  }
}

document.querySelectorAll<HTMLElement>(".chore").forEach(refreshOwner);
refreshWorkload();

// ---------- Drag and drop ----------
for (const list of allLists()) {
  new Sortable(list, {
    group: {
      name: "chores",
      pull: true,
      put: (to) => canDrop(to.el),
    },
    // Chores being renamed, the done checkbox and the edit/delete buttons don't start a drag.
    filter: ".editing, .chore-action, .chore-done",
    preventOnFilter: false, // so clicks and typing still work on those
    // On phones, press and hold to drag; a quick swipe still scrolls the page.
    delay: 250,
    delayOnTouchOnly: true,
    animation: 150,
    onMove: (evt) => isAdmin || evt.from !== evt.to || evt.from.dataset.userId === me,
    onStart: (evt) => {
      // dim every list this chore can't be dropped into
      for (const other of allLists()) {
        if (other !== evt.from && !canDrop(other)) other.classList.add("no-drop");
      }
    },
    onEnd: async (evt) => {
      document.querySelectorAll(".chore-list.no-drop").forEach((l) => l.classList.remove("no-drop"));
      if (evt.from === evt.to) return; // just reordered, nothing to save
      const target = evt.to.dataset.userId; // "" means unassigned
      const result = await api<ChoreUpdate>(`/api/chores/${evt.item.dataset.id}`, "PATCH", {
        assignee_id: target ? Number(target) : null,
      });
      if (!result) {
        // put it back where it was, wobble, then resync with the server
        evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex ?? 0] ?? null);
        shake(evt.item);
        setTimeout(() => location.reload(), 500);
        return;
      }
      evt.item.dataset.original = String(result.original_assignee_id ?? "");
      evt.item.dataset.dislike = String(result.preference ?? "");
      refreshOwner(evt.item);
      refreshWorkload();
    },
  });
}

// ---------- Edit and delete ----------
// The server re-checks edit and delete permissions.
const deleteModalEl = $("#deleteModal");
const deleteModal = new bootstrap.Modal(deleteModalEl);
const deleteStatus = $("#deleteStatus");
let choreToDelete: HTMLElement | null = null;

board.addEventListener("click", (evt) => {
  const button = (evt.target as Element).closest<HTMLElement>(".chore-action");
  const item = button?.closest<HTMLElement>(".chore");
  if (!button || !item) return;
  if (button.dataset.action === "edit") startEdit(item);
  else askDelete(item);
});

// Rename in place: Enter or clicking away saves, Escape cancels
function startEdit(item: HTMLElement): void {
  const titleEl = $(".chore-title", item);
  const oldTitle = titleEl.textContent?.trim() ?? "";
  const input = document.createElement("input");
  input.className = "form-control chore-edit";
  input.maxLength = 100;
  input.value = oldTitle;
  input.setAttribute("aria-label", "Chore name");
  titleEl.hidden = true;
  titleEl.after(input);
  item.classList.add("editing");
  input.focus();
  input.select();

  let finished = false;
  async function finish(save: boolean): Promise<void> {
    if (finished) return;
    finished = true;
    const title = input.value.trim();
    if (save && title && title !== oldTitle) {
      const result = await api<ChoreUpdate>(`/api/chores/${item.dataset.id}`, "PATCH", { title });
      if (result) titleEl.textContent = result.title;
      else shake(item);
    }
    input.remove();
    titleEl.hidden = false;
    item.classList.remove("editing");
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void finish(true);
    }
    if (e.key === "Escape") void finish(false);
  });
  input.addEventListener("blur", () => void finish(true));
}

function askDelete(item: HTMLElement): void {
  choreToDelete = item;
  $("#deleteChoreTitle").textContent = $(".chore-title", item).textContent?.trim() ?? "";
  deleteStatus.textContent = "";
  deleteModal.show();
}

$<HTMLButtonElement>("#confirmDelete").addEventListener("click", async (evt) => {
  const button = evt.currentTarget as HTMLButtonElement;
  const item = choreToDelete;
  if (!item) return;
  button.disabled = true;
  const result = await api<{ ok: true }>(`/api/chores/${item.dataset.id}`, "DELETE");
  button.disabled = false;
  if (!result) {
    deleteStatus.textContent = "Couldn't delete that chore.";
    return;
  }
  item.remove();
  refreshWorkload();
  deleteModal.hide();
});

deleteModalEl.addEventListener("hidden.bs.modal", () => {
  choreToDelete = null;
});

// ---------- Check off ----------
// Ticking the box marks the chore done; it fades off the board (which only shows open chores).
board.addEventListener("change", async (evt) => {
  const box = evt.target as HTMLInputElement;
  const item = box.closest<HTMLElement>(".chore");
  if (!box.classList.contains("chore-done") || !item) return;
  box.disabled = true;
  const result = await api<ChoreUpdate>(`/api/chores/${item.dataset.id}`, "PATCH", { done: true });
  if (!result) {
    box.checked = false;
    box.disabled = false;
    shake(item);
    return;
  }
  item.classList.add("completed");
  setTimeout(() => {
    item.remove();
    refreshWorkload();
  }, 350); // matches the fade in my_style.css
});

// ---------- Sticky note colors ----------
// The square next to a name opens that person's palette (yours, or anyone's for admins).
board.addEventListener("click", async (evt) => {
  const target = evt.target as Element;
  const column = target.closest<HTMLElement>(".board-column");
  if (!column) return;

  const toggle = target.closest<HTMLButtonElement>(".color-toggle");
  const picker = column.querySelector<HTMLElement>(".color-picker");
  if (toggle && picker) {
    picker.hidden = !picker.hidden;
    toggle.setAttribute("aria-expanded", String(!picker.hidden));
    return;
  }

  const swatch = target.closest<HTMLButtonElement>(".color-swatch");
  if (!swatch || !picker) return;
  const color = swatch.dataset.color ?? "";
  const result = await api<UserUpdate>(`/api/users/${picker.dataset.userId}`, "PATCH", { color });
  if (!result) {
    shake(swatch);
    return;
  }
  const list = $(".chore-list", column);
  list.style.setProperty("--owner-color", result.color);
  list.dataset.color = result.color;
  column.querySelector<HTMLElement>(".color-toggle")?.style.setProperty("--swatch", result.color);
  picker.querySelectorAll(".color-swatch").forEach((s) => s.setAttribute("aria-pressed", String(s === swatch)));
  picker.hidden = true;
  column.querySelector(".color-toggle")?.setAttribute("aria-expanded", "false");
  document.querySelectorAll<HTMLElement>(".chore").forEach(refreshOwner); // "from XX" badges use the color too
});
