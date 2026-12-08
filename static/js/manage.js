const removeModal = document.querySelector("#removeModal");
const passwordModal = document.querySelector("#passwordModal");

removeModal?.addEventListener("show.bs.modal", (event) => {
  const button = event.relatedTarget;
  if (!(button instanceof HTMLElement)) return;
  const form = document.querySelector("#removeForm");
  if (!(form instanceof HTMLFormElement)) return;
  form.action = button.dataset.action ?? "";
  document.querySelector("#removeName").textContent = button.dataset.name ?? "";
  const chores = Number(button.dataset.chores) || 0;
  document.querySelector("#removeChores").textContent = chores
    ? `Their ${chores} open chore${chores === 1 ? "" : "s"} will go back to Unassigned.`
    : "";
});

passwordModal?.addEventListener("show.bs.modal", (event) => {
  const button = event.relatedTarget;
  if (!(button instanceof HTMLElement)) return;
  const form = document.querySelector("#passwordForm");
  if (!(form instanceof HTMLFormElement)) return;
  form.action = button.dataset.action ?? "";
  document.querySelector("#passwordUserName").textContent = button.dataset.name ?? "";
  form.reset();
});
