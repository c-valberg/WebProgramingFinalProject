const csrf = document.querySelector('meta[name="csrf-token"]').content;
const preferenceModal = document.getElementById("preferenceModal");
const dislikeRange = document.getElementById("dislikeRange");
const dislikeValue = document.getElementById("dislikeValue");
const preferenceFace = document.getElementById("preferenceFace");
const preferenceStatus = document.getElementById("preferenceStatus");
let selectedChoreId = null;

function updatePreferenceColor() {
  const value = Number(dislikeRange.value);
  dislikeValue.textContent = `${value} / 5`;
  dislikeRange.style.setProperty("--preference-color", `var(--dislike-${value})`);
  preferenceFace.className = `preference-emoji preference-face preference-emoji-${value}`;
  preferenceStatus.textContent = "";
}

dislikeRange.addEventListener("input", updatePreferenceColor);

// Fill the modal from whichever button opened it (one listener, no per-button binding)
preferenceModal.addEventListener("show.bs.modal", (event) => {
  const button = event.relatedTarget;
  selectedChoreId = button.dataset.choreId;
  document.getElementById("preferenceChoreTitle").textContent = button.dataset.choreTitle;
  dislikeRange.value = button.dataset.dislike;
  updatePreferenceColor();
});

preferenceModal.addEventListener("hidden.bs.modal", () => {
  selectedChoreId = null;
});

document.getElementById("savePreference").addEventListener("click", async () => {
  const choreId = selectedChoreId;          // the modal may close while we wait
  if (!choreId) return;
  const dislike = Number(dislikeRange.value);
  const saveButton = document.getElementById("savePreference");
  saveButton.disabled = true;
  const res = await fetch(`/api/chores/${choreId}/preference`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
    body: JSON.stringify({ dislike }),
  }).catch(() => null);
  saveButton.disabled = false;
  if (!res || !res.ok) {
    preferenceStatus.textContent = "Couldn't save that preference.";
    return;
  }

  // update the row in place: the rating pill, and the title button's remembered value
  const row = document.querySelector(`.done-toggle[data-id="${choreId}"]`).closest("tr");
  const title = row.querySelector(".chore-preference-button");
  const pill = row.cells[2].querySelector("button");
  pill.className = `preference-value preference-color-${dislike}`;
  pill.querySelector(".preference-rating").textContent = `${dislike} / 5`;
  pill.querySelector(".preference-emoji").className = `preference-emoji preference-emoji-${dislike}`;
  pill.dataset.dislike = dislike;
  pill.setAttribute("aria-label", `Change preference for ${title.dataset.choreTitle}`);
  title.dataset.dislike = dislike;
  bootstrap.Modal.getInstance(preferenceModal).hide();
});

document.querySelectorAll(".done-toggle").forEach((box) => {
  box.addEventListener("change", async () => {
    const res = await fetch(`/api/chores/${box.dataset.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
      body: JSON.stringify({ done: box.checked }),
    }).catch(() => null);
    const title = box.closest("tr").querySelector(".chore-preference-button");
    if (!res || !res.ok) {
      box.checked = !box.checked;           // undo the click
      shake(title);
      return;
    }
    title.classList.toggle("text-decoration-line-through", box.checked);
    title.classList.toggle("text-muted", box.checked);
  });
});

// Same quick wobble the board uses, instead of a pop-up
function shake(el) {
  el.classList.add("shake");
  el.addEventListener("animationend", () => el.classList.remove("shake"), { once: true });
}