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
  item.appendChild(badge);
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
    filter: ".locked",                      // locked chores don't start a drag at all
    onFilter: (evt) => shake(evt.item),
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
