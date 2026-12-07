// My chores: check chores off, and rate how much you dislike your chores and the unassigned ones.
import { $, api, shake, type PreferenceUpdate } from "./common.js";

const preferenceModal = $("#preferenceModal");
const dislikeRange = $<HTMLInputElement>("#dislikeRange");
const dislikeValue = $("#dislikeValue");
const preferenceFace = $("#preferenceFace");
const preferenceStatus = $("#preferenceStatus");
const saveButton = $<HTMLButtonElement>("#savePreference");
let selectedChoreId: string | null = null;

function updatePreferenceColor(): void {
  const value = Number(dislikeRange.value);
  dislikeValue.textContent = `${value} / 5`;
  dislikeRange.style.setProperty("--preference-color", `var(--dislike-${value})`);
  preferenceFace.className = `preference-emoji preference-face preference-emoji-${value}`;
  preferenceStatus.textContent = "";
}

dislikeRange.addEventListener("input", updatePreferenceColor);

// Fill the modal from whichever button opened it (one listener, no per-button binding)
preferenceModal.addEventListener("show.bs.modal", (event) => {
  const button = (event as Event & { relatedTarget: HTMLElement | null }).relatedTarget;
  if (!button) return;
  selectedChoreId = button.dataset.choreId ?? null;
  $("#preferenceChoreTitle").textContent = button.dataset.choreTitle ?? "";
  dislikeRange.value = button.dataset.dislike ?? "3";
  updatePreferenceColor();
});

preferenceModal.addEventListener("hidden.bs.modal", () => {
  selectedChoreId = null;
});

// Turn the cell's button into the colored "n / 5" pill (it may have been a "Set preference" link)
function renderPill(button: HTMLElement, dislike: number): void {
  const rating = document.createElement("span");
  rating.className = "preference-rating";
  rating.textContent = `${dislike} / 5`;
  const face = document.createElement("span");
  face.className = `preference-emoji preference-emoji-${dislike}`;
  face.setAttribute("aria-hidden", "true");
  button.className = `preference-value preference-color-${dislike}`;
  button.replaceChildren(rating, face);
  button.dataset.dislike = String(dislike);
  button.setAttribute("aria-label", `Change preference for ${button.dataset.choreTitle}`);
}

saveButton.addEventListener("click", async () => {
  const choreId = selectedChoreId; // the modal may close while we wait
  if (!choreId) return;
  const dislike = Number(dislikeRange.value);
  saveButton.disabled = true;
  const result = await api<PreferenceUpdate>(`/api/chores/${choreId}/preference`, "PATCH", { dislike });
  saveButton.disabled = false;
  if (!result) {
    preferenceStatus.textContent = "Couldn't save that preference.";
    return;
  }

  // update the row in place: the rating pill, and the title button's remembered value
  const row = $(`tr[data-chore-id="${choreId}"]`);
  renderPill($(".preference-cell button", row), result.dislike);
  const title = row.querySelector<HTMLElement>(".chore-preference-button");
  if (title) title.dataset.dislike = String(result.dislike);
  bootstrap.Modal.getInstance(preferenceModal)?.hide();
});

document.querySelectorAll<HTMLInputElement>(".done-toggle").forEach((box) => {
  box.addEventListener("change", async () => {
    const result = await api<{ ok: true }>(`/api/chores/${box.dataset.id}`, "PATCH", { done: box.checked });
    const title = $(".chore-preference-button", box.closest("tr") ?? document);
    if (!result) {
      box.checked = !box.checked; // undo the click
      shake(title);
      return;
    }
    title.classList.toggle("text-decoration-line-through", box.checked);
    title.classList.toggle("text-muted", box.checked);
  });
});
