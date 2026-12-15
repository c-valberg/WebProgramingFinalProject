// Manage buddies: point each dialog's form at the person whose button was clicked.
// Without this the form has no action and posts to /manage-buddies, which only allows GET.
import { $ } from "./common.js";

type ModalEvent = Event & { relatedTarget?: HTMLElement };

const removeForm = $<HTMLFormElement>("#removeForm");
const passwordForm = $<HTMLFormElement>("#passwordForm");

$("#removeModal").addEventListener("show.bs.modal", (evt) => {
  const button = (evt as ModalEvent).relatedTarget;
  if (!button) return;
  const chores = Number(button.dataset.chores) || 0;
  removeForm.action = button.dataset.action ?? "";
  $("#removeName").textContent = button.dataset.name ?? "";
  $("#removeChores").textContent = chores
    ? `Their ${chores} open chore${chores === 1 ? "" : "s"} will go back to Unassigned.`
    : "";
});

$("#passwordModal").addEventListener("show.bs.modal", (evt) => {
  const button = (evt as ModalEvent).relatedTarget;
  if (!button) return;
  passwordForm.reset();
  passwordForm.action = button.dataset.action ?? "";
  $("#passwordUserName").textContent = button.dataset.name ?? "";
});
