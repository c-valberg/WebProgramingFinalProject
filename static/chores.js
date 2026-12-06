const board = document.getElementById("board");
const me = board.dataset.me;
const isAdmin = board.dataset.admin === "true";
const csrf = document.querySelector('meta[name="csrf-token"]').content;

// Who can pick a chore up? Admins: anything. Members: only from Unassigned or their own list.
const canPick = (listEl) => isAdmin || listEl.dataset.userId === "" || listEl.dataset.userId === me;

// Where can it be dropped? Admins: anywhere. Members: their own list or the chore's
// original owner's list, never Unassigned. The server enforces the same rules.
const canDrop = (listEl, item) => {
  if (isAdmin) return true;
  const target = listEl.dataset.userId;
  if (target === "") return false;
  return target === me || target === item.dataset.original;
};

// Left square = who has it now. Badge = it's away from its original owner.
function refreshOwner(item) {
  const list = item.closest(".chore-list");
  item.style.setProperty("--owner-color", `var(--owner-${list.dataset.color})`);

  const locked = !canPick(list);
  item.classList.toggle("locked", locked);
  item.title = locked ? `${list.dataset.name}'s chore. Only they or an admin can move it.` : "";

  item.querySelector(".chore-origin")?.remove();
  const originalId = item.dataset.original;
  if (originalId === "" || originalId === list.dataset.userId) return;
  const home = board.querySelector(`.chore-list[data-user-id="${originalId}"]`);
  if (!home) return;
  const badge = document.createElement("span");
  badge.className = "chore-origin";
  badge.style.setProperty("--origin-color", `var(--owner-${home.dataset.color})`);
  badge.title = `Originally ${home.dataset.name}'s chore`;
  badge.textContent = `from ${home.dataset.initials}`;
  item.insertBefore(badge, item.querySelector(".chore-actions"));  // keep edit/delete last
}

// A quick wobble instead of a pop-up
function shake(el) {
  el.classList.add("shake");
  el.addEventListener("animationend", () => el.classList.remove("shake"), { once: true });
}

document.querySelectorAll(".chore").forEach(refreshOwner);

document.querySelectorAll(".chore-list").forEach((list) => {
  new Sortable(list, {
    group: {
      name: "chores",
      pull: (to, from) => canPick(from.el),
      put: (to, from, dragEl) => canDrop(to.el, dragEl),
    },
    // locked chores, chores being renamed, and the edit/delete buttons don't start a drag
    filter: ".locked, .editing, .chore-action",
    preventOnFilter: false,                 // so clicks and typing still work on those
    onFilter: (evt) => { if (evt.item.classList.contains("locked")) shake(evt.item); },
    animation: 150,
    onStart: (evt) => {
      // dim every list this chore can't be dropped into
      document.querySelectorAll(".chore-list").forEach((l) => {
        if (l !== evt.from && !canDrop(l, evt.item)) l.classList.add("no-drop");
      });
    },
    onEnd: async (evt) => {
      document.querySelectorAll(".chore-list.no-drop").forEach((l) => l.classList.remove("no-drop"));
      if (evt.from === evt.to) return;      // just reordered, nothing to save
      const target = evt.to.dataset.userId; // "" means unassigned
      const res = await fetch(`/api/chores/${evt.item.dataset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
        body: JSON.stringify({ assignee_id: target === "" ? null : Number(target) }),
      }).catch(() => null);
      if (!res || !res.ok) {
        // put it back where it was, wobble, then resync with the server
        evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex] ?? null);
        shake(evt.item);
        setTimeout(() => location.reload(), 500);
        return;
      }
      const result = await res.json();
      evt.item.dataset.original = result.original_assignee_id ?? "";
      evt.item.dataset.dislike = result.preference ?? "";
      refreshOwner(evt.item);
    },
  });
});

// ---------- Edit and delete ----------
// The buttons only show on chores you could also drag (CSS hides them on .locked). The server re-checks.
const deleteModalEl = document.getElementById("deleteModal");
const deleteModal = new bootstrap.Modal(deleteModalEl);
const deleteStatus = document.getElementById("deleteStatus");
let choreToDelete = null;

board.addEventListener("click", (evt) => {
  const button = evt.target.closest(".chore-action");
  if (!button) return;
  const item = button.closest(".chore");
  if (button.dataset.action === "edit") startEdit(item);
  else askDelete(item);
});

// Rename in place: Enter or clicking away saves, Escape cancels
function startEdit(item) {
  const titleEl = item.querySelector(".chore-title");
  const oldTitle = titleEl.textContent.trim();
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
  async function finish(save) {
    if (finished) return;
    finished = true;
    const title = input.value.trim();
    if (save && title && title !== oldTitle) {
      const res = await fetch(`/api/chores/${item.dataset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
        body: JSON.stringify({ title }),
      }).catch(() => null);
      if (res && res.ok) titleEl.textContent = (await res.json()).title;
      else shake(item);
    }
    input.remove();
    titleEl.hidden = false;
    item.classList.remove("editing");
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

function askDelete(item) {
  choreToDelete = item;
  document.getElementById("deleteChoreTitle").textContent = item.querySelector(".chore-title").textContent.trim();
  deleteStatus.textContent = "";
  deleteModal.show();
}

document.getElementById("confirmDelete").addEventListener("click", async (evt) => {
  const button = evt.currentTarget;
  const item = choreToDelete;
  if (!item) return;
  button.disabled = true;
  const res = await fetch(`/api/chores/${item.dataset.id}`, {
    method: "DELETE",
    headers: { "X-CSRFToken": csrf },
  }).catch(() => null);
  button.disabled = false;
  if (!res || !res.ok) {
    deleteStatus.textContent = "Couldn't delete that chore.";
    return;
  }
  item.remove();
  deleteModal.hide();
});

deleteModalEl.addEventListener("hidden.bs.modal", () => { choreToDelete = null; });
