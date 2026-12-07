const board = document.getElementById("board");
const me = board.dataset.me;
const isAdmin = board.dataset.admin === "true";
const csrf = document.querySelector('meta[name="csrf-token"]').content;

// Members can move chores only into their own list; admins can move them anywhere.
const canDrop = (listEl) => isAdmin || listEl.dataset.userId === me;
const canManage = (listEl) => isAdmin || listEl.dataset.userId === "" || listEl.dataset.userId === me;

// Badge = it's away from its original owner.
function refreshOwner(item) {
  const list = item.closest(".chore-list");

  const manageable = canManage(list);
  item.classList.toggle("read-only", !manageable);
  item.title = manageable ? "" : `${list.dataset.name}'s chore. Move it to your list to take it.`;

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
      pull: true,
      put: (to) => canDrop(to.el),
    },
    // Chores being renamed and the edit/delete buttons don't start a drag.
    filter: ".editing, .chore-action",
    preventOnFilter: false,                 // so clicks and typing still work on those
    animation: 150,
    onMove: (evt) => isAdmin || evt.from !== evt.to || evt.from.dataset.userId === me,
    onStart: (evt) => {
      // dim every list this chore can't be dropped into
      document.querySelectorAll(".chore-list").forEach((l) => {
        if (l !== evt.from && !canDrop(l)) l.classList.add("no-drop");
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
// The server re-checks edit and delete permissions.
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
